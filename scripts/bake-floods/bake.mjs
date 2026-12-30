/**
 * /inmotion Flooding — the week of US river flooding the time bar replays.
 *
 *   node scripts/bake-floods/bake.mjs            (writes public/dev-data/systems/floods.json)
 *   node scripts/bake-floods/bake.mjs --limit 2  (two gauges only, to prove a change)
 *   node scripts/bake-floods/bake.mjs --full     (re-read every gauge's week instead of adding the newest hours)
 *
 * Writes a LOCAL file only (FLOODS_DIR, or public/dev-data/systems). publish.mjs uploads it, from .github/workflows/floods-bake.yml.
 *
 * Which gauges: every NOAA gauge in minor, moderate or major flood now, every gauge named by a flood warning during the
 * window, the ones already in the last file, and the gauges with prepared flood shapes (shapes.json). A gauge's week comes
 * from NWPS /stageflow/observed once; after that each run adds the newest reading from ONE national query, so an hourly
 * run costs a handful of requests, not hundreds. Once a day every gauge's week is read again, which mends any missed hours.
 *
 * Forecasts: NOAA lists each gauge's forecast peak nationally, so they cost one or two more requests. A gauge forecast to flood
 * is kept even if it has not flooded yet.
 *
 * Sources: NOAA riv_gauges (status, flood levels, forecast peaks), NWPS (readings), Iowa Environmental Mesonet (the archive of official
 * National Weather Service warning areas, with the time each one began and ended).
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const OUT = path.join(process.env.FLOODS_DIR || path.join(ROOT, 'public/dev-data/systems'), 'floods.json')
const SHAPES = path.join(ROOT, 'scripts/bake-floods/shapes.json')
const HOUR = 3.6e6, DAYS = 7, HOURS = DAYS * 24
const args = process.argv.slice(2)
const limit = args.includes('--limit') ? Number(args[args.indexOf('--limit') + 1]) : Infinity
const full = args.includes('--full')

const GAUGES = 'https://mapservices.weather.noaa.gov/eventdriven/rest/services/water/riv_gauges/MapServer/0/query'
const FORECAST = GAUGES.replace('/0/query', '/15/query') // each gauge's highest level over its whole forecast
const NWPS = 'https://api.water.noaa.gov/nwps/v1/gauges'
const IEM = 'https://mesonet.agron.iastate.edu'

const QUICK = [800, 1600]                     // waits between tries, ms
const PATIENT = [2000, 8000, 20000, 45000]    // for the one service every run depends on
async function getJson(url, waits = QUICK) {
  let err
  for (let i = 0; i <= waits.length; i++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': 'flood-layer-bake' }, signal: AbortSignal.timeout(45000) })
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      const j = await r.json()
      if (j?.error) throw new Error(j.error.message || 'service error')
      return j
    } catch (e) { err = e; if (i < waits.length) await new Promise((ok) => setTimeout(ok, waits[i])) }
  }
  // "fetch failed" alone says nothing: the reason (refused, timed out, no such host) is in `cause`.
  throw new Error(`${url.slice(0, 110)}: ${err.message}${err.cause ? ` (${err.cause.code || err.cause.message})` : ''}`)
}
async function pool(items, n, fn) {
  const out = new Array(items.length); let k = 0
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (k < items.length) { const i = k++; out[i] = await fn(items[i], i) } }))
  return out
}
const num = (v) => { if (v == null || v === '') return null; const n = Number(v); return Number.isFinite(n) && n > -900 ? n : null }
const nice = (s) => String(s || '').trim().replace(/\s+/g, ' ')

const FIELDS = 'gaugelid,status,location,waterbody,state,obstime,action,flood,moderate,major,observed,units'
async function gaugeQuery(where, url = GAUGES, outFields = FIELDS) {
  const q = new URLSearchParams({ where, outFields, outSR: '4326', f: 'geojson' })
  const j = await getJson(`${url}?${q}`)
  return (j.features || []).filter((f) => f.geometry)
}

/** Readings that cannot be on the same scale as the gauge's own flood levels (two ND lakes read 49.7 ft against 0.3 ft). */
export function plausible(max, th) {
  const top = th[2] ?? th[1] ?? th[0]
  return !(top > 0 && max > 3 * top)
}

/**
 * This run's warning areas, or the last published ones when Iowa State can't be reached (2026-12-29/30: nine failed runs in two
 * days, each over this one request, each holding back fresh river levels). An old warning still ends at its own time; only new
 * ones are missing, so this is good for WARN_KEEP_H hours. After that the run fails, and data-watchdog.yml says so.
 */
export const WARN_KEEP_H = 6
export async function warningsOr(prev, now, load) {
  try { return { warnings: await load(), at: now } } catch (e) {
    const at = prev?.warnings ? prev.warnings_ms ?? prev.fetched_ms : null
    if (at == null || now - at > WARN_KEEP_H * HOUR) throw e
    console.log(`::warning::Flood warnings could not be read; using those from ${new Date(at).toISOString()}. ${e.message}`)
    return { warnings: prev.warnings, at }
  }
}

async function main() {
  const now = Date.now()
  const end = Math.floor(now / HOUR) * HOUR
  const t0 = end - (HOURS - 1) * HOUR
  const shapeIds = JSON.parse(fs.readFileSync(SHAPES, 'utf8')).gauges
  let prev = null
  try { prev = JSON.parse(fs.readFileSync(OUT, 'utf8')) } catch { /* first run */ }
  // Older than three hours leaves holes the national query cannot fill: read the week again.
  const add = !full && prev && now - prev.fetched_ms < 3 * HOUR && now - (prev.full_ms || 0) < 24 * HOUR && limit === Infinity

  // Warnings over the window, each with the exact time its area was in force.
  const span = `begints=${new Date(t0 - 21 * 864e5).toISOString().slice(0, 16)}Z&endts=${new Date(now).toISOString().slice(0, 16)}Z&only_new=false`
  const { warnings: merged, at: warnings_ms } = await warningsOr(prev, now, async () => {
    const [a, b] = await Promise.all([getJson(`${IEM}/api/1/vtec/sbw_interval.geojson?${span}&ph=FL&ph=FA`, PATIENT), getJson(`${IEM}/api/1/vtec/sbw_interval.geojson?${span}&ph=FF`, PATIENT)])
    const round = (c) => (typeof c[0] === 'number' ? [+c[0].toFixed(3), +c[1].toFixed(3)] : c.map(round))
    const warnings = []
    for (const f of [...a.features, ...b.features]) {
      const p = f.properties
      if (p.significance !== 'W' || !f.geometry) continue
      const from = Date.parse(p.utc_polygon_begin), to = Date.parse(p.utc_polygon_end)
      if (!(to > t0) || !(from < now) || !(to > from)) continue
      warnings.push({ k: `${p.wfo}.${p.phenomena}.${p.eventid}`, b: from, e: to, w: p.event_label, wfo: p.wfo, g: round(f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates) })
    }
    // An update that re-issues the same area is one area, not two stacked ones.
    warnings.sort((x, y) => (x.k < y.k ? -1 : x.k > y.k ? 1 : x.b - y.b))
    const merged = []
    for (const w of warnings) {
      const last = merged[merged.length - 1]
      if (last && last.k === w.k && w.b - last.e <= 6e4 && JSON.stringify(last.g) === JSON.stringify(w.g)) last.e = Math.max(last.e, w.e)
      else merged.push(w)
    }
    return merged
  })

  // Which gauges.
  const flooding = await gaugeQuery("status IN ('minor','moderate','major')")
  const utc = (s) => Date.parse(`${String(s).replace(' ', 'T')}Z`)
  const coming = new Map()
  for (const { properties: p } of await gaugeQuery("status IN ('minor','moderate','major')", FORECAST, 'gaugelid,forecast,fcsttime,fcstissunc,units')) {
    const v = num(p.forecast), t = utc(p.fcsttime), at = utc(p.fcstissunc)
    if (v != null && t > now && at <= now) coming.set(p.gaugelid.toUpperCase(), { t, v, at, u: p.units || 'ft' })
  }
  const ids = new Set([...shapeIds, ...coming.keys(), ...flooding.map((f) => f.properties.gaugelid.toUpperCase())])
  for (const g of prev?.gauges || []) ids.add(g.id)
  if (!add) {
    const stamps = Array.from({ length: DAYS * 2 + 1 }, (_, i) => Math.min(now, t0 + i * 12 * HOUR))
    const snaps = await pool(stamps, 4, (t) => getJson(`${IEM}/geojson/sbw.geojson?ts=${new Date(t).toISOString().slice(0, 16)}Z`).catch((e) => {
      if (!prev) throw e   // a first run needs them; later runs already have the last file's gauges
      console.log(`::warning::${e.message}`); return { features: [] }
    }))
    for (const s of snaps) for (const f of s.features) { const i = f.properties.hvtec_nwsli; if (i && i !== '00000') ids.add(i.toUpperCase()) }
  }
  let list = [...ids].sort()
  if (limit < Infinity) list = list.slice(0, limit)

  // Names, places, flood levels and the newest reading.
  const info = new Map()
  for (let i = 0; i < list.length; i += 80) {
    for (const f of await gaugeQuery(`gaugelid IN (${list.slice(i, i + 80).map((x) => `'${x.replace(/[^A-Z0-9]/g, '')}'`).join(',')})`)) info.set(f.properties.gaugelid.toUpperCase(), f)
  }
  // NOAA's service sometimes answers with nothing at all: keep the last good file rather than save an empty one.
  if (info.size < list.length * 0.9) throw new Error(`NOAA returned only ${info.size} of ${list.length} gauges; kept the previous file`)
  const before = new Map((add ? prev.gauges : []).map((g) => [g.id, g]))
  let read = 0, failed = 0
  const skipped = { noLevel: [], noData: [], suspect: [] }
  const gauges = (await pool(list, 8, async (id) => {
    const f = info.get(id)
    if (!f) { skipped.noData.push(id); return null }
    const p = f.properties, th = [num(p.flood), num(p.moderate), num(p.major)]
    // A few gauges (Skowhegan, ME) are rated by flow, not height, while this query's flood levels are always heights in feet:
    // take the flow levels from the gauge's own page, or leave the gauge out. Never compare the two.
    let ac = num(p.action) // NOAA's "action" level: the river is getting close
    const unit = p.units || 'ft'
    if (unit !== 'ft') {
      const c = unit === 'kcfs' ? (await getJson(`${NWPS}/${id}`).catch(() => null))?.flood?.categories : null
      ;['minor', 'moderate', 'major'].forEach((k, i) => { const q = num(c?.[k]?.flow); th[i] = q > 0 ? q / 1000 : null })
      const q = num(c?.action?.flow); ac = q > 0 ? q / 1000 : null
    }
    th[0] ??= th[1] ?? th[2] // NOAA skips "minor" at some gauges (Carmel River, CA): flooding starts at the lowest level it set
    if (th[0] == null) { skipped.noLevel.push(id); return null }
    if (!(ac < th[0])) ac = null // none set, or not below flood level
    const v = new Array(HOURS).fill(null)
    let last = null // [time, level] of the newest reading, exact
    const old = before.get(id)
    if (old) {
      const shift = Math.round((t0 - prev.t0) / HOUR)
      for (let h = 0; h < HOURS; h++) v[h] = old.v[h + shift] ?? null
      last = old.last
      const at = Date.parse(`${String(p.obstime).replace(' ', 'T')}Z`), ob = num(p.observed)
      if (Number.isFinite(at) && ob != null && (!last || at > last[0])) { last = [at, ob]; const h = Math.round((at - t0) / HOUR); if (h >= 0 && h < HOURS) v[h] = ob }
    } else {
      read++
      try {
        const s = await getJson(`${NWPS}/${id}/stageflow/observed`)
        for (const r of s.data || []) {
          const t = Date.parse(r.validTime), x = num(r.primary)
          if (x == null || !(t >= t0 - HOUR / 2) || t > now) continue
          const h = Math.round((t - t0) / HOUR)
          if (h >= 0 && h < HOURS) v[h] = x
          if (!last || t > last[0]) last = [t, x]
        }
      } catch (e) { failed++; console.warn(`  ${id}: ${e.message}`); return null }
    }
    const have = v.filter((x) => x != null)
    if (!have.length) { skipped.noData.push(id); return null }
    if (!plausible(Math.max(...have), th)) { skipped.suspect.push(id); return null }
    const c = coming.get(id), fc = c && c.u === (p.units || 'ft') && c.v >= th[0] && plausible(c.v, th) ? [c.t, c.v, c.at] : undefined
    // Keep a gauge only if it flooded this week, is forecast to, or its water is drawn.
    if (!fc && Math.max(...have, last?.[1] ?? -Infinity) < th[0] && !shapeIds.includes(id)) return null
    return { id, name: nice(p.location), river: nice(p.waterbody), st: p.state, u: p.units || 'ft', lng: +f.geometry.coordinates[0].toFixed(4), lat: +f.geometry.coordinates[1].toFixed(4), ac, th, v, last, fc }
  })).filter(Boolean)

  // A week with holes is worse than an old one: say so and leave the last file alone.
  if (failed > list.length * 0.1) throw new Error(`${failed} of ${list.length} gauges could not be read; the last file was left as it is`)
  const out = { version: 1, kind: 'floods', fetched_ms: now, warnings_ms, full_ms: add ? prev.full_ms : now, t0, step_ms: HOUR, hours: HOURS, gauges, warnings: merged }
  if (limit < Infinity) { console.log(JSON.stringify(gauges, null, 0).slice(0, 700)); console.log(`(--limit) nothing written · ${merged.length} warning areas`); return }
  fs.mkdirSync(path.dirname(OUT), { recursive: true })
  fs.writeFileSync(`${OUT}.tmp`, JSON.stringify(out)); fs.renameSync(`${OUT}.tmp`, OUT)
  console.log(`${gauges.filter((g) => g.fc).length} forecast to be in flood · ${gauges.length} gauges (${read} weeks read, ${failed} failed) · ${merged.length} warning areas · ${(fs.statSync(OUT).size / 1024).toFixed(0)} KB · skipped ${Object.entries(skipped).map(([k, x]) => `${k} ${x.length}${x.length && x.length < 8 ? ` (${x})` : ''}`).join(', ')}`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e.message); process.exit(1) })
