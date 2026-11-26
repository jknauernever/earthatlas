#!/usr/bin/env node
/**
 * Publish a /spills bake to Vercel Blob `spills/<stamp>/`, then point `spills/manifest.json` at it. In production the
 * app reads the manifest first (src/spills/spillsShared.js, loadSpillsFiles), so a new bake goes live without a deploy.
 * Files are written under their stamp and never overwritten; only the manifest changes, with a 60 s cache. The four
 * newest stamps are kept (a browser that loaded an older manifest can still finish); older ones are deleted.
 *
 *   node --env-file=.env.local scripts/bake-spills/upload.mjs <stamp>          (by hand, with the Blob write token)
 *   node --env-file=.env.local scripts/bake-spills/upload.mjs <stamp> --check  (list what would be uploaded)
 *
 * In GitHub Actions (.github/workflows/spills-weekly.yml) there is no Blob write token. With CRON_SECRET set and no
 * BLOB_READ_WRITE_TOKEN, each file goes up with a one-file upload token (api/cron/spills-upload-token.js) and
 * api/cron/spills-publish.js then checks the files, repoints the manifest and deletes old bakes. --dry-run there
 * uploads and checks but leaves the live manifest alone. The rules both ways share are lib/spills/publish.js.
 */

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { put, list, del } from '@vercel/blob'
import { put as clientPut } from '@vercel/blob/client'
import { lostData, buildManifest, stampsToPrune, STAMP, SPILLS_BASE } from '../../lib/spills/publish.js'

const [stamp, flag] = process.argv.slice(2)
if (!stamp || !/^[\w.-]+$/.test(stamp)) throw new Error('usage: upload.mjs <stamp> [--check | --dry-run]')
const check = flag === '--check', dryRun = flag === '--dry-run'
// No Blob write token but a CRON_SECRET: the GitHub Actions way (upload tokens + the publish endpoint).
const viaEndpoint = !process.env.BLOB_READ_WRITE_TOKEN && !!process.env.CRON_SECRET
const SITE = process.env.SPILLS_SITE || 'https://earthatlas.org'
if (!check && !viaEndpoint && !process.env.BLOB_READ_WRITE_TOKEN) throw new Error('BLOB_READ_WRITE_TOKEN missing (use --env-file=.env.local), or CRON_SECRET for the endpoint way')
if (viaEndpoint && !STAMP.test(stamp)) throw new Error(`the endpoint way needs a dated stamp (YYYYMMDD-HHMM), not ${stamp}`)
if (dryRun && !viaEndpoint) throw new Error('--dry-run is for the endpoint way; use --check here')
const DIR = 'public/spills-data'

// What a bake writes (analyze.py, phmsa.py), all named with the stamp.
// Pipeline and gas accidents are the national dataset `phmsa` now (scripts/national/publish.mjs); older bakes still
// carry their own copies, which are published when present.
const main = { lm: `lm-spills-${stamp}.json`, esi: `esi-shoreline-${stamp}.geojson`, protected: `protected-${stamp}.geojson`, regions: `regions-${stamp}.json` }
for (const f of Object.values(main)) if (!existsSync(join(DIR, f))) throw new Error(`missing ${join(DIR, f)}`)
for (const [k, f] of [['pipe', `pipeline-${stamp}.json`], ['gas', `gas-${stamp}.json`]]) if (existsSync(join(DIR, f))) main[k] = f
// Per-year detail files of the two PHMSA layers, and one file per state (national.py).
const detailDirs = [`pipeline-${stamp}`, `gas-${stamp}`, `state-${stamp}`, `state-pa-${stamp}`].filter((d) => existsSync(join(DIR, d)))
const details = detailDirs.flatMap((dir) => {
  const fs = readdirSync(join(DIR, dir)).filter((f) => /^(\d{4}|[A-Z]{2})\.(json|geojson)$/.test(f)).map((f) => `${dir}/${f}`)
  if (!fs.length) throw new Error(`no detail files in ${join(DIR, dir)}`)
  return fs
})

// Sanity check before anything goes live: the new bake must not have lost data.
const lm = JSON.parse(readFileSync(join(DIR, main.lm)))
const pipe = main.pipe ? JSON.parse(readFileSync(join(DIR, main.pipe))) : null
const gas = main.gas ? JSON.parse(readFileSync(join(DIR, main.gas))) : null
const regions = JSON.parse(readFileSync(join(DIR, main.regions)))
const summary = { incidents: lm.summary.incidents, located: lm.summary.located, nrcThrough: lm.points.reduce((m, p) => (p.d > m ? p.d : m), '').slice(0, 10),
  ...(pipe ? { pipelineAccidents: pipe.rows.length, pipelineThrough: pipe.range[1] } : {}), ...(gas ? { gasIncidents: gas.rows.length } : {}),
  usIncidents: regions.regions.reduce((n, r) => n + r.n, 0), states: regions.regions.length, areas: lm.areas?.length || 0, species: lm.species.length }
const BASE = SPILLS_BASE
const prev = await fetch(`${BASE}/spills/manifest.json`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
const lost = lostData(prev?.summary, summary)
if (lost) throw new Error(lost)

const files = [...Object.values(main), ...details]
const total = files.reduce((n, f) => n + statSync(join(DIR, f)).size, 0)
console.log(`${files.length} files, ${(total / 1e6).toFixed(1)} MB → spills/${stamp}/`, JSON.stringify(summary))
if (check) process.exit(0)

if (viaEndpoint) {
  const auth = { authorization: `Bearer ${process.env.CRON_SECRET}`, 'content-type': 'application/json' }
  let done = 0
  // A few at a time: each file is one token request and one upload.
  const queue = [...files]
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let f; (f = queue.shift());) {
      const pathname = `spills/${stamp}/${f}`
      for (let attempt = 1; ; attempt++) {
        try {
          const r = await fetch(`${SITE}/api/cron/spills-upload-token`, { method: 'POST', headers: auth, body: JSON.stringify({ pathname }) })
          const j = await r.json().catch(() => ({}))
          if (!r.ok || !j.token) throw new Error(`upload token for ${pathname}: ${r.status} ${j.error || ''}`)
          const size = statSync(join(DIR, f)).size
          await clientPut(pathname, readFileSync(join(DIR, f)), { access: 'public', token: j.token, contentType: 'application/json', multipart: size > 20e6 })
          break
        } catch (e) {
          if (attempt >= 3) throw e
          console.warn(`  retry ${f}: ${e.message}`)
          await new Promise((ok) => setTimeout(ok, 5000 * attempt))
        }
      }
      if (++done % 20 === 0) console.log(`  uploaded ${done} / ${files.length}`)
    }
  }))
  console.log(`uploaded ${files.length} files`)
  const r = await fetch(`${SITE}/api/cron/spills-publish`, { method: 'POST', headers: auth, body: JSON.stringify({ stamp, summary, pipe: !!main.pipe, gas: !!main.gas, dry: dryRun }) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok || !j.ok) { console.error(`publish refused (HTTP ${r.status}): ${j.error || 'no answer'}`); process.exit(r.status === 409 ? 3 : 1) }
  console.log(dryRun ? `dry run: ${j.files} files checked on Blob; the live manifest is unchanged` : `manifest → spills/${stamp}`)
  if (j.deleted?.length) console.log(`deleted old bakes: ${j.deleted.join(', ')}`)
  process.exit(0)
}

const urls = {}
for (const f of files) {
  const { url } = await put(`spills/${stamp}/${f}`, readFileSync(join(DIR, f)), {
    access: 'public', addRandomSuffix: false, allowOverwrite: false, contentType: 'application/json', cacheControlMaxAge: 31536000,
  })
  urls[f] = url
}
const manifest = buildManifest({ stamp, summary, main })
await put('spills/manifest.json', JSON.stringify(manifest), {
  access: 'public', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json', cacheControlMaxAge: 60,
})
console.log(`manifest → spills/${stamp}`)

// Keep the four newest bakes.
const stamps = new Map()
let cursor
do {
  const page = await list({ prefix: 'spills/', cursor, limit: 1000 })
  for (const b of page.blobs) {
    const m = b.pathname.match(/^spills\/([^/]+)\//)
    if (m) (stamps.get(m[1]) || stamps.set(m[1], []).get(m[1])).push(b.url)
  }
  cursor = page.cursor
} while (cursor)
// Only dated bake folders are ever deleted (spills/bake-inputs/ holds the weekly bake's inputs).
const old = stampsToPrune([...stamps.keys()], 4)
for (const s of old) await del(stamps.get(s))
if (old.length) console.log(`deleted old bakes: ${old.join(', ')}`)
