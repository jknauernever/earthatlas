/**
 * /inmotion Flooding: the data half (no map code). One file holds the week — every US river gauge that flooded, hour by hour,
 * and every official flood warning area with the time it began and ended — baked by scripts/bake-floods/bake.mjs. A second
 * holds NOAA's foot-by-foot flood shapes for a few gauges (scripts/bake-floods/shapes.py).
 *
 * Everything that says how high a river is goes through levelAt(), so the dots, the counts, the popup and the drawn water
 * can never disagree about a moment.
 */
import { loadSystemsJson, systemsAssetBase } from './windField.js'

const HOUR = 3.6e6
const HOLD_H = 6 // a gauge that has been quiet this long has no current reading: it is not drawn, not guessed

export const FLOOD_LEVELS = [
  { l: 3, label: 'Major flood', color: '#b14cf0', size: 14 },
  { l: 2, label: 'Moderate flood', color: '#f0343c', size: 11 },
  { l: 1, label: 'Minor flood', color: '#ff9d1f', size: 8 },
]
export const NEAR_COLOR = '#ffd60a' // NOAA's "action" level reached: getting close to flooding
export const OK_COLOR = '#2bff7e' // has an official flood level and is below it
export const LOW_COLOR = '#b5793a' // NOAA's own colors for the rest too (Josh 2026-12-28): brown low water, gray no data
export const QUIET_COLOR = '#aab4be' // no reading, or nothing to compare it with
export const WARN_COLOR = '#ff3b3b' // an alarm, so red (Josh 2026-12-28)
// Gauges with no official flood level, set against their own past month: normal is green, then equal steps of 50% above normal in
// the flood colors (Josh 2026-12-28). Green stops at 10%, so a river that is plainly above normal never looks normal. The words always say "above normal", since this is not a flood rating.
export const ABOVE = [
  { from: 0, color: OK_COLOR, label: 'About normal, or lower' }, { from: 10, color: NEAR_COLOR, label: '10 to 60% above normal' }, { from: 60, color: FLOOD_LEVELS.find((f) => f.l === 1).color, label: '60 to 110% above' },
  { from: 110, color: FLOOD_LEVELS.find((f) => f.l === 2).color, label: '110 to 160% above' }, { from: 160, color: FLOOD_LEVELS.find((f) => f.l === 3).color, label: '160% or more above' },
]
// About a quarter of these gauges report height above sea level, or from some other far-off zero, not depth: at Los Padres Dam a
// 5 ft rise on 1,040 ft came out as "0% above normal" (Josh 2026-12-30). A percent means nothing there, so those use feet, with
// steps that are the same percents of 4 ft, the middle reading of NOAA's other gauges with no flood level.
const DEPTH_MAX = 30, TYPICAL_FT = 4
/** Percent above (or below) the gauge's normal; null where its zero point is not near the riverbed. */
export const pctAbove = (g, v) => (v == null || !(g.normal > 0) || (g.u === 'ft' && g.normal >= DEPTH_MAX) ? null : ((v - g.normal) / g.normal) * 100)
export function gaugeColor(g, v) {
  if (v == null) return QUIET_COLOR
  if (g.low != null && v <= g.low) return LOW_COLOR
  if (g.th[0] != null) { const l = levelOf(g, v); return l ? FLOOD_LEVELS.find((f) => f.l === l).color : isNear(g, v) ? NEAR_COLOR : OK_COLOR }
  const pct = pctAbove(g, v) ?? (g.normal != null && g.u === 'ft' && !isTidal(g) ? ((v - g.normal) / TYPICAL_FT) * 100 : null)
  return pct == null ? QUIET_COLOR : (ABOVE.findLast((a) => pct >= a.from) || ABOVE[0]).color
}
const NOAA_SHAPES_URL = 'https://maps.water.noaa.gov/server/rest/services/fim_libs/static_stage_based_catfim/MapServer'

/** NOAA skips the "minor" level at about 60 gauges: on the Carmel River flooding starts at "moderate", 16 ft (Josh 2026-12-30). The
 *  lowest level it did set is then where flooding starts. levelOf() still names the flood by the highest level passed. */
export const startsAt = (th) => [th[0] ?? th[1] ?? th[2], th[1], th[2]]
/** Which official level that is, for the words beside a number of feet. */
export const startName = (g) => (g.th[0] != null && g.th[0] === g.th[1] ? 'moderate flood level' : g.th[0] != null && g.th[0] === g.th[2] ? 'major flood level' : 'official flood level')

const levelOf = (g, v) => (v == null || g.th[0] == null ? 0 : g.th[2] != null && v >= g.th[2] ? 3 : g.th[1] != null && v >= g.th[1] ? 2 : v >= g.th[0] ? 1 : 0)

/** At or above NOAA's "action" level, but not flooding. */
export const isNear = (g, v) => v != null && g.ac != null && v >= g.ac && !(g.th[0] != null && v >= g.th[0])

async function loadFile(name, kind) {
  try { return await loadSystemsJson(name, kind) } catch (err) {
    // localhost only: the shared loader refuses files over a day old. Flooding shows its own end time on the bar ("Latest"),
    // so an older local file is still an honest one.
    if (!import.meta.env.DEV) throw err
    const r = await fetch(`/dev-data/systems/${name}.json`)
    const j = r.ok ? await r.json().catch(() => null) : null
    if (j?.kind !== kind) throw err
    return j
  }
}

export async function loadFloods() {
  const [week, shapes] = await Promise.all([
    loadFile('floods', 'floods'),
    loadFile('flood-shapes', 'flood-shapes').catch(() => ({ zones: [] })), // the week stands on its own
  ])
  const H = week.hours
  const gauges = week.gauges.map((g) => {
    // Bridge short holes with a straight line; leave long ones empty.
    const v = g.v.slice()
    let a = -1
    for (let h = 0; h < H; h++) {
      if (v[h] == null) continue
      if (a >= 0 && h - a > 1 && h - a <= HOLD_H) for (let k = a + 1; k < h; k++) v[k] = v[a] + ((v[h] - v[a]) * (k - a)) / (h - a)
      a = h
    }
    const lastH = a
    const raw = v.map((x) => levelOf(g, x))
    if (lastH >= 0) for (let k = lastH + 1; k < H && k - lastH <= HOLD_H; k++) raw[k] = raw[lastH]
    // Dot size and color glide between levels over a couple of hours instead of popping.
    const smooth = (arr) => arr.map((_, h) => {
      let s = 0, w = 0
      for (let k = -4; k <= 4; k++) { if (h + k < 0 || h + k >= H) continue; const q = Math.exp((-k * k) / 6); s += arr[h + k] * q; w += q }
      return s / w
    })
    const sev = smooth(raw)
    const near = smooth(v.map((x, h) => +isNear(g, x ?? (lastH >= 0 && h > lastH && h - lastH <= HOLD_H ? v[lastH] : null))))
    return { ...g, kind: 'gauge', v, lastH, raw, sev, near, peakSev: Math.max(...raw) }
  })
  const byId = new Map(gauges.map((g) => [g.id, g]))
  // The pictures and dotted lines themselves are fetched only for rivers on screen (floodsOverlay.js). One look tells which
  // store holds them; no pictures means the rivers simply have no drawn water.
  const listed = (shapes.zones || []).filter((z) => byId.has(z.id))
  const base = listed.length ? await systemsAssetBase(listed[0].img).then((u) => u.slice(0, -listed[0].img.length)).catch(() => null) : null
  const zones = base == null ? [] : listed.map((z) => ({ ...z, gauge: byId.get(z.id), url: base + z.img, riskUrl: base + z.img.replace('.png', '.json') }))
  for (const z of zones) z.gauge.zone = z
  const end = Math.min(week.fetched_ms, week.t0 + H * HOUR)
  return {
    events: gauges, gauges, zones, quiet: new Map(), t0: week.t0, end, hours: H,
    warnings: week.warnings.map((w, i) => ({ ...w, i, kind: 'warning' })),
    meta: { fetched_ms: week.fetched_ms, warnings_ms: week.warnings_ms ?? week.fetched_ms, count: gauges.filter((g) => levelOf(g, levelAt(g, end, week.t0, H)) > 0).length },
  }
}

/** River level at a moment (feet), or null when the gauge has no reading near it. */
export function levelAt(g, t, t0, hours) {
  const x = (t - t0) / HOUR
  if (x < -0.5 || x > hours + 0.5) return null
  if (x >= g.lastH) return x - g.lastH <= HOLD_H ? (g.last && t >= g.last[0] ? g.last[1] : g.v[g.lastH]) : null
  const i = Math.max(0, Math.floor(x)), a = g.v[i], b = g.v[i + 1]
  if (a == null || b == null) return x - i < 0.5 ? a : b ?? null
  return a + (b - a) * Math.max(0, x - i)
}
export const floodLevel = levelOf

// Tide gauges go up and down twice a day whatever the weather: half a tide apart they differ, a whole tide apart they match.
function isTidal(g) {
  if (g._tideRead === g.lastH && g._tidal != null) return g._tidal
  let a = 0, b = 0, n = 0
  for (let h = 12; h <= g.lastH; h++) { const x = g.v[h], y = g.v[h - 6], z = g.v[h - 12]; if (x != null && y != null && z != null) { a += Math.abs(x - y); b += Math.abs(x - z); n++ } }
  g._tideRead = g.lastH
  return (g._tidal = n > 24 && a / n > 0.3 && a > 1.5 * b)
}
/** How far the river has moved in the past 12 hours; null when that is not known, or is only the tide. */
export function moved(g, t, t0, hours) {
  const v = levelAt(g, t, t0, hours), w = v == null ? null : levelAt(g, t - 12 * HOUR, t0, hours)
  return w == null || isTidal(g) ? null : v - w
}
/** Up over the past 12 hours, slow climbs included, and not already on the way back down. */
export function isRising(g, t, t0, hours) {
  const d = moved(g, t, t0, hours)
  if (d == null) return false
  const v = levelAt(g, t, t0, hours), w = levelAt(g, t - 3 * HOUR, t0, hours), least = g.u === 'kcfs' ? Math.max(0.1, 0.05 * Math.abs(v)) : 0.2
  return d >= least && (w == null || v >= w - 0.02)
}

/** The flooding NOAA forecasts next: its highest forecast level, while that is still ahead and above the river now. */
export function forecastOf(g, t, t0, hours) {
  if (!g.fc) return null
  const [at, v, issued] = g.fc, now = levelAt(g, t, t0, hours)
  if (t < issued || t >= at || (now != null && v < now + 0.1)) return null
  return { t: at, v, l: levelOf(g, v), issued }
}

/** Smoothed 0–3 level for drawing. */
export function sevAt(g, t, t0, hours, arr = g.sev) {
  const x = Math.max(0, Math.min(hours - 1, (t - t0) / HOUR)), i = Math.min(hours - 2, Math.floor(x))
  return arr[i] + (arr[i + 1] - arr[i]) * (x - i)
}

// ─── Every other NOAA gauge, for zoomed-in views ─────────────────────────────
// The week's file holds only rivers that flooded. The rest (thousands, most with no official flood level) are asked for one map
// square at a time, straight from NOAA; a gauge's own week is read only when someone clicks it.
const NOAA_GAUGES = 'https://mapservices.weather.noaa.gov/eventdriven/rest/services/water/riv_gauges/MapServer/0/query'
const num = (x) => { const n = x == null || x === '' ? NaN : Number(x); return Number.isFinite(n) && n > -900 ? n : null }
export function loadQuietCell(field, x, y) { // a one-degree square, named by its southwest corner
  const key = `${x},${y}`, cells = (field.cells ??= new Map()) // kept with the data: a refresh starts a new set
  if (cells.has(key)) return cells.get(key)
  const q = new URLSearchParams({ where: "status NOT IN ('out_of_service')", geometry: `${x},${y},${x + 1},${y + 1}`, geometryType: 'esriGeometryEnvelope', inSR: '4326', outSR: '4326', outFields: 'gaugelid,status,location,waterbody,state,obstime,action,flood,moderate,major,observed,units,lowthresh', f: 'geojson' })
  const p = fetch(`${NOAA_GAUGES}?${q}`).then((r) => r.json()).then((j) => {
    if (!j.features) throw new Error('no gauges in the answer')
    const known = new Set(field.gauges.map((g) => g.id))
    for (const f of j.features) {
      const d = f.properties, id = String(d.gaugelid).toUpperCase()
      if (!f.geometry || known.has(id) || field.quiet.has(id)) continue
      const u = d.units || 'ft', flow = u !== 'ft' // NOAA lists flood levels in feet only: never set them against a flow reading
      const at = Date.parse(`${String(d.obstime).replace(' ', 'T')}Z`), ob = num(d.observed)
      const last = Number.isFinite(at) && ob != null ? [at, ob] : null
      const v = new Array(field.hours).fill(null), h = last ? Math.min(field.hours - 1, Math.round((at - field.t0) / HOUR)) : -1
      if (h >= 0) v[h] = ob
      field.quiet.set(id, { kind: 'gauge', quiet: true, id, name: d.location?.trim() || d.waterbody, river: d.waterbody, st: d.state, u, lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1],
        th: flow ? [null, null, null] : startsAt([num(d.flood), num(d.moderate), num(d.major)]), ac: flow ? null : num(d.action), low: !flow && d.status === 'low_threshold' ? num(d.lowthresh) : null, v, last, lastH: h, status: d.status })
    }
  }).catch((err) => { cells.delete(key); throw err })
  cells.set(key, p)
  return p
}

/** A quiet gauge's week and its normal level (api/flood-gauges), read once: for every gauge on screen, and on a click. */
export function readGauge(field, g) {
  g.history ??= fetch(`/api/flood-gauges?id=${g.id}`).then((r) => { if (!r.ok) throw new Error(`gauge ${r.status}`); return r.json() }).then((j) => {
    const off = Math.round((j.t0 - field.t0) / HOUR)
    j.hours.forEach((x, i) => { const h = i + off; if (x != null && h >= 0 && h < field.hours) { g.v[h] = x; if (h > g.lastH) g.lastH = h } })
    if (j.last && (!g.last || j.last[0] > g.last[0])) g.last = j.last
    g.normal = j.normal
    g.read = true
    field.read = (field.read || 0) + 1
    field.onRead?.()
  }).catch(() => { g.history = null; g.failed = true })
  return g.history
}

/** What NOAA says happens at this height ("Several more causeways are closed"), or the first trouble it lists above it. */
function noteFor(g, v) {
  if (!g.notes?.length || v == null) return ''
  const now = g.notes.findLast(([at]) => v >= at), [at, text] = now || g.notes[0]
  return `${now ? `What NOAA says happens at ${at} ft` : `First trouble NOAA lists, at ${at} ft`}: ${text}`
}
/** Read once per gauge, on a click. NOAA's words go in as plain text, never as HTML. */
function loadNotes(field, g, t) {
  if (g.u !== 'ft') return
  g.notesRead ??= fetch(`/api/flood-gauges?id=${g.id}&notes=1`).then((r) => { if (!r.ok) throw new Error(`notes ${r.status}`); return r.json() }).then((j) => { g.notes = j.notes }).catch(() => { g.notesRead = null })
  g.notesRead?.then(() => showNote(g, levelAt(g, floodSnap.get().t ?? t, field.t0, field.hours)))
}
function showNote(g, v) {
  const el = document.querySelector(`[data-flood-note="${g.id}"]`), text = noteFor(g, v)
  if (!el || el.textContent === text) return
  const grew = !el.textContent && text
  el.textContent = text; el.style.display = text ? '' : 'none'
  if (grew) window.dispatchEvent(new CustomEvent('systems-popup-grew'))
}

/** NOAA's own forecast for the coming days, read on a click. Only what lies past the newest actual reading counts as forecast. */
function loadForecast(field, g, t) {
  g.fcstRead ??= fetch(`/api/flood-gauges?id=${g.id}&forecast=1`).then((r) => { if (!r.ok) throw new Error(`forecast ${r.status}`); return r.json() }).then((j) => { g.fcst = { issued: j.issued, points: j.u === (g.u || 'ft') ? j.points : [] } }).catch(() => { g.fcstRead = null })
  g.fcstRead?.then(() => {
    const svg = document.querySelector(`svg[data-flood-gauge="${g.id}"]`)
    if (!svg || !g.fcst) return
    document.querySelector(`[data-flood-key="${g.id}"]`)?.remove()
    svg.outerHTML = gaugeChart(g, t, field.t0, field.hours)
    followPopup(field, floodSnap.get().t ?? t)
    window.dispatchEvent(new CustomEvent('systems-popup-grew'))
  })
}
const lastRead = (g, t0) => (g.last ? g.last[0] : t0 + g.lastH * HOUR)
const ahead = (g, t0) => (g.fcst?.points || []).filter(([at]) => at > lastRead(g, t0))

/** The forecast in one sentence: where NOAA expects the river to top out, or how far it falls. */
function forecastWords(g, t0) {
  if (!g.fcst) return ''
  const pts = ahead(g, t0)
  if (!pts.length) return 'NOAA has no current forecast for this gauge.'
  const now = g.last?.[1] ?? g.v[g.lastH], top = pts.reduce((a, b) => (b[1] > a[1] ? b : a)), end = pts[pts.length - 1], th = g.th[0]
  const lv = levelOf(g, top[1]), clear = th != null && pts.findLast(([, v]) => v >= th)
  const after = clear && now >= th && pts.find(([at]) => at > clear[0])
  // Falls first, then climbs again (the next storm): say both, or "falling to 7 ft" hides the second rise.
  // The low is the first real dip (one the river climbs at least half a foot out of), and the rise is the highest after it.
  let low = pts[0]
  for (const p of pts) { if (p[1] < low[1]) low = p; else if (low[1] < now - 0.1 && p[1] > low[1] + 0.5) break }
  const again = pts.filter(([at]) => at > low[0]).reduce((a, b) => (!a || b[1] > a[1] ? b : a), null)
  const twice = top[1] <= now + 0.1 && low[1] < now - 0.1 && again && again[1] > low[1] + 0.5
  const main = twice ? `falling to ${ft(low[1], g.u)} by ${when(low[0])}, then rising again to ${ft(again[1], g.u)} around ${when(again[0])}` : top[1] > now + 0.1 ? `rising to ${ft(top[1], g.u)}${lv ? ` (${FLOOD_WORD[lv]})` : ''} around ${when(top[0])}` : end[1] < now - 0.1 ? `falling to ${ft(end[1], g.u)} by ${when(end[0])}` : `holding near ${ft(now, g.u)} through ${when(end[0])}`
  return `NOAA forecast: ${main}.${after ? ` It drops below flood level around ${when(after[0])}.` : ''}${g.fcst.issued ? ` Issued ${when(g.fcst.issued)}.` : ''}`
}

function loadHistory(field, g, t) {
  readGauge(field, g)
  g.history?.then(() => {
    const el = document.querySelector(`[data-flood-wait="${g.id}"]`)
    if (!el) return
    if (g.v.filter((x) => x != null).length > 2) { el.outerHTML = gaugeChart(g, t, field.t0, field.hours); followPopup(field, floodSnap.get().t ?? t) } else el.remove()
  })
}

// ─── What is on screen right now, for the legend and "Explain this view" ─────
let snap = { t: null, counts: [0, 0, 0, 0], near: 0, next: 0, warnings: 0, warnAt: null, outside: false }
const subs = new Set()
export const floodSnap = {
  get: () => snap,
  set(next) {
    const same = next.outside === snap.outside && next.warnings === snap.warnings && next.warnAt === snap.warnAt && next.near === snap.near && next.next === snap.next && next.counts.every((c, i) => c === snap.counts[i])
    if (same) { snap.t = next.t; return }
    snap = next
    for (const f of subs) f()
  },
  subscribe(f) { subs.add(f); return () => subs.delete(f) },
}

// The zoom each kind of mark first shows at. The map layers and the legend both read these, so the legend never explains a mark
// that isn't drawn (Josh, 2026-12-30: the full list was "impossible to know what you're looking at").
export const CALM_ZOOM = 7, WATER_ZOOM = 8, QUIET_ZOOM = 8.5, BAR_ZOOM = 9 // green dots; river water and land; every other gauge; level bars
let stage = 0
const stageSubs = new Set()
export const floodStage = {
  get: () => stage,
  set(zoom) {
    const next = [BAR_ZOOM, QUIET_ZOOM, WATER_ZOOM, CALM_ZOOM].find((z) => zoom >= z) || 0
    if (next !== stage) { stage = next; for (const f of stageSubs) f() }
  },
  subscribe(f) { stageSubs.add(f); return () => stageSubs.delete(f) },
}

// ─── Words ───────────────────────────────────────────────────────────────────
const when = (t) => new Date(t).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })
// Almost every gauge reads height in feet; a few are rated by flow, in thousands of cubic feet per second.
export const amount = (v, u) => (u === 'kcfs' ? `${(Math.round(v * 10) * 100).toLocaleString('en-US')} cubic feet per second` : `${v.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ${u || 'ft'}`)
const ft = amount
const place = (g) => [g.name, g.st].filter(Boolean).join(', ')

const FLOOD_WORD = ['below flood level', 'minor flood', 'moderate flood', 'major flood']

// A reading like 1,043.4 ft is a height from a fixed point, often sea level, and looks like an absurd depth (Josh 2026-12-30). Where
// there is no flood level to compare it with, the rise leads and the raw number follows.
const FAR_ZERO = 100
function gaugeWords(g, t, t0, hours) {
  const v = levelAt(g, t, t0, hours), l = levelOf(g, v)
  const none = g.th[0] == null
  const word = g.low != null && v != null && v <= g.low ? 'Low water' : isNear(g, v) ? (none ? 'High water' : 'Close to flooding') : ['Below flood level', 'Minor flood', 'Moderate flood', 'Major flood'][l]
  const d = v == null || none ? null : v - g.th[0], pct = pctAbove(g, v), fc = forecastOf(g, t, t0, hours), up = isRising(g, t, t0, hours)
  const far = v != null && g.u === 'ft' && (v >= FAR_ZERO || (none && g.normal >= DEPTH_MAX)), rise = far && none && g.normal != null ? v - g.normal : null
  return {
    v, l, near: isNear(g, v),
    // The small forecast triangle, in words, for the mouseover.
    next: fc ? `NOAA forecasts ${FLOOD_WORD[fc.l]}: ${ft(fc.v, g.u)} around ${when(fc.t)}` : null,
    head: v == null || (none && word !== 'High water') ? g.river : `${word}: ${g.river}`,
    big: v == null ? 'No recent reading' : rise != null ? (Math.abs(rise) < 0.05 ? 'At its normal level' : `${ft(Math.abs(rise), g.u)} ${rise > 0 ? 'above' : 'below'} normal`) : ft(v, g.u),
    alt: v == null ? 'at this time' : (rise != null ? `gauge reads ${ft(v, g.u)}` : none ? (g.normal == null ? 'NOAA has not set a flood level here' : Math.abs(v - g.normal) < 0.05 ? 'normal for the past month' : `${pct == null ? '' : `${Math.abs(Math.round(pct))}%, `}${ft(Math.abs(v - g.normal), g.u)} ${v > g.normal ? 'above' : 'below'} normal`) : d >= 0 ? `${ft(d, g.u)} above ${startName(g)}` : `${ft(-d, g.u)} below ${startName(g)}`) + (up ? ', rising' : ''),
    meta: `${far ? 'This gauge measures from a fixed point, often sea level, so its reading is not how deep the water is. ' : ''}${up ? `The river rose ${ft(moved(g, t, t0, hours), g.u)} in the past 12 hours, from ${ft(v - moved(g, t, t0, hours), g.u)} to ${ft(v, g.u)}. ` : ''}${fc && !g.fcst?.points.length ? `NOAA forecasts a peak of ${ft(fc.v, g.u)} (${FLOOD_WORD[fc.l]}) around ${when(fc.t)}. ` : ''}${place(g)} · ${g.last && t > g.last[0] + 0.75 * HOUR ? `last reading ${when(g.last[0])}` : when(t)}${none && g.normal != null ? ` · NOAA has not set a flood level here, so this page cannot say if it is flooding${g.ac != null ? `. NOAA starts to watch for flooding at ${ft(g.ac, g.u)}` : ''}. Normal is the middle reading of the past 30 days.` : !none && g.normal != null ? ` · Normal for the past month: ${ft(g.normal, g.u)}.` : ''}`,
  }
}

const W = 260, HT = 98, TOP = 14
function chartScale(g, t0, hours) {
  const coming = ahead(g, t0), have = [...g.v.filter((x) => x != null), ...coming.map(([, v]) => v)]
  // A flood level far above a quiet river would squash its line flat: leave it off the chart, the words give the gap.
  const top = Math.max(...have), fl = g.th[0] != null && (!g.quiet || g.th[0] - top < 2 * (top - Math.min(...have)) + 3) ? [g.th[0]] : []
  let lo = Math.min(...have, ...fl), hi = Math.max(...have, ...fl)
  const pad = Math.max(0.4, (hi - lo) * 0.12); lo -= pad; hi += pad
  const end = Math.max(t0 + hours * HOUR, coming.length ? coming[coming.length - 1][0] : 0)
  return { lo, hi, end, coming, X: (t) => ((t - t0) / (end - t0)) * W, Y: (v) => TOP + (1 - (v - lo) / (hi - lo)) * (HT - 16 - TOP) }
}
function gaugeChart(g, t, t0, hours) {
  const { lo, hi, end, coming, X, Y } = chartScale(g, t0, hours)
  let path = '', pen = false
  g.v.forEach((v, h) => { if (v == null) { pen = false; return } path += `${pen ? 'L' : 'M'}${X(t0 + h * HOUR).toFixed(1)} ${Y(v).toFixed(1)}`; pen = true })
  const marks = [[g.th[2], 'Major', '#8a2bd0'], [g.th[1], 'Moderate', '#c8242c'], [g.th[0] === g.th[1] || g.th[0] === g.th[2] ? null : g.th[0], 'Flood', '#b86200'], [g.ac, g.th[0] == null ? 'NOAA watches from' : 'Close to flooding at', '#8a6d00'], [g.th[0] == null ? g.normal : null, 'Normal', '#2f7a45']].filter(([v]) => v != null && v > lo && v < hi)
  let lastY = -99
  const lines = marks.map(([v, w, c]) => {
    const y = Y(v), label = y - lastY >= 10; if (label) lastY = y
    return `<line x1="0" x2="${W}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${c}" stroke-width="1"/>${label ? `<text x="2" y="${(y - 2).toFixed(1)}" font-size="9" font-weight="600" fill="${c}" stroke="#fff" stroke-width="2.5" paint-order="stroke">${w} ${g.u === 'kcfs' ? (v * 1000).toLocaleString('en-US') : `${v} ft`}</text>` : ''}`
  }).join('')
  let days = ''
  for (let k = 0; t0 + k * HOUR < end; k++) {
    const d = new Date(t0 + k * HOUR)
    if (d.getHours() === 12) days += `<text x="${X(t0 + k * HOUR).toFixed(1)}" y="${HT - 3}" font-size="9" fill="currentColor" fill-opacity="0.6" text-anchor="middle">${d.toLocaleDateString('en-US', { weekday: 'short' })}</text>`
  }
  const v = levelAt(g, t, t0, hours)
  // Actual readings are a solid line; NOAA's forecast is dashed, on a shaded ground, past a line marking the newest reading.
  const cut = X(lastRead(g, t0)), word = (x, a, w) => `<text x="${x.toFixed(1)}" y="8" font-size="9" font-weight="700" fill="currentColor" text-anchor="${a}">${w}</text>`
  const next = !coming.length ? '' : `<rect x="${cut.toFixed(1)}" y="0" width="${(W - cut).toFixed(1)}" height="${HT - 14}" fill="#64748b" fill-opacity="0.16"/><line x1="${cut.toFixed(1)}" x2="${cut.toFixed(1)}" y1="0" y2="${HT - 14}" stroke="#475569" stroke-width="1"/>${word(cut - 4, 'end', 'Actual')}${word(cut + 4, 'start', 'NOAA forecast')}`
  const dashes = !coming.length ? '' : `<path d="${coming.map(([at, x], i) => `${i ? 'L' : 'M'}${X(at).toFixed(1)} ${Y(x).toFixed(1)}`).join('')}" fill="none" stroke="#475569" stroke-width="2" stroke-dasharray="4 3" stroke-linejoin="round"/>`
  watchChart(g, t0, hours)
  return `<svg data-flood-gauge="${g.id}" viewBox="0 0 ${W} ${HT}" width="100%" role="img" aria-label="River level over the past week${coming.length ? ', and the NOAA forecast' : ''}" style="display:block;margin:6px 0 2px;color:inherit;overflow:visible;cursor:crosshair"><rect width="${W}" height="${HT}" fill="transparent"/>${next}${days}` +
    `<path d="${path}" fill="none" stroke="#0e7490" stroke-width="2" stroke-linejoin="round"/>${lines}${dashes}` +
    `<circle data-dot r="4" cx="${X(Math.min(t, lastRead(g, t0))).toFixed(1)}" cy="${(v == null ? -20 : Y(v)).toFixed(1)}" fill="#0e7490" stroke="#fff" stroke-width="1.5"/><line data-hair visibility="hidden" y1="0" y2="${HT - 14}" stroke="currentColor" stroke-opacity="0.55"/></svg>` +
    `<div data-flood-key="${g.id}" style="font-size:12px;line-height:1.4;min-height:17px;margin-bottom:3px">${forecastWords(g, t0)}</div>`
}

/** Pointing at the chart reads out that moment, and says whether it is an actual reading or a forecast. */
let charted = null, watching = false
function watchChart(g, t0, hours) {
  charted = { g, t0, hours }
  if (watching) return
  watching = true
  let was = null
  const clear = () => { if (!was) return; const key = document.querySelector(`[data-flood-key="${was}"]`); if (key) key.textContent = forecastWords(charted.g, charted.t0); document.querySelector('[data-hair]')?.setAttribute('visibility', 'hidden'); was = null }
  const read = (e) => {
    const svg = e.target.closest?.('svg[data-flood-gauge]'), { g, t0, hours } = charted
    if (!svg || svg.dataset.floodGauge !== g.id) return clear()
    const b = svg.getBoundingClientRect(), { end, coming, X } = chartScale(g, t0, hours), at = t0 + Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)) * (end - t0), last = lastRead(g, t0)
    let text, x = at
    if (at <= last || !coming.length) { const v = levelAt(g, at, t0, hours); text = v == null || at > last + HOUR ? `No reading, ${when(at)}` : `Actual: ${ft(v, g.u)}, ${when(at)}` }
    else { const p = coming.reduce((a, c) => (Math.abs(c[0] - at) < Math.abs(a[0] - at) ? c : a)); x = p[0]; text = `NOAA forecast: ${ft(p[1], g.u)}, ${when(p[0])}` }
    const key = document.querySelector(`[data-flood-key="${g.id}"]`)
    if (key) key.textContent = text
    const hair = svg.querySelector('[data-hair]'); hair.setAttribute('transform', `translate(${X(x).toFixed(1)} 0)`); hair.setAttribute('visibility', 'visible'); was = g.id
  }
  document.addEventListener('pointermove', read); document.addEventListener('pointerdown', read)
}

/** An open gauge popup follows the time bar: its numbers and its dot belong to the moment on screen. */
export function followPopup(field, t) {
  const svg = document.querySelector('svg[data-flood-gauge]')
  if (!svg) return
  const g = field.gauges.find((x) => x.id === svg.dataset.floodGauge) || field.quiet.get(svg.dataset.floodGauge)
  const [head, big] = svg.parentElement.children, meta = svg.parentElement.querySelector('[data-flood-note]')?.nextElementSibling
  if (!g || !head || !big || !meta) return
  const w = gaugeWords(g, t, field.t0, field.hours), { X, Y } = chartScale(g, field.t0, field.hours)
  head.textContent = w.head
  big.firstChild.textContent = `${w.big} `
  if (big.children[0]) big.children[0].textContent = `(${w.alt})`
  meta.textContent = w.meta
  showNote(g, w.v)
  const dot = svg.querySelector('[data-dot]')
  dot.setAttribute('cx', X(Math.min(t, lastRead(g, field.t0))).toFixed(1)) /* a held reading stays on the actual side */; dot.setAttribute('cy', (w.v == null ? -20 : Y(w.v)).toFixed(1))
}

const ICAO = { JSJ: 'T', AFC: 'P', AFG: 'P', AJK: 'P', HFO: 'P', GUM: 'P' }
function warningLink(w) {
  const [wfo, ph, id] = w.k.split('.')
  return `https://mesonet.agron.iastate.edu/vtec/?year=${new Date(w.b).getUTCFullYear()}&wfo=${ICAO[wfo] || 'K'}${wfo}&phenomena=${ph}&significance=W&eventid=${String(id).padStart(4, '0')}`
}

/** One popup (and hover) for whatever was hit: a gauge, the drawn water, or a warning area. Sourced numbers only, no AI text. */
export function floodPopup(ev) { return { noAi: true, ...popupFor(ev) } }
function popupFor(ev) {
  const { field, t } = ev
  if (ev.kind === 'gauge') {
    const g = ev.gauge, w = gaugeWords(g, t, field.t0, field.hours)
    if (g.quiet && ev.click) loadHistory(field, g, t)
    if (ev.click) { loadNotes(field, g, t); loadForecast(field, g, t) }
    return {
      ...w, level: w.l,
      chartSvg: (g.v.filter((x) => x != null).length > 2 ? gaugeChart(g, t, field.t0, field.hours) : `<div data-flood-wait="${g.id}" style="height:98px;display:grid;place-items:center;opacity:.6">Reading the past week…</div>`) + `<div data-flood-note="${g.id}" style="display:none;margin:5px 0 2px;padding:5px 8px;border-left:3px solid #b86200;background:rgba(184,98,0,.09);font-size:12px;line-height:1.4"></div>`,
      link: { href: `https://water.noaa.gov/gauges/${g.id.toLowerCase()}`, label: 'Source: NOAA river gauge ↗' },
    }
  }
  if (ev.kind === 'forecast') {
    const { gauge: g } = ev.zone, { fc } = ev
    return {
      next: 'Red stripes: dry now, but NOAA forecasts the water to reach here.',
      head: `${g.river}: flooding forecast`, big: `${ft(fc.v, g.u)} (${FLOOD_WORD[fc.l]})`, alt: `around ${when(fc.t)}`,
      meta: `This is a forecast, not flooding now. The dashed line is NOAA's map of where the water reaches at ${fc.v > ev.zone.hi ? `${ev.zone.hi} ft, the highest level it has mapped here` : 'that level'}. Forecast for the ${g.name} gauge, issued ${when(fc.issued)}.`,
      link: { href: `https://water.noaa.gov/gauges/${g.id.toLowerCase()}`, label: 'Source: NOAA river forecast ↗' },
    }
  }
  if (ev.kind === 'water' || ev.kind === 'risk') {
    const { gauge: g } = ev.zone, v = levelAt(g, t, field.t0, field.hours)
    // On the edge line the question is "why is this river lit up?"; inside it, "what does this color mean here?"
    if (ev.kind === 'risk') {
      const d = v == null ? null : v - g.th[0]
      return {
        head: d == null ? g.river : d < 0 ? `${g.river}: close to flooding` : `${g.river}: flooding`,
        big: d == null ? 'No recent reading' : d < 0 ? `${ft(-d, g.u)} below ${startName(g)}` : `${ft(d, g.u)} above ${startName(g)}`,
        alt: d != null && d < 0 ? `Close to flooding. Dots mark land that goes under at ${g.th[0]} ft.` : 'NOAA estimate of where the water is',
        meta: d >= 0 ? `The solid line is the edge of the water at this level, from NOAA's flood maps. The river is at ${ft(v, g.u)} at the ${g.name} gauge.` : `Highlighted because the river has passed the level where NOAA starts to watch for flooding. NOAA has not mapped every river this way, so others close to flooding may not be highlighted. The river is at ${v == null ? 'an unknown level' : ft(v, g.u)} at the ${g.name} gauge.`,
        link: { href: NOAA_SHAPES_URL, label: 'Source: NOAA flood maps ↗' },
      }
    }
    // One plain sentence per color: blue river, light blue, solid flood color.
    const d = v - g.th[0], l = levelOf(g, v), river = ev.wetAt <= ev.zone.normal
    const gap = d < 0 ? `${ft(-d, g.u)} below ${startName(g)}` : `${ft(d, g.u)} above ${startName(g)}`
    const how = v >= ev.zone.lo ? 'From NOAA\'s flood maps, an estimate' : 'Our estimate, since the river is below NOAA\'s lowest flood map'
    return {
      head: river ? `${g.river}: the normal river` : d < 0 ? 'Likely under water, below flood level' : `Flooded land: ${FLOOD_WORD[l]}`,
      big: river ? `Now at ${ft(v, g.u)}` : `${g.river} at ${ft(v, g.u)}`, alt: gap,
      next: river ? 'Blue shows the river at its normal width.' : d < 0 ? 'Light blue: the river has likely spread over this low ground, but is not yet at the height NOAA calls a flood.' : 'Solid color: the river has likely spread over this land.',
      color: river ? '#4da3ff' : d < 0 ? '#78d6ff' : FLOOD_LEVELS.find((f) => f.l === l).color,
      meta: `${river ? 'Blue shows the river at its normal width.' : d < 0 ? 'Light blue: the river has likely spread over this low ground, but is not yet at the height NOAA calls a flood.' : 'Solid color: the river has likely spread over this land.'}${river ? '' : ` ${how}.`} Level read at the ${g.name} gauge.`,
      link: { href: NOAA_SHAPES_URL, label: 'Source: NOAA flood maps ↗' },
    }
  }
  const w = ev.warning
  return {
    head: w.w || 'Flood warning', big: `Until ${when(w.e)}`, alt: 'for this area', meta: `In force from ${when(w.b)}.`,
    link: { href: warningLink(w), label: 'Source: National Weather Service warning ↗' },
  }
}
