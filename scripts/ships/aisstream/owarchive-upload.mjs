/**
 * Step 3 of the Open Waters archive backfill: scripts/ships/bake-ais/cache/owarchive/{points/*.parquet, index.json} → Blob
 * ships/bake-inputs/salish-v6/owarchive/ (index last), where scripts/ships/bake-ais/fetch_owarchive_points.py reads them in the
 * ships-aisstream-month workflow. A separate prefix from the recorder's own days (…/aisstream/), so the two never write the same
 * file. Uses BLOB_READ_WRITE_TOKEN (.env.local). --dry-run lists what it would upload.
 *   node --env-file=.env.local scripts/ships/aisstream/owarchive-upload.mjs [--dry-run] [--work owarchive-2026-11-gap]
 * --work <folder under scripts/ships/bake-ais/cache>: a later window (owarchive.py with OW_WORK, e.g. a gap in the recorder).
 * Only that folder's day files are uploaded, and its days are ADDED to the index already on Blob (the first backfill's days stay
 * listed). A day the Blob index already has is refused unless --replace is given.
 */
import { readdir, readFile, stat } from 'node:fs/promises'
import { put } from '@vercel/blob'

const wi = process.argv.indexOf('--work')
const WORK = `scripts/ships/bake-ais/cache/${wi > 0 ? process.argv[wi + 1] : 'owarchive'}`
if (!/^scripts\/ships\/bake-ais\/cache\/owarchive[\w-]*$/.test(WORK)) throw new Error(`--work must be an owarchive… folder, got ${WORK}`)
const DIR = `${WORK}/points`
const PREFIX = 'ships/bake-inputs/salish-v6/owarchive'
const dry = process.argv.includes('--dry-run')
const token = process.env.BLOB_READ_WRITE_TOKEN
if (!dry && !token) throw new Error('BLOB_READ_WRITE_TOKEN missing')
const days = (await readdir(DIR)).filter((f) => /^\d{4}-\d{2}-\d{2}\.parquet$/.test(f)).sort()
// The index is worked out (and a clash refused) before any file is written.
let index = JSON.parse(await readFile(`${WORK}/index.json`, 'utf8'))
if (wi > 0) {
  // Add this window's days to the index on Blob instead of replacing it.
  const r = await fetch(`https://fxj3imydg9misw9w.public.blob.vercel-storage.com/${PREFIX}/index.json?t=${Date.now()}`, { cache: 'no-store' })
  if (!r.ok) throw new Error(`Blob index unreadable (HTTP ${r.status}); nothing written to it`)
  const live = await r.json()
  const clash = Object.keys(index.days).filter((d) => live.days[d])
  if (clash.length && !process.argv.includes('--replace')) throw new Error(`already on Blob: ${clash.join(', ')} (use --replace to overwrite)`)
  index = { ...live, days: Object.fromEntries(Object.entries({ ...live.days, ...index.days }).sort()), windows: [...(live.windows || []), { work: WORK.split('/').pop(), ships_asked: index.ships_asked, built_at: index.built_at, days: Object.keys(index.days) }] }
  console.log(`index: ${Object.keys(live.days).length} days on Blob + ${Object.keys(index.days).length - Object.keys(live.days).length} new`)
}
let bytes = 0
for (const f of days) {
  const size = (await stat(`${DIR}/${f}`)).size; bytes += size
  if (dry) continue
  await put(`${PREFIX}/points/${f}`, await readFile(`${DIR}/${f}`), { access: 'public', token, contentType: 'application/vnd.apache.parquet', addRandomSuffix: false, allowOverwrite: true })
}
if (!dry) await put(`${PREFIX}/index.json`, JSON.stringify(index, null, 1), { access: 'public', token, contentType: 'application/json', addRandomSuffix: false, allowOverwrite: true, cacheControlMaxAge: 60 })
console.log(`${dry ? 'would upload' : 'uploaded'} ${days.length} days (${(bytes / 1e6).toFixed(1)} MB) + index.json → ${PREFIX}/`)
