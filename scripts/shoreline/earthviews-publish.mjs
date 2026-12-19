#!/usr/bin/env node
/**
 * Publishes prepared EarthViews tours for the Immersive Shoreline View (src/shoreline/waterView) to Vercel Blob
 * `shoreline/immersive/v2/`:
 *   tours/<tour>.json   one tour's photo index, as earthviews-orient.mjs wrote it
 *   overview.json       every published tour's track as simplified lines (the map layer when zoomed out)
 *   manifest.json       the list of published tours: number, name, dates, extent, photo count, share with a measured
 *                       heading, `filled`, the share whose heading is the direction of travel plus the camera's
 *                       mount angle, and `listed`, the photo count the catalog gave when it was prepared (the weekly
 *                       check prepares a tour again when that changes). The site reads this first and then only the tours near the view, so a tour published
 *                       here shows up on the site with no code change. Also `held`: tours a gate refused.
 * Tours go up first and the manifest last, so a run that dies part-way leaves the previous manifest serving.
 * Tours already published and not in this run stay as they are (the manifest and overview are merged, not replaced).
 *
 * Gates, per tour (a refused tour is not uploaded; it is listed under `held` with the reason, and the others go on):
 *   a sample (--only); columns of unequal length; under 98% of the photos the catalog lists; over 2% of photos whose
 *   tiles did not load. There is no way to override a gate.
 *
 * GitHub Actions only (shoreline-immersive-tours.yml): each file goes up with a one-file token from
 * api/cron/shoreline-immersive-upload-token.js (CRON_SECRET), never a Blob token in CI.
 *
 *   node scripts/shoreline/earthviews-publish.mjs --dir <results> --catalog <catalog.json> [--dry-run]
 *   node … --dir <results> --catalog <catalog.json> --local public/dev-data/shoreline-immersive/v2 --allow-sample
 *       localhost: writes the same files to a folder instead (samples allowed there only)
 */
import fs from 'node:fs'
import path from 'node:path'
import { fillHeadings, fixYears } from './earthviews-fill.mjs'

const arg = (name, dflt) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? dflt : process.argv[i + 1] }
const has = (name) => process.argv.includes(`--${name}`)
const dir = arg('dir'), local = arg('local'), dryRun = has('dry-run')
const BASE = arg('base-url', 'https://fxj3imydg9misw9w.public.blob.vercel-storage.com/shoreline/immersive/v2/')
if (!dir || !arg('catalog')) { console.error('usage: earthviews-publish.mjs --dir <results> --catalog <catalog.json> [--dry-run | --local <dir> [--allow-sample]]'); process.exit(2) }
if (has('allow-sample') && !local) { console.error('--allow-sample is for --local only'); process.exit(2) }
const SAFE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/

const catalog = new Map(JSON.parse(fs.readFileSync(arg('catalog'), 'utf8')).tours.filter((t) => t.tour).reverse().map((t) => [t.tour, t]))   // listed twice: the first layer's number
// Every <something>/index.json under --dir that has a report.json beside it
const found = []
;(function walk(d, depth) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (e.isDirectory() && depth < 4) walk(path.join(d, e.name), depth + 1)
    else if (e.name === 'index.json' && fs.existsSync(path.join(d, 'report.json'))) found.push(d)
  }
})(dir, 0)
if (!found.length) { console.error(`no prepared tours under ${dir}`); process.exit(1) }

// Douglas–Peucker on [lng, lat] with a tolerance in meters
function simplify(pts, tol) {
  if (pts.length < 3) return pts
  const k = 111320 * Math.cos(pts[0][1] * Math.PI / 180), keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1
  const stack = [[0, pts.length - 1]]
  while (stack.length) {
    const [a, b] = stack.pop(), ax = pts[a][0] * k, ay = pts[a][1] * 110574, dx = pts[b][0] * k - ax, dy = pts[b][1] * 110574 - ay, len = Math.hypot(dx, dy) || 1e-9
    let worst = -1, wd = tol
    for (let i = a + 1; i < b; i++) {
      const px = pts[i][0] * k - ax, py = pts[i][1] * 110574 - ay
      const t = Math.max(0, Math.min(1, (px * dx + py * dy) / (len * len))), d = Math.hypot(px - t * dx, py - t * dy)
      if (d > wd) { wd = d; worst = i }
    }
    if (worst > 0) { keep[worst] = 1; stack.push([a, worst], [worst, b]) }
  }
  return pts.filter((_, i) => keep[i])
}

const ready = [], held = [], seenTours = new Set()
for (const d of found) {
  const x = JSON.parse(fs.readFileSync(path.join(d, 'index.json'), 'utf8')), report = JSON.parse(fs.readFileSync(path.join(d, 'report.json'), 'utf8'))
  const tour = x.tour, cat = catalog.get(tour), n = x.id?.length || 0
  // EarthViews lists a few tours under two layers (the same photos twice): the first copy found is published
  if (seenTours.has(tour)) { console.log(`skipped a second copy of ${tour}`); continue }
  seenTours.add(tour)
  const hold = (why) => { held.push({ tour, photos: cat?.photos ?? null, why }); console.log(`HELD ${tour}: ${why}`) }
  if (!tour || !SAFE.test(tour)) { hold('its name cannot be used as a file name'); continue }
  if (!cat) { hold('not in the catalog'); continue }
  if ((x.sample || report.sample) && !has('allow-sample')) { hold('a sample (--only), not the whole tour'); continue }
  const cols = ['lng', 'lat', 't', 'st', 'h', 'a', 'b', 'q'].filter((c) => x[c]?.length !== n)
  if (cols.length) { hold(`columns of unequal length (${cols.join(', ')})`); continue }
  if (!has('allow-sample') && n < cat.photos * 0.98) { hold(`${n} photos prepared, the catalog lists ${cat.photos}`); continue }
  const failed = x.q.filter((q) => q === 4).length
  if (failed > n * 0.02) { hold(`${failed} of ${n} photos did not load their tiles (over 2%)`); continue }
  // The track, per stretch, simplified to 8 m
  const lines = [], byStretch = new Map()
  x.id.forEach((_, i) => { if (x.q[i] === 4) return; if (!byStretch.has(x.st[i])) byStretch.set(x.st[i], []); byStretch.get(x.st[i]).push([x.lng[i], x.lat[i]]) })
  for (const pts of byStretch.values()) if (pts.length > 1) lines.push(simplify(pts, 8).map(([a, b]) => [Math.round(a * 1e5) / 1e5, Math.round(b * 1e5) / 1e5]))
  let w = Infinity, s = Infinity, e = -Infinity, nn = -Infinity
  x.lng.forEach((v, i) => { if (x.q[i] === 4) return; w = Math.min(w, v); e = Math.max(e, v); s = Math.min(s, x.lat[i]); nn = Math.max(nn, x.lat[i]) })
  const redated = fixYears(x, tour)
  if (redated) console.log(`${tour}: ${redated} photos carried a wrong year and were moved to the year in the tour's name`)
  const ts = x.t.filter((_, i) => x.q[i] !== 4).sort((a, b) => a - b), mid = ts[ts.length >> 1], day = (sec) => new Date(sec * 1000).toISOString().slice(0, 10)
  const no = Number(cat.service.replace(/^.*_/, ''))
  if (!Number.isInteger(no) || no < 1 || no > 20000) { hold(`no tour number in its layer name (${cat.service})`); continue }
  // Photos with no sun heading take the direction of travel plus the camera's mount angle (earthviews-fill.mjs)
  const fill = fillHeadings(x), kept = n - failed
  const filled = kept ? Math.round((fill.filled / kept) * 100) / 100 : 0
  ready.push({
    text: JSON.stringify(x), lines,
    // year: the middle photo's (a few tours carry a stray date at one end)
    entry: { no, tour, listed: cat.photos, year: new Date(mid * 1000).getUTCFullYear(), from: day(ts[0]), to: day(ts[ts.length - 1]), photos: n - failed, stretches: x.stretches.length, good: report.total.good, filled,
      bbox: [w, s, e, nn].map((v) => Math.round(v * 1e5) / 1e5), sample: x.sample || undefined, file: `tours/${tour}.json` },
  })
}
ready.sort((a, b) => a.entry.no - b.entry.no)
const dup = ready.find((r, i) => i && ready[i - 1].entry.no === r.entry.no)
if (dup) { console.error(`two prepared tours share the number ${dup.entry.no}`); process.exit(1) }

// What is already published: kept unless this run replaces it
async function existing(name) {
  try {
    if (local) return JSON.parse(fs.readFileSync(path.join(local, name), 'utf8'))
    const r = await fetch(`${BASE}${name}?t=${Date.now()}`)
    if (r.status === 404) return null
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    return await r.json()
  } catch (e) {
    if (local && e.code === 'ENOENT') return null
    throw new Error(`could not read the published ${name}: ${e.message}`)   // never publish over a manifest that could not be read
  }
}
const was = await existing('manifest.json'), wasOverview = await existing('overview.json')
const mine = new Set(ready.map((r) => r.entry.tour))
const tours = [...(was?.tours || []).filter((t) => !mine.has(t.tour)), ...ready.map((r) => r.entry)].sort((a, b) => a.no - b.no)
const heldNow = new Set(held.map((h) => h.tour))
const manifest = { v: 2, generated: new Date().toISOString(), photos: tours.reduce((n, t) => n + t.photos, 0), tours,
  held: [...(was?.held || []).filter((h) => !mine.has(h.tour) && !heldNow.has(h.tour)), ...held] }
const overview = { type: 'FeatureCollection', features: [
  ...(wasOverview?.features || []).filter((f) => !mine.has(f.properties.tour)),
  ...ready.filter((r) => r.lines.length).map((r) => ({ type: 'Feature', properties: { no: r.entry.no, tour: r.entry.tour, year: r.entry.year, n: r.entry.photos }, geometry: { type: 'MultiLineString', coordinates: r.lines } })),
].sort((a, b) => a.properties.no - b.properties.no) }
const manifestText = JSON.stringify(manifest), overviewText = JSON.stringify(overview)

console.log(`\n${ready.length} tours pass (${ready.reduce((n, r) => n + r.entry.photos, 0).toLocaleString('en-US')} photos), ${held.length} held; the manifest will list ${tours.length} tours, ${manifest.photos.toLocaleString('en-US')} photos`)
console.log(`manifest ${(manifestText.length / 1024).toFixed(0)} KB, overview ${(overviewText.length / 1024).toFixed(0)} KB, tour files ${(ready.reduce((n, r) => n + r.text.length, 0) / 1048576).toFixed(1)} MB`)
if (!ready.length) { console.error('nothing to publish'); process.exit(held.length ? 3 : 1) }
if (dryRun) { console.log('dry run: nothing uploaded'); process.exit(0) }

if (local) {
  fs.mkdirSync(path.join(local, 'tours'), { recursive: true })
  for (const r of ready) fs.writeFileSync(path.join(local, r.entry.file), r.text)
  fs.writeFileSync(path.join(local, 'overview.json'), overviewText)
  fs.writeFileSync(path.join(local, 'manifest.json'), manifestText)
  console.log(`wrote ${ready.length} tours, overview.json and manifest.json → ${local}`)
  process.exit(0)
}

const { put } = await import('@vercel/blob/client')
const tokenUrl = process.env.IMMERSIVE_TOKEN_URL, cron = process.env.CRON_SECRET
if (!tokenUrl || !cron) throw new Error('need IMMERSIVE_TOKEN_URL + CRON_SECRET')
async function upload(name, text) {
  const pathname = `shoreline/immersive/v2/${name}`
  for (let attempt = 1; ; attempt++) {
    try {
      const r = await fetch(tokenUrl, { method: 'POST', headers: { authorization: `Bearer ${cron}`, 'content-type': 'application/json' }, body: JSON.stringify({ pathname }) })
      if (!r.ok) throw new Error(`upload token for ${pathname}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`)
      // A client token carries addRandomSuffix / allowOverwrite / cacheControlMaxAge itself; put throws if they are passed again.
      await put(pathname, text, { access: 'public', token: (await r.json()).token, contentType: 'application/json' })
      return
    } catch (e) {
      if (attempt >= 3) throw e
      await new Promise((ok) => setTimeout(ok, 2000 * attempt))
    }
  }
}
let done = 0
for (const r of ready) { await upload(r.entry.file, r.text); if (++done % 25 === 0) console.log(`  ${done} / ${ready.length} tours uploaded`) }
await upload('overview.json', overviewText)
await upload('manifest.json', manifestText)
console.log(`published ${ready.length} tours, overview.json and manifest.json`)
