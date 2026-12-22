#!/usr/bin/env node
/**
 * Publish one version of a national dataset from GitHub Actions, where there is no Blob write token: every file goes up
 * with a one-file upload token (api/cron/spills-upload-token.js), then api/cron/national-publish.js checks them and makes
 * the version live. By hand, with the Blob write token, use publish.mjs instead.
 *
 *   CRON_SECRET=… node scripts/national/publish-ci.mjs <dataset> <version> [--dry-run]   (dry: upload + check, not live)
 * Exit 3 = refused (the version lost data, or is not newer); nothing changed.
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join, relative } from 'node:path'
import { put } from '@vercel/blob/client'
import { ciUploadAllowed } from '../../lib/national/publish.js'

const [dataset, version, flag] = process.argv.slice(2)
const SITE = process.env.SPILLS_SITE || 'https://earthatlas.org'
if (!process.env.CRON_SECRET) throw new Error('CRON_SECRET missing')
const DIR = join('data/national', dataset, 'build', version)
if (!existsSync(join(DIR, 'dataset.json'))) throw new Error(`missing ${join(DIR, 'dataset.json')}`)
const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]))
const files = walk(DIR).map((f) => relative(DIR, f)).filter((f) => f !== 'dataset.json')
for (const f of files) if (!ciUploadAllowed(`national/${dataset}/${version}/${f}`)) throw new Error(`not a publishable file: ${f}`)

const post = async (path, body) => {
  const r = await fetch(`${SITE}/api/cron/${path}`, { method: 'POST', headers: { authorization: `Bearer ${process.env.CRON_SECRET}`, 'content-type': 'application/json' }, body: JSON.stringify(body) })
  return { status: r.status, ...(await r.json().catch(() => ({}))) }
}
const queue = [...files]
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let f; (f = queue.shift());) {
    const pathname = `national/${dataset}/${version}/${f}`
    for (let attempt = 1; ; attempt++) {
      try {
        const t = await post('spills-upload-token', { pathname })
        if (!t.token) throw new Error(`upload token: ${t.status} ${t.error || ''}`)
        await put(pathname, readFileSync(join(DIR, f)), { access: 'public', token: t.token, contentType: 'application/json' })
        break
      } catch (e) {
        if (attempt >= 3) throw e
        console.warn(`  retry ${f}: ${e.message}`)
        await new Promise((ok) => setTimeout(ok, 5000 * attempt))
      }
    }
  }
}))
console.log(`uploaded ${files.length} files`)
const r = await post('national-publish', { dataset, version, meta: JSON.parse(readFileSync(join(DIR, 'dataset.json'))), dry: flag === '--dry-run' })
if (!r.ok) { console.error(`publish refused (HTTP ${r.status}): ${r.error || 'no answer'}`); process.exit(r.status === 409 ? 3 : 1) }
console.log(r.dry ? `dry run: ${r.files} files checked; the catalog is unchanged` : `live: ${dataset} ${version}${r.deleted?.length ? `; deleted ${r.deleted.join(', ')}` : ''}`)
