#!/usr/bin/env node
/**
 * Catalog of EarthViews' Puget Sound photo tours: one row per tour with its name, dates, extent and photo count.
 *
 * EarthViews Conservation Society publishes Washington's 360° on-the-water shoreline survey (Washington SB 5104, 2023;
 * public by law, re-flown every two years) as one ArcGIS layer per tour, named SCENES_Puget_Sound_<number>. The
 * Immersive Shoreline View (src/shoreline/waterView) reads one tour today; this lists them all, so the totals are known
 * before any tour's photos are prepared (earthviews-orient.mjs).
 *
 * Per tour: 2 small JSON requests (the layer's id, then one statistics query), plus 1 header request with --check-tiles
 * (is the tour's first photo on the image bucket?). The whole list is about 350 tours: a bulk job, so run it whole only
 * in GitHub Actions (shoreline-immersive-catalog.yml). Locally, prove a change with --limit 2.
 *
 *   node scripts/shoreline/earthviews-catalog.mjs --limit 2 --out <dir>          two tours (a check)
 *   node scripts/shoreline/earthviews-catalog.mjs --only 1014,1000 --out <dir>   these tour numbers
 *   node scripts/shoreline/earthviews-catalog.mjs --all --check-tiles --out <dir>
 * Options: --match <regex> (service names; default ^SCENES_Puget_Sound_1\d{3}$), --concurrency <n> (default 6, max 12).
 * Writes <dir>/catalog.json and prints a summary by year.
 */
import fs from 'node:fs'
import path from 'node:path'

const ORG = 'https://services8.arcgis.com/TxQysjQOALZc2Dyf/arcgis/rest/services'
const CDN = 'https://s3-us-west-2.amazonaws.com/cdn.fishviews.com/tours/'

const args = process.argv.slice(2)
const opt = (name) => { const i = args.indexOf(name); return i < 0 ? null : args[i + 1] }
const has = (name) => args.includes(name)
const OUT = opt('--out'), LIMIT = opt('--limit') ? Number(opt('--limit')) : null
const ONLY = opt('--only') ? new Set(opt('--only').split(',').map((s) => s.trim())) : null
const MATCH = new RegExp(opt('--match') || '^SCENES_Puget_Sound_1\\d{3}$')
const POOL = Math.max(1, Math.min(12, Number(opt('--concurrency')) || 6))
if (!OUT || !(has('--all') || LIMIT || ONLY)) {
  console.error('usage: earthviews-catalog.mjs (--all | --limit <n> | --only <numbers>) --out <dir> [--check-tiles]')
  process.exit(2)
}

async function getJson(url, tries = 4) {
  for (let t = 1; ; t++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(30000) })
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      const j = await r.json()
      if (j.error) throw new Error(j.error.message || 'service error')
      return j
    } catch (e) {
      if (t >= tries) throw e
      await new Promise((ok) => setTimeout(ok, 800 * t * t))
    }
  }
}

const day = (ms) => (ms ? new Date(ms).toISOString().slice(0, 10) : null)
const STATS = encodeURIComponent(JSON.stringify([
  ['count', 'sceneid', 'n'], ['min', 'sceneid', 'first'], ['max', 'sceneid', 'last'],
  ['min', 'timestamp', 't0'], ['max', 'timestamp', 't1'],
  ['min', 'longitude', 'w'], ['max', 'longitude', 'e'], ['min', 'latitude', 's'], ['max', 'latitude', 'n_'],
].map(([statisticType, onStatisticField, outStatisticFieldName]) => ({ statisticType, onStatisticField, outStatisticFieldName }))))

/** One service → its tours (nearly always one): { service, layer, tour, prefix, photos, firstId, lastId, from, to, bbox } */
async function readService(service) {
  const meta = await getJson(`${ORG}/${service}/FeatureServer?f=json`)
  const layer = meta.layers?.[0]?.id
  if (layer == null) return [{ service, error: 'no layer' }]
  const q = await getJson(`${ORG}/${service}/FeatureServer/${layer}/query?where=1%3D1&groupByFieldsForStatistics=displayid,urlprefix&outStatistics=${STATS}&f=json`)
  const rows = []
  for (const f of q.features || []) {
    const a = f.attributes
    const row = {
      service, layer, tour: a.displayid, prefix: a.urlprefix, photos: a.n, firstId: a.first, lastId: a.last,
      from: day(a.t0), to: day(a.t1), bbox: [a.w, a.s, a.e, a.n_].map((x) => (x == null ? null : Math.round(x * 1e5) / 1e5)),
    }
    if (has('--check-tiles') && a.displayid && a.first != null) {
      // The tour's first photo, front face, smallest level: present on the image bucket or not
      const url = `${CDN}${a.displayid}/panos/${String(a.first).padStart(5, '0')}.tiles/f/l1/1/l1_f_1_1.jpg`
      try { row.tiles = (await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(30000) })).status } catch { row.tiles = 0 }
    }
    rows.push(row)
  }
  return rows.length ? rows : [{ service, layer, error: 'no photos' }]
}

const all = (await getJson(`${ORG}?f=json`)).services.filter((s) => s.type === 'FeatureServer').map((s) => s.name).filter((n) => MATCH.test(n)).sort()
let picked = all
if (ONLY) picked = picked.filter((n) => ONLY.has(n.replace(/^.*_/, '')))
if (LIMIT) picked = picked.slice(0, LIMIT)
const sample = picked.length < all.length
console.log(`${all.length} tour layers match; reading ${picked.length}${sample ? ' — a sample' : ''}, ${POOL} at a time`)

const tours = []
{
  let next = 0
  await Promise.all(Array.from({ length: POOL }, async () => {
    while (next < picked.length) {
      const name = picked[next++]
      try { tours.push(...await readService(name)) } catch (e) { tours.push({ service: name, error: String(e.message || e) }) }
    }
  }))
}
tours.sort((a, b) => a.service.localeCompare(b.service) || String(a.tour).localeCompare(String(b.tour)))

const good = tours.filter((t) => !t.error), bad = tours.filter((t) => t.error)
const byYear = {}
for (const t of good) { const y = (t.from || 'unknown').slice(0, 4); byYear[y] ??= { tours: 0, photos: 0 }; byYear[y].tours++; byYear[y].photos += t.photos }
const total = good.reduce((n, t) => n + t.photos, 0)
const box = good.reduce((b, t) => (t.bbox.some((x) => x == null) ? b : [Math.min(b[0], t.bbox[0]), Math.min(b[1], t.bbox[1]), Math.max(b[2], t.bbox[2]), Math.max(b[3], t.bbox[3])]), [Infinity, Infinity, -Infinity, -Infinity])

console.log(`\n${good.length} tours, ${total.toLocaleString('en-US')} photos${bad.length ? `, ${bad.length} layers could not be read` : ''}`)
for (const y of Object.keys(byYear).sort()) console.log(`  ${y}: ${String(byYear[y].tours).padStart(4)} tours ${byYear[y].photos.toLocaleString('en-US').padStart(10)} photos`)
if (good.length) console.log(`  extent: ${box.map((x) => x.toFixed(3)).join(', ')}`)
if (has('--check-tiles')) console.log(`  first photo on the image bucket: ${good.filter((t) => t.tiles === 200).length} of ${good.length} tours`)
const big = [...good].sort((a, b) => b.photos - a.photos).slice(0, 5)
if (big.length) console.log(`  largest: ${big.map((t) => `${t.tour} ${t.photos.toLocaleString('en-US')}`).join('; ')}`)
for (const t of bad) console.log(`  not read: ${t.service} (${t.error})`)

fs.mkdirSync(OUT, { recursive: true })
const file = path.join(OUT, 'catalog.json')
fs.writeFileSync(file, JSON.stringify({ v: 1, generated: new Date().toISOString(), sample, layers: all.length, photos: total, byYear, bbox: good.length ? box : null, tours }, null, 1) + '\n')
console.log(`\nwrote ${file} (${Math.round(fs.statSync(file).size / 1024)} KB)`)
