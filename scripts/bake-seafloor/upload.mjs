#!/usr/bin/env node
/**
 * Publish a seafloor depth bake (scripts/bake-seafloor/bake.py) to Vercel Blob `seafloor/`, where production reads it
 * (api/seafloor-tiles.js, src/lib/seafloor.js). GitHub Actions only: each file goes up with a one-file token from
 * api/cron/seafloor-upload-token.js (CRON_SECRET), never a Blob token in CI.
 *
 * Order matters: the three archives first, index.json last. Nothing reads the archives until the index names them, so
 * a run that dies part-way leaves the previous bake serving.
 *
 * Gates (the run is refused, nothing uploaded): a sample bake (--limit / --only); a missing or empty archive; fewer
 * CUDEM tiles than the region lists; fewer tiles at the top zoom than --min-top-tiles.
 *
 * Usage: node scripts/bake-seafloor/upload.mjs --dir bake-out [--min-top-tiles 10000] [--dry-run]
 */
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { put } from '@vercel/blob/client'

const arg = (name, dflt) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? dflt : process.argv[i + 1] }
const dir = arg('dir')
const dryRun = process.argv.includes('--dry-run')
const minTop = Number(arg('min-top-tiles', '10000'))
if (!dir) throw new Error('--dir is required')

const index = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'))
const refuse = (why) => { console.error(`REFUSED: ${why}`); process.exit(2) }
if (index.sample) refuse('this is a sample bake (--limit / --only); only a full region may be published')
if (!/^\d{8}$/.test(index.version)) refuse(`unexpected bake stamp: ${index.version}`)
const top = index.tilesPerZoom?.[String(index.maxzoom)] || 0
if (top < minTop) refuse(`only ${top} tiles at zoom ${index.maxzoom}; expected at least ${minTop}`)
if (!index.source?.tiles?.length) refuse('index.json lists no source tiles')
const files = ['depth', 'shade', 'contours'].map((k) => index.files[k])
for (const f of files) if (!existsSync(join(dir, f)) || statSync(join(dir, f)).size < 1e5) refuse(`missing or empty archive: ${f}`)

console.log(`bake ${index.version}: ${index.source.tiles.length} CUDEM tiles, ${top} tiles at zoom ${index.maxzoom}`)
for (const f of files) console.log(`  ${f}  ${(statSync(join(dir, f)).size / 1e6).toFixed(0)} MB`)
if (dryRun) { console.log('dry run: gates passed, nothing uploaded'); process.exit(0) }

const tokenUrl = process.env.SEAFLOOR_TOKEN_URL, cron = process.env.CRON_SECRET
if (!tokenUrl || !cron) throw new Error('need SEAFLOOR_TOKEN_URL + CRON_SECRET')
const tokenFor = async (pathname) => {
  const r = await fetch(tokenUrl, { method: 'POST', headers: { authorization: `Bearer ${cron}`, 'content-type': 'application/json' }, body: JSON.stringify({ pathname }) })
  if (!r.ok) throw new Error(`upload token for ${pathname}: HTTP ${r.status} ${await r.text()}`)
  return (await r.json()).token
}
// A client token carries addRandomSuffix / allowOverwrite / cacheControlMaxAge itself; put throws if they are passed again.
for (const f of files) {
  const pathname = `seafloor/${f}`, t0 = Date.now()
  await put(pathname, createReadStream(join(dir, f)), { access: 'public', token: await tokenFor(pathname), contentType: 'application/octet-stream', multipart: true })
  console.log(`uploaded ${pathname} in ${((Date.now() - t0) / 1000).toFixed(0)} s`)
}
await put('seafloor/index.json', JSON.stringify(index), { access: 'public', token: await tokenFor('seafloor/index.json'), contentType: 'application/json' })
console.log(`published seafloor/index.json -> ${index.version}`)
