#!/usr/bin/env node
/**
 * Publish the Immersive Shoreline View's photo index (scripts/shoreline/earthviews-orient.mjs --all) to Vercel Blob
 * `shoreline/immersive/`, where production reads it (src/shoreline/waterView/earthviews.js). GitHub Actions only: each
 * file goes up with a one-file token from api/cron/shoreline-immersive-upload-token.js (CRON_SECRET), never a Blob
 * token in CI. report.json goes first, index.json last: nothing reads the report, so a run that dies part-way leaves
 * the previous index serving.
 *
 * Gates (the run is refused, nothing uploaded): a sample (--only); fewer photos than --min-photos; more than 2% of
 * photos whose tiles did not load; columns of unequal length.
 *
 * Usage: node scripts/shoreline/earthviews-upload.mjs --dir bake-out [--min-photos 15000] [--dry-run]
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { put } from '@vercel/blob/client'

const arg = (name, dflt) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? dflt : process.argv[i + 1] }
const dir = arg('dir'), dryRun = process.argv.includes('--dry-run'), minPhotos = Number(arg('min-photos', '15000'))
if (!dir) throw new Error('--dir is required')
const refuse = (why) => { console.error(`REFUSED: ${why}`); process.exit(2) }

const indexText = readFileSync(join(dir, 'index.json'), 'utf8'), reportText = readFileSync(join(dir, 'report.json'), 'utf8')
const index = JSON.parse(indexText), report = JSON.parse(reportText)
if (index.sample || report.sample) refuse('this is a sample (--only), not the whole tour')
const n = index.id?.length || 0
for (const col of ['lng', 'lat', 't', 'st', 'h', 'a', 'b', 'q']) if (index[col]?.length !== n) refuse(`column ${col} has ${index[col]?.length} values for ${n} photos`)
if (n < minPhotos) refuse(`${n} photos, under the ${minPhotos} expected`)
const failed = index.q.filter((q) => q === 4).length
if (failed > n * 0.02) refuse(`${failed} of ${n} photos did not load their tiles (over 2%)`)
const t = report.total
console.log(`${n} photos in ${index.stretches.length} stretches: sun ${t.sun + t.sunBorrowedTilt}, neighbors ${t.neighbors}, track ${t.track}, failed ${t.failed}; ${(Buffer.byteLength(indexText) / 1024).toFixed(0)} KB`)
if (dryRun) { console.log('dry run: the gates pass; nothing uploaded'); process.exit(0) }

const tokenUrl = process.env.IMMERSIVE_TOKEN_URL, cron = process.env.CRON_SECRET
if (!tokenUrl || !cron) throw new Error('need IMMERSIVE_TOKEN_URL + CRON_SECRET')
const tokenFor = async (pathname) => {
  const r = await fetch(tokenUrl, { method: 'POST', headers: { authorization: `Bearer ${cron}`, 'content-type': 'application/json' }, body: JSON.stringify({ pathname }) })
  if (!r.ok) throw new Error(`upload token for ${pathname}: HTTP ${r.status} ${await r.text()}`)
  return (await r.json()).token
}
// A client token carries addRandomSuffix / allowOverwrite / cacheControlMaxAge itself; put throws if they are passed again.
for (const [name, text] of [['report.json', reportText], ['index.json', indexText]]) {
  const pathname = `shoreline/immersive/${name}`
  await put(pathname, text, { access: 'public', token: await tokenFor(pathname), contentType: 'application/json' })
  console.log(`published ${pathname}`)
}
