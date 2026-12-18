#!/usr/bin/env node
/**
 * Prepares EarthViews panoramas for /shoreline's Immersive Shoreline View (src/shoreline/waterView).
 * EarthViews publishes each photo's position and time but no yaw / pitch / roll, so both are measured from the picture:
 *   tilt     the sea horizon, found in every compass direction and fitted as el = a·cos(yaw) + b·sin(yaw) + c
 *   heading  where the sun sits in the leveled picture, against the sun's true bearing at the scene's time
 *            (scene clocks are Pacific wall-clock time stored as if UTC)
 * Reads the smallest cube tiles: 6 × ~40 KB per photo, from EarthViews' public bucket.
 *
 * The track is split into stretches by itself: a new stretch starts where two photos in id order are more than 60 m or
 * 120 s apart (20 stretches over the 18,530 photos, 29 to 4,396 photos each).
 *
 *   --list                         print the stretches; fetches the photo list only (10 requests), no images
 *   13716 13704                    print the fit for these photos
 *   --only 13700-13790,4000-4014 --out public/dev-data/shoreline-immersive
 *                                  a SAMPLE: only these photos, written as index.json + report.json for localhost
 *   --all --out bake-out           every photo. A BULK JOB (about 111,000 image fetches, ~3 GB): GitHub Actions only,
 *                                  .github/workflows/shoreline-immersive-bake.yml; publish with earthviews-upload.mjs
 *   --tour <name> --service <SCENES_…> --layer <id>   another tour (from earthviews-catalog.mjs); default San Juan Island
 * Options: --concurrency 6 (photos at once), --no-cache (do not keep tiles on disk; CI), --refresh (re-fetch the photo list).
 * Locally, tiles and the photo list are kept in data/shoreline/earthviews-cache (git-ignored), so a re-run fetches nothing.
 *
 * index.json  v, tour, generated, sample, stretches [{ from, to, n, day, good }], and one column per field, a value per
 *             photo: id, lng, lat, t (seconds), st (its stretch), h (heading, degrees, or null), a, b (tilt), q:
 *               0 heading from the sun, tilt from this photo's own horizon     2 heading taken from its two neighbors
 *               1 heading from the sun, tilt borrowed (no usable horizon)      3 no heading: the viewer uses the track
 *                                                                              4 the photo's tiles did not load
 * raw.json    per photo, what was measured before any choosing (white-sky cells, horizon fit), for reworking the sun
 *             choice later without fetching images again.
 * report.json the same counts per day and per stretch, with how far the leveled sun sits from its true height.
 */
import sharp from 'sharp'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { levelMatrix } from '../../src/shoreline/waterView/level.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const CACHE = path.join(ROOT, 'data/shoreline/earthviews-cache')
// Which tour: the San Juan Island one unless --tour <name> --service <SCENES_…> --layer <id> name another (all three
// come from earthviews-catalog.mjs's catalog.json).
const targ = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : process.argv[i + 1] }
const TOUR = targ('tour', 'san-juan-islands-09-24-2024')
const DEFAULT_TOUR = TOUR === 'san-juan-islands-09-24-2024'
const SCENES = `https://services8.arcgis.com/TxQysjQOALZc2Dyf/arcgis/rest/services/${targ('service', 'SCENES_Puget_Sound_1014')}/FeatureServer/${targ('layer', '288')}/query`
if (!DEFAULT_TOUR && (targ('service') == null || targ('layer') == null)) { console.error('--tour needs --service and --layer too'); process.exit(1) }
const TAG = DEFAULT_TOUR ? '' : `${TOUR}__`   // cache file prefix, so tours never share a photo number's files
const R = Math.PI / 180

/** Scene clocks are Pacific wall-clock time stored as if UTC: hours to add for true UTC (7 in daylight time, 8 in standard). */
function pacificOffsetHours(ts) {
  const d = new Date(ts), y = d.getUTCFullYear()
  const nthSunday = (month, n) => { const first = new Date(Date.UTC(y, month, 1)).getUTCDay(); return Date.UTC(y, month, 1 + ((7 - first) % 7) + 7 * (n - 1), 2) }
  return ts >= nthSunday(2, 2) && ts < nthSunday(10, 1) ? 7 : 8
}
function sunAt(tsUtcMs, lat, lng) { // NOAA low-precision solar position
  const d = tsUtcMs / 86400000 + 2440587.5 - 2451545, g = (357.529 + 0.98560028 * d) * R, q = 280.459 + 0.98564736 * d
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * R, e = (23.439 - 0.00000036 * d) * R
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L))
  const gmst = (18.697374558 + 24.06570982441908 * d) % 24, ha = (gmst * 15 + lng) * R - ra
  const el = Math.asin(Math.sin(lat * R) * Math.sin(dec) + Math.cos(lat * R) * Math.cos(dec) * Math.cos(ha))
  const az = Math.atan2(-Math.sin(ha), Math.tan(dec) * Math.cos(lat * R) - Math.sin(lat * R) * Math.cos(ha))
  return { az: (az / R + 360) % 360, el: el / R }
}

let CACHING = true
async function getTile(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(30000) })
      if (r.ok) return Buffer.from(await r.arrayBuffer())
      if (r.status < 500 && r.status !== 429) throw Object.assign(new Error(`${r.status}`), { final: true })
      throw new Error(`${r.status}`)
    } catch (e) {
      if (e.final || attempt >= 4) throw e
      await new Promise((ok) => setTimeout(ok, 800 * 2 ** attempt))
    }
  }
}
async function loadFaces(id) {
  const faces = {}
  for (const f of 'frblud') {
    const file = path.join(CACHE, `${TAG}${id}_${f}.jpg`)
    let buf = CACHING && fs.existsSync(file) ? fs.readFileSync(file) : null
    if (!buf) {
      buf = await getTile(`https://s3-us-west-2.amazonaws.com/cdn.fishviews.com/tours/${TOUR}/panos/${String(id).padStart(5, '0')}.tiles/${f}/l1/1/l1_${f}_1_1.jpg`)
      if (CACHING) fs.writeFileSync(file, buf)
    }
    const { data, info } = await sharp(buf).raw().toBuffer({ resolveWithObject: true })
    faces[f] = { data, w: info.width, h: info.height, ch: info.channels }
  }
  return faces
}
// Panorama frame: [right, up, forward]. krpano cube: u's bottom edge and d's top edge meet the front face.
const DIR = { f: (u, v) => [u, -v, 1], r: (u, v) => [1, -v, -u], b: (u, v) => [-u, -v, -1], l: (u, v) => [-1, -v, u], u: (u, v) => [u, 1, v], d: (u, v) => [u, -1, -v] }
function lum(faces, [x, y, z]) {
  const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z)
  let f, u, v
  if (az >= ax && az >= ay) { f = z > 0 ? 'f' : 'b'; u = x / z; v = -y / az }
  else if (ax >= ay) { f = x > 0 ? 'r' : 'l'; u = -z / x; v = -y / ax }
  else { f = y > 0 ? 'u' : 'd'; u = x / ay; v = y > 0 ? z / y : -z / ay }
  const F = faces[f], px = Math.min(F.w - 1, Math.max(0, Math.floor(((u + 1) / 2) * F.w))), py = Math.min(F.h - 1, Math.max(0, Math.floor(((v + 1) / 2) * F.h)))
  const o = (py * F.w + px) * F.ch
  return 0.299 * F.data[o] + 0.587 * F.data[o + 1] + 0.114 * F.data[o + 2]
}

/** The sharpest "brighter above, darker below" edge within ±15° of level, for each degree of yaw. */
function horizonCandidates(faces) {
  const pts = []
  for (let yaw = 0; yaw < 360; yaw++) {
    const L = []
    for (let i = 0; i <= 300; i++) { const el = (15 - i * 0.1) * R; L.push(lum(faces, [Math.sin(yaw * R) * Math.cos(el), Math.sin(el), Math.cos(yaw * R) * Math.cos(el)])) }
    let best = 0, at = -1
    for (let i = 6; i < 295; i++) {
      const above = (L[i - 5] + L[i - 4] + L[i - 3] + L[i - 2]) / 4, below = (L[i + 2] + L[i + 3] + L[i + 4] + L[i + 5]) / 4
      if (above - below > best) { best = above - below; at = i }
    }
    if (at >= 0 && best > 12) pts.push({ yaw, el: 15 - at * 0.1 })
  }
  return pts
}
function solve3(A, y) { // 3×3 by Cramer
  const det = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0])
  const D = det(A)
  if (Math.abs(D) < 1e-9) return null
  return [0, 1, 2].map((k) => det(A.map((row, i) => row.map((c, j) => (j === k ? y[i] : c)))) / D)
}
const row = (p) => [Math.cos(p.yaw * R), Math.sin(p.yaw * R), 1]
const model = (m, p) => m[0] * Math.cos(p.yaw * R) + m[1] * Math.sin(p.yaw * R) + m[2]
/** Robust fit of el = a·cos(yaw) + b·sin(yaw) + c: treelines and waterlines are outliers. */
function fitHorizon(pts) {
  if (pts.length < 3) return null   // no sea horizon found at all (fog, or land all round): nothing to fit
  let seed = 12345
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
  let best = null
  for (let it = 0; it < 4000; it++) {
    const s = [0, 1, 2].map(() => pts[Math.floor(rnd() * pts.length)])
    const m = solve3(s.map(row), s.map((p) => p.el))
    if (!m || Math.hypot(m[0], m[1]) > 12 || Math.abs(m[2]) > 2) continue
    const inl = pts.filter((p) => Math.abs(model(m, p) - p.el) < 0.3)
    if (!best || inl.length > best.inl.length) best = { m, inl }
  }
  if (!best) return null
  // Least squares on the inliers
  const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], y = [0, 0, 0]
  for (const p of best.inl) { const r = row(p); for (let i = 0; i < 3; i++) { y[i] += r[i] * p.el; for (let j = 0; j < 3; j++) A[i][j] += r[i] * r[j] } }
  const m = solve3(A, y) || best.m
  const inl = pts.filter((p) => Math.abs(model(m, p) - p.el) < 0.3)
  return { a: m[0], b: m[1], c: m[2], inliers: inl.length, of: pts.length }
}
const mul = (M, v) => M.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2])

/**
 * The sky's fully white pixels (more than 8° up), counted on a 2° grid: per cell, how many of its pixels are white and
 * where their middle is. Kept per photo in raw.json, so the choice of which white patch is the sun can be reworked
 * later without fetching a single image again. → [{ k: el*NA+az cell, n, of: pixels in the cell, az, el: degrees }]
 */
const NA = 180, EL0 = 8, NE = 41, luts = new Map()   // cells from 8° up: under that is water glitter and the far shore
function skyLut(F, f) {   // per face size: each pixel's cell (or -1 below the floor) and its direction; built once
  const key = `${f}${F.w}x${F.h}`
  if (luts.has(key)) return luts.get(key)
  const cell = new Int32Array(F.w * F.h).fill(-1), dir = new Float32Array(F.w * F.h * 3)
  for (let y = 0; y < F.h; y++) for (let x = 0; x < F.w; x++) {
    const d = DIR[f](((x + 0.5) / F.w) * 2 - 1, ((y + 0.5) / F.h) * 2 - 1), m = Math.hypot(...d), i = y * F.w + x
    dir[i * 3] = d[0] / m; dir[i * 3 + 1] = d[1] / m; dir[i * 3 + 2] = d[2] / m
    const el = Math.asin(d[1] / m) / R, az = (Math.atan2(d[0], d[2]) / R + 360) % 360
    if (el < EL0) continue
    cell[i] = Math.min(NE - 1, Math.floor((el - EL0) / 2)) * NA + Math.min(NA - 1, Math.floor(az / 2))
  }
  const lut = { cell, dir }; luts.set(key, lut); return lut
}
const cellTotals = new Map()   // face-size signature → pixels per cell over all six faces
function skyBins(faces) {
  const sig = 'frblud'.split('').map((f) => `${faces[f].w}x${faces[f].h}`).join(',')
  if (!cellTotals.has(sig)) {
    const tot = new Int32Array(NA * NE)
    for (const f of 'frblud') { const { cell } = skyLut(faces[f], f); for (let i = 0; i < cell.length; i++) if (cell[i] >= 0) tot[cell[i]]++ }
    cellTotals.set(sig, tot)
  }
  const tot = cellTotals.get(sig), acc = new Map()
  for (const f of 'frblud') {
    const F = faces[f], { cell, dir } = skyLut(F, f), ch = F.ch, data = F.data
    for (let i = 0, o = 0; i < cell.length; i++, o += ch) {
      if (cell[i] < 0 || data[o] < 252 || data[o + 1] < 252 || data[o + 2] < 252) continue
      let c = acc.get(cell[i]); if (!c) acc.set(cell[i], c = [0, 0, 0, 0])
      c[0] += dir[i * 3]; c[1] += dir[i * 3 + 1]; c[2] += dir[i * 3 + 2]; c[3]++
    }
  }
  const r2 = (x) => Math.round(x * 100) / 100
  return [...acc.entries()].map(([k, c]) => { const m = Math.hypot(c[0], c[1], c[2]); return { k, n: c[3], of: tot[k], az: r2((Math.atan2(c[0], c[2]) / R + 360) % 360), el: r2(Math.asin(c[1] / m) / R) } })
}
/**
 * Bright patches that could be the sun: white cells joined into connected patches. A sunlit cloud is one too, so every
 * patch of 300+ pixels is returned, largest first; the caller keeps the one at the sun's true height (pickSun).
 * With `solid` (0–1), only cells at least that full of white count, which parts the sun's core from cloud beside it.
 * → [{ dir: unit vector in the panorama frame, px }]
 */
function sunBlobs(bins, solid = 0) {
  const on = new Map(bins.filter((c) => c.n >= solid * c.of).map((c) => [c.k, c])), seen = new Set(), blobs = []
  for (const k0 of on.keys()) {
    if (seen.has(k0)) continue
    const sum = [0, 0, 0, 0], todo = [k0]; seen.add(k0)
    while (todo.length) {
      const k = todo.pop(), c = on.get(k), e = Math.floor(k / NA), a = k % NA
      const ce = Math.cos(c.el * R)
      sum[0] += c.n * ce * Math.sin(c.az * R); sum[1] += c.n * Math.sin(c.el * R); sum[2] += c.n * ce * Math.cos(c.az * R); sum[3] += c.n
      // Neighbors: one cell in elevation, and as many in azimuth as cover 2° of sky at this height (cells narrow toward the zenith)
      const reach = Math.min(NA / 2, Math.ceil(1 / Math.cos((EL0 + 1 + e * 2) * R)))
      for (let de = -1; de <= 1; de++) for (let da = -reach; da <= reach; da++) {
        const e2 = e + de; if (e2 < 0 || e2 >= NE) continue
        const k2 = e2 * NA + ((a + da + NA) % NA)
        if (on.has(k2) && !seen.has(k2)) { seen.add(k2); todo.push(k2) }
      }
    }
    if (sum[3] < 300) continue   // too few pixels to place: the sun behind trees or a hill, or a scrap of cloud
    const m = Math.hypot(sum[0], sum[1], sum[2])
    blobs.push({ dir: [sum[0] / m, sum[1] / m, sum[2] / m], px: sum[3] })
  }
  return blobs.sort((p, q) => q.px - p.px)
}

// ─── Arguments ───
const argv = process.argv.slice(2)
const flag = (n) => argv.includes(`--${n}`)
const opt = (n, d) => { const i = argv.indexOf(`--${n}`); return i < 0 ? d : argv[i + 1] }
const ranges = (text) => text.split(',').filter(Boolean).flatMap((a) => { const [x, y] = a.split('-').map(Number); return Array.from({ length: (y ?? x) - x + 1 }, (_, i) => x + i) })
const bare = argv.filter((a, i) => /^\d/.test(a) && !/^--(only|out|concurrency|tour|service|layer)$/.test(argv[i - 1] || ''))
const only = opt('only') ? new Set(ranges(opt('only'))) : bare.length ? new Set(ranges(bare.join(','))) : null
const outDir = opt('out'), all = flag('all'), list = flag('list'), verbose = bare.length > 0
const POOL = Math.max(1, Math.min(16, Number(opt('concurrency', '6'))))
CACHING = !flag('no-cache')
if (!list && !only && !all) { console.error('usage: earthviews-orient.mjs --list | <sceneid>… | --only <from-to,…> --out <dir> | --all --out <dir>   (see the header)'); process.exit(1) }
if (all && only) { console.error('--all and --only do not go together'); process.exit(1) }
if ((all || opt('only')) && !outDir) { console.error('--out <dir> is required'); process.exit(1) }
if (CACHING) fs.mkdirSync(CACHE, { recursive: true })

// ─── The photo list, and its stretches ───
async function fetchAllScenes() {
  const file = path.join(CACHE, `${TAG}scenes.json`)
  if (CACHING && !flag('refresh') && fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'))
  const rows = []
  for (let offset = 0; ; ) {
    const qs = new URLSearchParams({ where: '1=1', outFields: 'sceneid,timestamp,latitude,longitude', returnGeometry: 'false', orderByFields: 'sceneid', resultOffset: String(offset), resultRecordCount: '2000', f: 'json' })
    const j = await (await fetch(`${SCENES}?${qs}`)).json()
    if (j.error) throw new Error(`EarthViews photo list: ${JSON.stringify(j.error).slice(0, 200)}`)
    const got = (j.features || []).map((f) => f.attributes)
    rows.push(...got); offset += got.length
    if (!got.length || !j.exceededTransferLimit) break
  }
  if (CACHING) fs.writeFileSync(file, JSON.stringify(rows))
  return rows
}
const GAP_M = 60, GAP_S = 120
const meters = (p, q) => Math.hypot((q.longitude - p.longitude) * 111320 * Math.cos(p.latitude * R), (q.latitude - p.latitude) * 110574)
const dayOf = (ts) => new Date(ts).toISOString().slice(0, 10)
const scenesAll = (await fetchAllScenes()).filter((x) => Number.isFinite(x.latitude) && Number.isFinite(x.longitude)).sort((x, y) => x.sceneid - y.sceneid)
const stretchOf = new Map(), stretches = []
scenesAll.forEach((x, i) => {
  const p = scenesAll[i - 1]
  if (!p || meters(p, x) > GAP_M || Math.abs(x.timestamp - p.timestamp) > GAP_S * 1000) stretches.push({ from: x.sceneid, to: x.sceneid, n: 0, day: dayOf(x.timestamp) })
  const st = stretches[stretches.length - 1]
  st.to = x.sceneid; st.n++; stretchOf.set(x.sceneid, stretches.length - 1)
})
if (list) {
  console.log(`${scenesAll.length} photos in ${stretches.length} stretches (a new stretch where photos are more than ${GAP_M} m or ${GAP_S} s apart)`)
  stretches.forEach((st, k) => console.log(`${String(k).padStart(3)}  ${st.from}-${st.to}  ${String(st.n).padStart(5)} photos  ${st.day}`))
  process.exit(0)
}
const picked = scenesAll.filter((x) => !only || only.has(x.sceneid))
for (const id of only || []) if (!stretchOf.has(id)) console.log(`scene ${id}: not in the EarthViews layer`)
if (!picked.length) { console.error('no photos to prepare'); process.exit(1) }
console.log(`${picked.length} photos to prepare (${picked.length * 6} tiles), ${POOL} at a time${all ? '' : ' — a sample'}`)

const elOf = (d) => Math.atan2(d[1], Math.hypot(d[0], d[2])) / R, yawOf = (d) => Math.atan2(d[0], d[2]) / R
const median = (v) => { const s = [...v].sort((a, b) => a - b); return s[s.length >> 1] }
// Pass 1: the horizon fit, kept only when the leveled sun then sits within 1.5° of its true height
async function measure(s) {
  const id = s.sceneid, truth = sunAt(s.timestamp + pacificOffsetHours(s.timestamp) * 3600000, s.latitude, s.longitude)
  let faces
  try { faces = await loadFaces(id) } catch (e) { return { id, s, truth, failed: String(e.message || e) } }
  // One unreadable photo must not end a run of thousands: it is recorded as failed and counted by the uploader's gate
  let blobs, fit, bins, fit0
  try {
    bins = skyBins(faces)
    blobs = candidates(bins)
    fit0 = fit = fitHorizon(horizonCandidates(faces))
  } catch (e) { return { id, s, truth, failed: String(e.message || e) } }
  if (fit && fit.inliers < 60) fit = null
  // With a horizon fit, the sun is the one blob the fit puts within 1.5° of the sun's true height. Blobs but no such one:
  // the fit is not trusted either (pass 2 then tries borrowed tilts).
  let sun = null
  if (fit && blobs.length) {
    sun = pickSun(blobs, [fit], truth, 1.5)?.sun ?? null
    if (!sun) fit = null
  }
  return { id, s, truth, sun, blobs: sun ? [sun] : blobs, fit, raw: { bins, fit: fit0 } }
}
// Sun candidates: the white patches whole, and their solid cores at three strictnesses (a core parts the sun from
// cloud touching it; which strictness does so varies with the exposure)
const SOLID = targ('solid', '0.6,0.85,0.95').split(',').map(Number)
function candidates(bins) {
  const out = sunBlobs(bins)
  for (const level of SOLID) for (const c of sunBlobs(bins, level)) if (!out.some((o) => apart(o.dir, c.dir) < 1.5)) out.push(c)
  return out
}
const apart = (p, q) => Math.acos(Math.max(-1, Math.min(1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2]))) / R
/**
 * The blob that is the sun: under the best of `tilts`, the one whose leveled height is nearest the sun's true height,
 * if that is within `tol` degrees, the sun is at least 10° up, and no other blob more than 10° away also fits (two
 * candidates = a bright cloud at the sun's height: no way to tell them apart). → { sun: { dir }, tilt, err } or null
 */
function pickSun(blobs, tilts, truth, tol) {
  if (truth.el < 10) return null   // a sun this low is cut by the 8° floor and the far shore
  const scored = blobs.map((bl) => {
    let best = null
    for (const t of tilts) { const err = Math.abs(elOf(mul(levelMatrix(t.a, t.b), bl.dir)) - truth.el); if (!best || err < best.err) best = { tilt: t, err } }
    return { sun: { dir: bl.dir }, ...best }
  }).filter((c) => c.err <= tol).sort((p, q) => p.err - q.err)
  if (!scored.length || scored.some((c) => c !== scored[0] && apart(c.sun.dir, scored[0].sun.dir) > 10)) return null
  return scored[0]
}
const rows = new Array(picked.length)
{
  let next = 0, done = 0
  const started = Date.now()
  await Promise.all(Array.from({ length: POOL }, async () => {
    while (next < picked.length) {
      const i = next++
      rows[i] = await measure(picked[i])
      if (++done % 500 === 0) console.log(`  ${done} / ${picked.length} photos, ${Math.round((Date.now() - started) / 60000)} min`)
    }
  }))
}
// Pass 2: a photo with no usable horizon (land all round) borrows a tilt: the median over the 50 photos either side in
// its stretch, its stretch's, the whole run's, or none; the one that puts the sun nearest its true height wins (no tilt
// when the sun cannot be placed either). Heading comes from the sun where it can be placed.
const SUN_TOLERANCE = 5   // degrees; real tilts reach about 6°, and the best borrowed tilt leaves well under this
const medianTilt = (g) => { g = g.filter((r) => r.fit); return g.length >= 5 ? { a: median(g.map((r) => r.fit.a)), b: median(g.map((r) => r.fit.b)) } : null }
const overall = medianTilt(rows)
const byStretch = new Map()
for (const r of rows) { const k = stretchOf.get(r.id); if (!byStretch.has(k)) byStretch.set(k, []); byStretch.get(k).push(r) }
const out = new Map()
for (const own of byStretch.values()) {
  const whole = medianTilt(own)
  own.forEach((r, i) => {
    const { id, sun, truth, fit } = r
    if (r.failed) { out.set(id, { q: 4 }); if (verbose) console.log(`scene ${id}: tiles did not load (${r.failed})`); return }
    const cands = [medianTilt(own.slice(Math.max(0, i - 50), i + 51)), whole, overall, { a: 0, b: 0 }].filter(Boolean)
    // No fit of its own: the sun is picked among the blobs under the borrowed tilts (a bright cloud or glare sits at
    // the wrong height whatever the tilt, and is common on overcast and winter days)
    const pick = fit ? (sun ? { sun, tilt: fit } : null) : pickSun(r.blobs || [], cands, truth, SUN_TOLERANCE)
    const t = fit || pick?.tilt || cands[0], trusted = !!pick
    if (!pick && (r.blobs || []).length && verbose) console.log(`scene ${id}: ${r.blobs.length} bright patch${r.blobs.length > 1 ? 'es' : ''} at ${r.blobs.map((bl) => elOf(bl.dir).toFixed(1) + '°').join(', ')}, none placed as the sun (true height ${truth.el.toFixed(1)}°)`)
    const lv = trusted && mul(levelMatrix(t.a, t.b), pick.sun.dir), heading = lv ? (truth.az - yawOf(lv) + 360) % 360 : null
    if (verbose) console.log(`scene ${id}: tilt a ${t.a.toFixed(2)} b ${t.b.toFixed(2)} ${fit ? `(${fit.inliers}/${fit.of} horizon points)` : '(borrowed, no usable horizon)'}; ` + (lv ? `sun height ${elOf(pick.sun.dir).toFixed(1)} raw → ${elOf(lv).toFixed(1)} leveled, true ${truth.el.toFixed(1)}; heading ${heading.toFixed(1)}` : 'sun not placed, heading left to the track'))
    out.set(id, { h: heading != null ? Math.round(heading * 10) / 10 : null, a: Math.round(t.a * 100) / 100, b: Math.round(t.b * 100) / 100, q: heading == null ? 3 : fit ? 0 : 1, sunErr: lv ? Math.abs(elOf(lv) - truth.el) : null })
  })
}
// Pass 3: a photo whose sun could not be placed takes the heading between its two neighbors in the stretch when both
// were measured and agree within 60° (a small boat turns freely, so a wider gap says nothing); otherwise the viewer
// uses the track.
for (const r of rows) {
  const o = out.get(r.id), k = stretchOf.get(r.id)
  const p = stretchOf.get(r.id - 1) === k ? out.get(r.id - 1) : null, n = stretchOf.get(r.id + 1) === k ? out.get(r.id + 1) : null
  if (o.q !== 3 || !p || !n || p.q > 1 || n.q > 1) continue
  const d = ((n.h - p.h + 540) % 360) - 180
  if (Math.abs(d) > 60) continue
  o.h = Math.round(((p.h + d / 2 + 360) % 360) * 10) / 10; o.q = 2
  if (verbose) console.log(`scene ${r.id}: heading ${o.h} taken from its neighbors`)
}

// ─── The quality report ───
const Q = ['sun', 'sunBorrowedTilt', 'neighbors', 'track', 'failed']
function tally(group) {
  const t = { photos: group.length, sun: 0, sunBorrowedTilt: 0, neighbors: 0, track: 0, failed: 0 }
  const errs = []
  let pairs = 0, jumps = 0
  group.forEach((r, i) => {
    const o = out.get(r.id); t[Q[o.q]]++
    if (o.sunErr != null) errs.push(o.sunErr)
    const p = i && group[i - 1].id === r.id - 1 ? out.get(group[i - 1].id) : null
    if (p && p.q <= 1 && o.q <= 1) { pairs++; if (Math.abs(((o.h - p.h + 540) % 360) - 180) > 40) jumps++ }
  })
  errs.sort((a, b) => a - b)
  const r2 = (x) => Math.round(x * 100) / 100
  t.good = r2((t.sun + t.sunBorrowedTilt + t.neighbors) / (t.photos || 1))   // share with a heading not taken from the track
  t.sunHeightError = errs.length ? { median: r2(errs[errs.length >> 1]), p90: r2(errs[Math.floor(errs.length * 0.9)]), max: r2(errs[errs.length - 1]) } : null
  t.turnsOver40 = pairs ? r2(jumps / pairs) : null   // neighbors whose headings differ by more than 40°: real on a skiff, suspect on a big boat
  return t
}
const days = [...new Set(rows.map((r) => dayOf(r.s.timestamp)))].sort()
const report = {
  tour: TOUR, generated: new Date().toISOString(), sample: !all, total: tally(rows),
  days: days.map((d) => ({ day: d, ...tally(rows.filter((r) => dayOf(r.s.timestamp) === d)) })),
  stretches: [...byStretch.entries()].sort((x, y) => x[0] - y[0]).map(([k, own]) => ({ stretch: k, from: stretches[k].from, to: stretches[k].to, of: stretches[k].n, day: stretches[k].day, ...tally(own) })),
}
const line = (name, t) => `${name.padEnd(26)} ${String(t.photos).padStart(6)}  sun ${String(t.sun + t.sunBorrowedTilt).padStart(6)}  neighbors ${String(t.neighbors).padStart(5)}  track ${String(t.track).padStart(5)}  failed ${String(t.failed).padStart(4)}  good ${String(Math.round(t.good * 100)).padStart(3)}%  sun-height error ${t.sunHeightError ? `${t.sunHeightError.median}° median, ${t.sunHeightError.max}° worst` : 'n/a'}`
console.log('\nHeading source per photo (good = not left to the track):')
console.log(line('all', report.total))
for (const d of report.days) console.log(line(d.day, d))
for (const st of report.stretches) console.log(line(`stretch ${st.stretch} ${st.from}-${st.to}`, st))

if (outDir) {
  // Only stretches with a prepared photo are listed; a photo's `st` indexes that list
  const kept = [...byStretch.keys()].sort((x, y) => x - y), at = new Map(kept.map((k, i) => [k, i]))
  const col = (f) => rows.map(f)
  const index = {
    v: 1, tour: TOUR, generated: report.generated, sample: !all,
    stretches: kept.map((k) => { const own = byStretch.get(k); return { from: own[0].id, to: own[own.length - 1].id, n: own.length, day: stretches[k].day, good: report.stretches.find((x) => x.stretch === k).good } }),
    id: col((r) => r.id), lng: col((r) => Math.round(r.s.longitude * 1e6) / 1e6), lat: col((r) => Math.round(r.s.latitude * 1e6) / 1e6), t: col((r) => Math.round(r.s.timestamp / 1000)),
    st: col((r) => at.get(stretchOf.get(r.id))), h: col((r) => out.get(r.id).h ?? null), a: col((r) => out.get(r.id).a ?? null), b: col((r) => out.get(r.id).b ?? null), q: col((r) => out.get(r.id).q),
  }
  fs.mkdirSync(outDir, { recursive: true })
  fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify(index))
  fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 1))
  // What was measured in each picture, before any choosing: the white-sky cells and the horizon fit. With it, the sun
  // choice and the tilt borrowing can be reworked later without fetching the images again.
  //   photos: [id, fit ? [a, b, c, inliers, of] : 0, [cell, white pixels, az×100, el×100, …]]  (null, null = failed); cellPixels: a cell's pixel count
  const r3 = (x) => Math.round(x * 1000) / 1000
  const raw = { v: 1, tour: TOUR, generated: report.generated, sample: !all, grid: { azCells: NA, elCells: NE, elFrom: EL0, step: 2 }, cellPixels: Object.fromEntries([...cellTotals.entries()].map(([sig, tot]) => [sig, [...tot]])),
    photos: rows.map((r) => (r.failed ? [r.id, null, null] : [r.id, r.raw.fit ? [r3(r.raw.fit.a), r3(r.raw.fit.b), r3(r.raw.fit.c), r.raw.fit.inliers, r.raw.fit.of] : 0, r.raw.bins.flatMap((c) => [c.k, c.n, Math.round(c.az * 100), Math.round(c.el * 100)])])) }
  fs.writeFileSync(path.join(outDir, 'raw.json'), JSON.stringify(raw))
  console.log(`\nwrote ${rows.length} photos in ${kept.length} stretches → ${path.join(outDir, 'index.json')} (${Math.round(fs.statSync(path.join(outDir, 'index.json')).size / 1024)} KB) and report.json`)
}
