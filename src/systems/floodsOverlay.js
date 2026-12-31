/**
 * /inmotion Flooding: the map half. Unlike the canvas overlays this one draws with the map's own layers, so it bends with the
 * globe, sits under the place labels, and comes along in photos and clips without extra work.
 *
 * Nothing is re-sent to the map while time moves. Gauges and warnings are loaded once and animated with feature-state. Each
 * flooded river is ONE picture whose brightness says "how high must the river be to wet this spot"; the graphics card compares
 * it with the river's level, so the water's edge can sit anywhere between two of NOAA's mapped levels.
 */
import { contours } from 'd3-contour'
import { washLayer } from './washLayer.js'
import { RIVER_LAYERS } from '../lib/rivers.js'
import { amount, isRising, floodLevel, floodPopup, floodSnap, floodStage, BAR_ZOOM, CALM_ZOOM, QUIET_ZOOM, WATER_ZOOM, followPopup, forecastOf, pctAbove, gaugeColor, isNear, levelAt, loadQuietCell, readGauge, sevAt, startName, FLOOD_LEVELS, NEAR_COLOR, OK_COLOR, QUIET_COLOR, WARN_COLOR } from './floodsData.js'

const P = 'ea-flood'
const L = { dim: `${P}-dim`, warnFill: `${P}-warn`, warnLine: `${P}-warn-line`, zone: `${P}-zone`, glow: `${P}-glow`, dot: `${P}-dot`, keep: `${P}-keep-clear`, quiet: `${P}-quiet`, quietGlow: `${P}-quiet-glow`, okGlow: `${P}-ok-glow`, tag: `${P}-tag`, bar: `${P}-bar`, quietNear: `${P}-quiet-near`, near: `${P}-near`, next: `${P}-next`, up: `${P}-up`, anchor: `${P}-anchor` }
const WATER_MINZOOM = WATER_ZOOM
const DOTS = [0, 2.4], DASHES = [2.4, 2.8], SOLID = [1, 0]
const th0 = (g) => g.th[0] ?? Infinity
const PULSE_MS = 1100, CALM = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
/** Slanted red stripes, for land a forecast flood would cover. */
function stripes() {
  const n = 20, data = new Uint8Array(n * n * 4)
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const d = (x + y) % 10, a = d < 3 ? 1 : d === 3 || d === 9 ? 0.45 : 0; data.set([255, 59, 59, Math.round(a * 255)], (y * n + x) * 4) }
  return { width: n, height: n, data }
}
const QUIET_MINZOOM = QUIET_ZOOM // below this NOAA's 12,000 gauges would bury the ones that matter
const FADE_MS = 2.5 * 3.6e6
const clamp = (x) => Math.max(0, Math.min(1, x))
const col = (l) => FLOOD_LEVELS.find((f) => f.l === l).color

/** Feet below (or over) NOAA's official flood level, in words: "to go" read as if everything were still dry (Josh 2026-12-28). The bar covers the last 10 ft below flood level, the same for every river, so two bars can be compared. */
const BAR_MINZOOM = BAR_ZOOM, BAR_FT = 10, BW = 84, BH = 44
function barImage(g, v) {
  const k = 2, c = document.createElement('canvas'); c.width = BW * k; c.height = BH * k
  const x = c.getContext('2d'); x.scale(k, k)
  const flood = g.th[0], d = flood - v, flow = g.u !== 'ft', l = floodLevel(g, v)
  const full = clamp(flow ? v / flood : 1 - d / BAR_FT)
  const box = (y, h, w = 7, at = BW - 9) => { x.beginPath(); x.roundRect(at, y, w, h, 2.5) }
  box(1.5, BH - 3); x.fillStyle = 'rgba(4,16,28,0.88)'; x.fill(); x.lineWidth = 1.4; x.strokeStyle = '#fff'; x.stroke()
  const h = (BH - 6) * full
  if (h > 0.5) { box(BH - 3 - h, h, 4, BW - 7.5); x.fillStyle = gaugeColor(g, v); x.fill() }
  const n = Math.abs(d), big = flow ? `${(Math.round(n * 10) / 10).toLocaleString('en-US')}k cfs` : `${n.toFixed(1)} ft`
  x.textAlign = 'right'; x.lineJoin = 'round'; x.lineWidth = 3; x.strokeStyle = 'rgba(0,0,0,0.85)'; x.fillStyle = '#fff'
  for (const [t, y, f] of [[`${big} ${d > 0 ? 'below' : 'over'}`, 14, '700 12px'], [startName(g).split(' ')[0], 26, '500 10.5px'], ['flood level', 38, '500 10.5px']]) { x.font = `${f} -apple-system, "Segoe UI", Roboto, sans-serif`; x.strokeText(t, BW - 13, y); x.fillText(t, BW - 13, y) }
  return x.getImageData(0, 0, c.width, c.height)
}

/** A gauge's name with its level under it. The picture's size never changes, so new numbers land in the same spot. */
const FORECAST = ['High water', 'Minor flood', 'Moderate flood', 'Major flood']
const TAG_MINZOOM = 10, TAG_FONT = '-apple-system, "Segoe UI", Roboto, sans-serif', TAG_W = 150
const ruler = document.createElement('canvas').getContext('2d')
const width = (t, bold) => { ruler.font = `${bold ? 600 : 500} 12px ${TAG_FONT}`; return ruler.measureText(t).width }
function tagSize(name, longest, extra) {
  const lines = ['']
  for (const w of name.split(/\s+/)) { const k = lines.length - 1, t = lines[k] ? `${lines[k]} ${w}` : w; if (lines[k] && width(t, true) > TAG_W) lines.push(w); else lines[k] = t }
  return { lines, w: Math.ceil(Math.max(...lines.map((l) => width(l, true)), width(longest)) + 6), h: lines.length * 14 + 18 + extra }
}
function drawTag({ lines, w, h, side }, level) {
  const k = 2, c = document.createElement('canvas'); c.width = w * k; c.height = h * k
  const x = c.getContext('2d'); x.scale(k, k); x.textAlign = side; x.lineJoin = 'round'; x.lineWidth = 3; x.strokeStyle = 'rgba(0,0,0,0.8)'; x.fillStyle = '#fff'
  ;[...lines, ...level.split('\n')].forEach((t, i) => { x.font = `${i < lines.length ? 600 : 500} 12px ${TAG_FONT}`; const at = side === 'left' ? 3 : w - 3; x.strokeText(t, at, 13 + i * 14); x.fillText(t, at, 13 + i * 14) })
  return x.getImageData(0, 0, c.width, c.height)
}

/** The warning triangle: yellow and large = close to flooding now. Small, beside a gauge = NOAA forecasts flooding there next,
 *  in the color of the flooding it expects. */
function triangle(fill = NEAR_COLOR, mark = '#1a1a1a') {
  const c = document.createElement('canvas'), k = 2; c.width = 24 * k; c.height = 22 * k
  const x = c.getContext('2d'); x.scale(k, k); x.lineJoin = x.lineCap = 'round'; x.strokeStyle = '#1a1a1a'
  x.beginPath(); x.moveTo(12, 1.8); x.lineTo(22.6, 20.4); x.lineTo(1.4, 20.4); x.closePath()
  x.fillStyle = fill; x.fill(); x.lineWidth = 1.6; x.stroke(); x.strokeStyle = mark
  x.lineWidth = 2.6; x.beginPath(); x.moveTo(12, 8); x.lineTo(12, 13.6); x.moveTo(12, 17.2); x.lineTo(12, 17.3); x.stroke()
  return x.getImageData(0, 0, c.width, c.height)
}

/** A dark arrow inside the gauge's dot: the river is rising. */
function arrow() {
  const c = document.createElement('canvas'), k = 4; c.width = c.height = 12 * k
  const x = c.getContext('2d'); x.scale(k, k); x.lineJoin = x.lineCap = 'round'; x.strokeStyle = '#04140c'; x.lineWidth = 2.1
  x.beginPath(); x.moveTo(6, 10.2); x.lineTo(6, 2); x.moveTo(2.4, 5.4); x.lineTo(6, 1.8); x.lineTo(9.6, 5.4); x.stroke()
  return x.getImageData(0, 0, c.width, c.height)
}

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
/** The color for "how high now", sliding from one stage to the next over the first third of a foot instead of snapping. */
function stageColor(g, v) {
  const steps = [[g.th[0], 1], [g.th[1], 2], [g.th[2], 3]].filter(([x]) => x != null)
  let c = [120, 214, 255] // higher than normal but not flooding: still just water, so light blue. Solid color means flooding.
  for (const [x, l] of steps) { const f = clamp((v - x) / 0.35), to = rgb(col(l)); c = c.map((a, i) => Math.round(a + (to[i] - a) * f)) }
  return c.join()
}
// The river at its normal width is blue. Land it has spread onto is filled with the stage color, so the flooded AREA is what
// stands out (Josh 2026-12-28); a forecast is the same idea in stripes. k = how solid.
function waterRamp(z, level, k, land) {
  const at = (l) => (l - z.base) / z.span, top = Math.max(level, z.floor + 0.4), river = Math.min(z.normal, top), out = []
  let last = -1
  const stop = (l, c, a) => { const x = at(l); if (x > last && x >= 0 && x <= 1) { out.push(x, `rgba(${c},${a.toFixed(3)})`); last = x } }
  stop(z.base, '0,104,255', 0.93); stop(river - 0.01, '0,132,255', 0.93)
  if (level > river + 0.05) { stop(river + 0.04, land, k); stop(level - 0.05, land, k - 0.08); stop(level + 0.12, land, 0) } else stop(top + 0.15, '60,200,255', 0)
  return out.length >= 4 ? ['interpolate', ['linear'], ['raster-value'], ...out] : null
}

const aboveLabel = (g, v) => { const p = pctAbove(g, v); return `${p == null ? amount(Math.abs(v - g.normal), g.u) : `${Math.abs(Math.round(p))}%`} ${v > g.normal ? 'above' : 'below'} normal` }

export class FloodsOverlay {
  constructor(map, field, washCanvas) {
    this.wash = washCanvas ? washLayer(`${P}-wash`, washCanvas) : null
    this.map = map; this.field = field
    this.t = field.end; this.visible = true
    this._sev = new Array(field.gauges.length).fill(-1); this._warn = new Array(field.warnings.length).fill(-1)
    this._lv = new Map(); this._loaded = new Set()
    this._tags = new Map()
    this._onStyle = () => { this._add() }
    this._near = new Array(field.gauges.length).fill(-1)
    field.onRead = () => { this._readTimer ??= setTimeout(() => { this._readTimer = null; if (this.visible) { this._drawQuiet(); this._drawRising(false); this._bars(true) } }, 250) }
    this._onMove = () => { this._water(true); this._loadQuiet(); this._drawRising(false); this._bars(true) }
    map.on('style.load', this._onStyle); this._onZoom = () => floodStage.set(map.getZoom()); this._onZoom(); map.on('zoom', this._onZoom)
    map.on('moveend', this._onMove)
    // Flooding stays on top of rain, clouds and every other wash (Josh 2026-12-28), whichever was switched on last.
    this._onStyleData = () => { this._topTimer ??= setTimeout(() => { this._topTimer = null; this._keepOnTop() }, 600) }
    map.on('styledata', this._onStyleData)
    this._add(); this._loadQuiet()
  }

  _add() {
    const { map, field } = this
    if (map.getSource(`${P}-g`)) return
    const under = map.getStyle().layers.find((l) => l.type === 'symbol')?.id
    const fc = (features) => ({ type: 'geojson', data: { type: 'FeatureCollection', features } })
    // The photo steps back so the flood information is the brightest thing on the map. Other layers' tiles stay above it.
    const floor = map.getStyle().layers.find((l) => l.id.startsWith('systems-') && l.type === 'raster')?.id || under
    map.addLayer({ id: L.dim, type: 'background', paint: { 'background-color': '#04101c', 'background-opacity': ['interpolate', ['linear'], ['zoom'], 5, 0.22, 9, 0.52, 13, 0.42] } }, floor)
    map.addSource(`${P}-w`, fc(field.warnings.map((w) => ({ type: 'Feature', id: w.i, properties: {}, geometry: { type: 'MultiPolygon', coordinates: w.g } }))))
    map.addSource(`${P}-g`, fc(field.gauges.map((g, i) => ({ type: 'Feature', id: i, properties: { top: g.peakSev, zone: !!g.zone, has: true, name: g.name }, geometry: { type: 'Point', coordinates: [g.lng, g.lat] } }))))
    const a = ['coalesce', ['feature-state', 'a'], 0], s = ['coalesce', ['feature-state', 's'], 0]
    const byZoom = (lo, hi) => ['interpolate', ['linear'], ['zoom'], 6, ['*', lo, a], 10, ['*', hi, a]]
    map.addLayer({ id: L.warnFill, type: 'fill', source: `${P}-w`, paint: { 'fill-color': WARN_COLOR, 'fill-opacity': byZoom(0.28, 0.1) } }, under)
    map.addLayer({ id: L.warnLine, type: 'line', source: `${P}-w`, paint: { 'line-color': WARN_COLOR, 'line-width': 2, 'line-opacity': byZoom(1, 0.9) } }, under)
    if (this.wash) { map.addLayer(this.wash, this._washSlot()); this.wash.use(this.visible) }
    // Each river's water and lines go in just before this empty layer, when the river comes on screen (_need).
    map.addLayer({ id: L.anchor, type: 'background', layout: { visibility: 'none' }, paint: { 'background-opacity': 0 } }, under)
    this._loaded.clear()
    const r = (k) => ['interpolate', ['linear'], s, 0, 0, 1, 4.5 * k, 2, 6.8 * k, 3, 9 * k]
    const size = (k) => ['interpolate', ['linear'], ['zoom'], 2, r(0.8 * k), 5, r(k), 11, r(1.35 * k)]
    const color = ['interpolate', ['linear'], s, 1, col(1), 2, col(2), 3, col(3)]
    // One marker per gauge, whatever its state: gray, then the yellow triangle, then the flood dot. Each fades out as the next
    // comes in, so two are never stacked.
    const w = ['coalesce', ['feature-state', 'w'], 0], calm = ['max', 0, ['-', 1, ['+', w, ['*', 2, s]]]]
    if (!map.hasImage(L.near)) map.addImage(L.near, triangle(), { pixelRatio: 2 })
    map.addSource(`${P}-q`, fc([]))
    // Each gauge brings its own color (gaugeColor): white only when there is no reading, or nothing to compare it with.
    const has = ['get', 'has'], shown = ['case', ['get', 'near'], 0, 1]
    const paint = ['coalesce', ['get', 'c'], OK_COLOR]
    const gray = { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, ['case', has, 5.5, 4], 12, ['case', has, 8.5, 6.5]], 'circle-color': paint, 'circle-stroke-color': '#04140c', 'circle-stroke-width': 1.6 }
    const halo = { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 13, 12, 20], 'circle-color': paint, 'circle-blur': 0.9 }
    map.addLayer({ id: L.quietGlow, type: 'circle', source: `${P}-q`, minzoom: QUIET_MINZOOM, paint: { ...halo, 'circle-opacity': ['case', ['get', 'near'], 0, has, 0.5, 0.25] } })
    map.addLayer({ id: L.okGlow, type: 'circle', source: `${P}-g`, minzoom: CALM_ZOOM, paint: { ...halo, 'circle-opacity': ['*', 0.5, calm] } })
    map.addLayer({ id: L.quiet, type: 'circle', source: `${P}-q`, minzoom: QUIET_MINZOOM, paint: { ...gray, 'circle-opacity': shown, 'circle-stroke-opacity': shown } })
    map.addLayer({ id: L.quietNear, type: 'symbol', source: `${P}-q`, minzoom: QUIET_MINZOOM, filter: ['get', 'near'], layout: { 'icon-image': L.near, 'icon-size': 1.2, 'icon-allow-overlap': true, 'icon-ignore-placement': true } })
    map.addLayer({ id: L.zone, type: 'circle', source: `${P}-g`, minzoom: CALM_ZOOM, paint: { ...gray, 'circle-opacity': calm, 'circle-stroke-opacity': calm } })
    // No symbol layer may share a source with feature-state here: in Mapbox 3.24.1, adding an image (the bars do) then crashes
    // the frame. So triangles carry their strength as data, and names have a source of their own.
    map.addSource(`${P}-n`, fc([]))
    map.addSource(`${P}-k`, fc(this.field.gauges.map((g) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [g.lng, g.lat] } }))))
    map.addSource(`${P}-f`, fc([]))
    for (const f of FLOOD_LEVELS) if (!map.hasImage(`${L.next}-${f.l}`)) map.addImage(`${L.next}-${f.l}`, triangle(f.color, f.l > 1 ? '#fff' : undefined), { pixelRatio: 2 })
    map.addLayer({ id: L.next, type: 'symbol', source: `${P}-f`, layout: { 'icon-image': ['concat', `${L.next}-`, ['get', 'l']], 'icon-anchor': 'left', 'icon-offset': [15, 0], 'icon-size': ['interpolate', ['linear'], ['zoom'], 3, 0.36, 5, 0.5, 7, 0.7, 11, 0.95], 'icon-allow-overlap': true, 'icon-ignore-placement': true } })
    map.addLayer({ id: L.near, type: 'symbol', source: `${P}-n`, layout: { 'icon-image': L.near, 'icon-size': ['interpolate', ['linear'], ['zoom'], 3, 0.5, 7, 1, 11, 1.4], 'icon-allow-overlap': true, 'icon-ignore-placement': true }, paint: { 'icon-opacity': ['get', 'o'] } })
    map.addLayer({ id: L.glow, type: 'circle', source: `${P}-g`, filter: ['>', ['get', 'top'], 1], paint: { 'circle-radius': size(2.2), 'circle-color': color, 'circle-opacity': ['interpolate', ['linear'], s, 1, 0, 2, 0.28], 'circle-blur': 0.5 } })
    map.addLayer({ id: L.dot, type: 'circle', source: `${P}-g`, layout: { 'circle-sort-key': ['get', 'top'] }, paint: { 'circle-radius': size(1), 'circle-color': color, 'circle-stroke-color': '#fff', 'circle-stroke-width': ['interpolate', ['linear'], s, 0.1, 0, 0.8, 1.3] } })
    if (!map.hasImage(L.up)) map.addImage(L.up, arrow(), { pixelRatio: 4 })
    map.addSource(`${P}-u`, fc([]))
    map.addLayer({ id: L.up, type: 'symbol', source: `${P}-u`, minzoom: QUIET_MINZOOM, layout: { 'icon-image': L.up, 'icon-size': ['interpolate', ['linear'], ['zoom'], 8, 0.65, 12, 1], 'icon-allow-overlap': true, 'icon-ignore-placement': true } })
    // An invisible square on each gauge that takes part in label placement, so a road sign or place name is never drawn
    // half-hidden under the marker (a gray gauge on a white Route 533 sign looked like a camera).
    if (!map.hasImage(L.keep)) map.addImage(L.keep, { width: 18, height: 18, data: new Uint8Array(18 * 18 * 4) })
    map.addLayer({ id: L.keep, type: 'symbol', source: `${P}-k`, minzoom: 7, layout: {
      'icon-image': L.keep, 'icon-allow-overlap': true } })
    map.addSource(`${P}-b`, fc([]))
    map.addLayer({ id: L.bar, type: 'symbol', source: `${P}-b`, minzoom: BAR_MINZOOM, layout: { 'icon-image': ['get', 'img'], 'icon-anchor': 'right', 'icon-offset': [-11, 0], 'icon-allow-overlap': true } })
    // Each gauge's name and level (drawTag). The map hides and re-places text whenever its words change, so labels blinked during
    // play: these are pictures, swapped in place like the bars.
    map.addSource(`${P}-t`, fc([]))
    map.addLayer({ id: L.tag, type: 'symbol', source: `${P}-t`, minzoom: TAG_MINZOOM, layout: { 'icon-image': ['get', 'img'], 'icon-anchor': ['get', 'side'], 'icon-offset': ['get', 'off'], 'icon-allow-overlap': true } })
    this._tags.clear(); this._tagShown = null
    this._sev.fill(-1); this._near.fill(-1); this._warn.fill(-1); this._lv.clear(); this._quietShown = null; this._barShown = null; this._triShown = null; this._nextShown = null; this._upShown = null
    this._show(); this._apply(); this._bars(true)
  }

  /** Put one river's picture and dotted lines on the map. A picture is several megabytes of graphics memory, so only rivers on
   *  screen with something to show have one. */
  _need(z) {
    const { map } = this
    if (this._loaded.has(z.id) || !map.getLayer(L.anchor)) return
    this._loaded.add(z.id); this._lv.delete(z.id)
    const id = `${P}-water-${z.id}`, rid = `${P}-risk-${z.id}`, none = { duration: 0 }, layout = { 'line-cap': 'round', 'line-join': 'round' }
    map.addSource(rid, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
    map.addSource(id, { type: 'image', url: z.url, coordinates: z.coords })
    const cid = `${P}-coming-${z.id}`, slow = { duration: PULSE_MS }
    if (!map.hasImage(`${P}-stripes`)) map.addImage(`${P}-stripes`, stripes(), { pixelRatio: 2 })
    map.addSource(cid, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
    map.addLayer({ id: `${cid}-tint`, type: 'fill', source: cid, minzoom: WATER_MINZOOM, paint: { 'fill-color': WARN_COLOR, 'fill-opacity': 0.1, 'fill-opacity-transition': slow, 'fill-antialias': false } }, L.anchor)
    map.addLayer({ id: cid, type: 'fill', source: cid, minzoom: WATER_MINZOOM + 2, paint: { 'fill-pattern': `${P}-stripes`, 'fill-opacity': 0.35, 'fill-opacity-transition': slow } }, L.anchor)
    z.comingShown = ''
    // A soft glow along the river, so a thin one still catches the eye from far out.
    map.addLayer({ id: `${rid}-glow`, type: 'line', source: rid, minzoom: WATER_MINZOOM, layout, paint: { 'line-color': '#19c8ff', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 5, 11, 7, 14, 11], 'line-blur': ['interpolate', ['linear'], ['zoom'], 8, 4.5, 11, 6.5, 14, 10], 'line-opacity': 0, 'line-opacity-transition': none, 'line-color-transition': none } }, L.anchor)
    map.addLayer({
      id, type: 'raster', source: id, minzoom: WATER_MINZOOM,
      paint: { 'raster-fade-duration': 0, 'raster-color-mix': [1, 0, 0, 0], 'raster-color-range': [0, 1], 'raster-color': ['interpolate', ['linear'], ['raster-value'], 0, 'rgba(0,0,0,0)', 1, 'rgba(0,0,0,0)'], 'raster-opacity': 0, 'raster-opacity-transition': none },
    }, L.anchor)
    map.addLayer({ id: rid, type: 'line', source: rid, minzoom: WATER_MINZOOM, layout, paint: { 'line-color': '#5ff0ff', 'line-color-transition': none, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 1.1, 11, 1.7, 14, 2.6], 'line-dasharray': DOTS, 'line-opacity': 0, 'line-opacity-transition': none } }, L.anchor)
    z.dash = DOTS
    z.lineShown = null
  }
  _drop(z) {
    const { map } = this
    this._loaded.delete(z.id); this._lv.delete(z.id); z.px = undefined; z.edge = null; z.tagged = false; z.alert = 0; z.fcNow = null
    for (const id of this._zoneIds(z)) if (map.getLayer(id)) map.removeLayer(id)
    for (const id of [`${P}-coming-${z.id}`, `${P}-water-${z.id}`, `${P}-risk-${z.id}`]) if (map.getSource(id)) map.removeSource(id)
  }
  _zoneIds(z) { return [`${P}-coming-${z.id}-tint`, `${P}-coming-${z.id}`, `${P}-water-${z.id}`, `${P}-risk-${z.id}-glow`, `${P}-risk-${z.id}`] }

  /** The one line a river shows. Forecast: how far NOAA expects the water to reach. Flooding: the edge of the water now. Close to
   *  flooding: the land that goes under at flood level. One at a time, so two lines never have to be told apart. */
  _line(z, fc, level, l) {
    const at = fc ? Math.min(fc.v, z.hi) : l ? +(Math.round(level * 5) / 5).toFixed(1) : null, key = at == null ? 'risk' : `${fc ? 'f' : 'now'}${at}`
    if (z.lineShown === key) return
    const put = (lines) => {
      if (z.lineShown !== key || !this._loaded.has(z.id)) return
      if (!z.edge) z.riskLines = lines
      if (!z.tagged) { z.tagged = true; this._bars(true) } // its outline is known now: it may need a label
      this.map.getSource(`${P}-risk-${z.id}`)?.setData({ type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: lines } })
    }
    if (at != null) { if (!this._read(z)) return; z.lineShown = key; z.edge?.at === at || (z.edge = { at, lines: this._landAt(z, at).flat().filter((ring) => ring.length > 40) }); put(z.edge.lines) }
    else { z.lineShown = key; (z.risk ??= fetch(z.riskUrl).then((r) => r.json()).then((j) => j.risk).catch(() => { z.risk = null; return [] })).then(put) }
  }
  /** The land the water covers at one river level, traced from the picture at half size. With `from`, only the part that is still
   *  dry at that lower level: what a forecast rise would add. A list of polygons. */
  _landAt(z, level, from = null) {
    const { r, w, h } = z.px, W = w >> 1, H = h >> 1, v = new Float32Array(W * H), px = (l) => ((l - z.base) / z.span) * 255 + 0.5, cut = px(level), wet = from == null ? -1e3 : px(from)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const q = r[y * 2 * w + x * 2]; v[y * W + x] = Math.min(cut - q, q - wet) }
    const [nw, , se] = z.coords, m = (y) => Math.log(Math.tan(Math.PI / 4 + (y * Math.PI) / 360)), top = m(nw[1]), low = m(se[1])
    const ll = ([x, y]) => [+(nw[0] + (x / W) * (se[0] - nw[0])).toFixed(5), +((Math.atan(Math.exp(top + (y / H) * (low - top))) * 360) / Math.PI - 90).toFixed(5)]
    return contours().size([W, H]).thresholds([0])(v)[0].coordinates.filter((poly) => poly[0].length > (from == null ? 40 : 12)).map((poly) => poly.filter((ring, i) => !i || ring.length > 12).map((ring) => ring.map(ll)))
  }

  _ids() { return [...Object.values(L), ...this.field.zones.filter((z) => this._loaded.has(z.id)).flatMap((z) => this._zoneIds(z))] }
  _show() { for (const id of this._ids()) if (id !== L.anchor && this.map.getLayer(id)) this.map.setLayoutProperty(id, 'visibility', this.visible ? 'visible' : 'none') }

  setVisible(on) {
    if (on === this.visible) return
    this.visible = on; this._show(); this.wash?.use(on)
    if (on) { this.raise(); this._apply(); this._loadQuiet(); this._bars(true); this._pulse() }
  }
  /** Rain and soil colors go under the river lines (lib/rivers.js) as well as under us. */
  _washSlot() { return RIVER_LAYERS.find((id) => this.map.getLayer(id)) || L.warnFill }
  /** If another data layer was added above us, put all of ours back over it, in the same order. */
  _keepOnTop() {
    const { map } = this
    if (this._gone || !this.visible || !map.getLayer(L.warnFill)) return
    const ids = map.getStyle().layers.map((l) => [l.id, l.type]), ours = (id) => id.startsWith(P)
    const first = ids.findIndex(([id]) => id === L.warnFill)   // getStyle leaves custom layers (the wash) out
    if (!ids.some(([id], i) => i > first && !ours(id) && id !== 'systems-basemap-dimmer' && id !== 'systems-water-mask' && /^(systems-|cm-scene)/.test(id))) return
    const under = ids.find(([id, type]) => type === 'symbol' && !ours(id))?.[0]
    for (const [id] of ids.slice(first)) if (ours(id)) map.moveLayer(id, under)
    if (this.wash) map.moveLayer(this.wash.id, this._washSlot())
    this.raise()
  }

  /** Rain and clouds are added to the map when they are switched on, which can be after us. */
  raise() { for (const id of [L.quietGlow, L.okGlow, L.quiet, L.quietNear, L.zone, L.near, L.glow, L.dot, L.up, L.next, L.keep, L.bar, L.tag]) if (this.map.getLayer(id)) this.map.moveLayer(id) }

  /** t = the moment on the time bar; null = the newest data. */
  setTime(t) {
    const next = t == null ? this.field.end : t
    if (next === this.t) return
    this.t = next
    if (this.visible) this._apply()
  }

  /** NOAA's other gauges for the map squares on screen; asked for once each. */
  _loadQuiet() {
    const { map, field } = this
    if (!this.visible || map.getZoom() < QUIET_MINZOOM) return
    const b = map.getBounds(), jobs = []
    for (let x = Math.floor(b.getWest()); x <= b.getEast(); x++) for (let y = Math.floor(b.getSouth()); y <= b.getNorth(); y++) if (x > -180 && x < -60 && y > 12 && y < 72) jobs.push([x, y])
    if (jobs.length > 24) return
    for (const [x, y] of jobs) loadQuietCell(field, x, y).then(() => { this._drawQuiet(); this._bars(true); this._readShown() }).catch(() => { /* asked again on the next move */ })
  }
  /** The past month of every gauge on screen, middle of the map first, six at a time. */
  async _readShown() {
    const { map, field } = this, b = map.getBounds(), c = map.getCenter()
    const far = (g) => (g.lng - c.lng) ** 2 + (g.lat - c.lat) ** 2
    this._queue = [...field.quiet.values()].filter((g) => !g.history && !g.failed && b.contains([g.lng, g.lat])).sort((x, y) => far(x) - far(y)).slice(0, 120)
    if (this._reading) return
    this._reading = true
    const work = async () => { for (let g; !this._gone && this.visible && (g = this._queue.shift());) await readGauge(field, g) }
    await Promise.all(Array.from({ length: 6 }, work))
    this._reading = false
  }
  _drawQuiet() {
    const src = this.map.getSource(`${P}-q`)
    if (!src || !this.field.quiet.size || this.map.getZoom() < QUIET_MINZOOM) return
    // Only the newest reading is known until one is clicked, so its triangle belongs to the newest moment alone.
    const live = this.t >= this.field.end - 3 * 3.6e6, key = `${this.field.quiet.size}|${this.field.read ? `${this.field.read}|${Math.round(this.t / 3.6e6)}` : live}`
    if (key === this._quietShown) return
    this._quietShown = key
    src.setData({ type: 'FeatureCollection', features: [...this.field.quiet.values()].map((g) => {
      const v = this._quietNow(g)
      return { type: 'Feature', properties: { id: g.id, c: gaugeColor(g, v), has: v != null && (g.th[0] != null || g.normal != null), near: isNear(g, v) }, geometry: { type: 'Point', coordinates: [g.lng, g.lat] } }
    }) })
  }

  /** A quiet gauge's level: any moment once its week has been read (a click), before that only the newest reading. */
  _quietNow(g) { return g.read ? levelAt(g, this.t, this.field.t0, this.field.hours) : this.t >= this.field.end - 3 * 3.6e6 && g.last && this.t - g.last[0] < 6 * 3.6e6 ? g.last[1] : null }

  /** Bars for the gauges on screen, one small picture per reading ("2.3 ft below official flood level"), kept and shared. At most ten changes a
   *  second reach the map. moved = the set of gauges may have changed. */
  /** Does the small forecast triangle ever stand beside this gauge? (Not when the river is already close to flooding by then.) */
  _needsRoom(g) {
    if (!g.fc) return false
    if (g._room == null) {
      const { t0, end, hours } = this.field
      g._room = false
      for (let t = g.fc[2]; t <= end + 3.6e6 && !g._room; t += 1.8e6) { const u = Math.min(t, end), f = forecastOf(g, u, t0, hours), v = levelAt(g, u, t0, hours); g._room = !!f && f.l > floodLevel(g, v) && !isNear(g, v) }
    }
    return g._room
  }

  /** Which gauges get a label, and on which side: settled when the map moves or gauges arrive, never while time plays. */
  _placeTags() {
    const { map, field } = this, b = map.getBounds(), boxes = [], list = []
    if (map.getZoom() >= TAG_MINZOOM - 0.2) for (const g of [...field.gauges, ...field.quiet.values()]) if (b.contains([g.lng, g.lat])) list.push({ g, p: map.project([g.lng, g.lat]) })
    const bars = new Set(this._barList)
    for (const { g, p } of list) boxes.push({ g, x0: p.x - 10, x1: p.x + 10, y0: p.y - 10, y1: p.y + 10 }, ...(bars.has(g) ? [{ g, bar: true, x0: p.x - 11 - BW, x1: p.x - 11, y0: p.y - BH / 2, y1: p.y + BH / 2 }] : []))
    const free = (q) => !boxes.some((o) => q.x0 < o.x1 && q.x1 > o.x0 && q.y0 < o.y1 && q.y1 > o.y0)
    const old = this._tags
    this._tags = new Map()
    for (const { g, p } of list) {
      const was = old.get(g.id), size = was || tagSize((g.quiet ? g.river : g.name) || '', g.th[0] == null ? '888% above normal, rising' : g.u === 'kcfs' ? '888,888 cubic feet per second, rising' : g.fc ? 'Moderate flood forecast' : `88.8 ${g.u || 'ft'}, rising`, g.fc ? 14 : 0)
      // Room for the small forecast triangle is kept for the whole week, so a label never jumps aside when one appears.
      const right = this._needsRoom(g) ? 34 : 14, sides = [['left', right], ['right', -(bars.has(g) ? BW + 12 : 14)]]
      if (was?.side === 'right') sides.reverse()
      for (const [side, off] of sides) {
        const x = side === 'left' ? p.x + off : p.x + off - size.w, q = { x0: x, x1: x + size.w, y0: p.y - size.h / 2, y1: p.y + size.h / 2 }
        if (!free(q)) continue
        boxes.push(q)
        this._tags.set(g.id, { ...size, g, side, off, img: was?.side === side ? was.img : null, level: was?.side === side ? was.level : null, old: was?.old || [] })
        break
      }
    }
    // A river lit up while its gauge is off screen still says why, near the middle of the view.
    const { width: W, height: H } = map.getContainer().getBoundingClientRect()
    if (map.getZoom() >= TAG_MINZOOM + 1) for (const z of field.zones) {
      const g = z.gauge, id = `r-${g.id}`
      if (!this._loaded.has(z.id) || !(z.alert || z.fcNow) || b.contains([g.lng, g.lat])) continue
      let at = null, best = Infinity
      for (const line of (z.edge?.lines || z.riskLines || [])) for (const c of line) { if (!b.contains(c)) continue; const q = map.project(c), d = (q.x - W / 2) ** 2 + (q.y - H / 2) ** 2; if (q.x > 0.2 * W && q.x < 0.75 * W && q.y > 0.2 * H && q.y < 0.7 * H && d < best) { best = d; at = { c, q } } }
      if (!at) continue
      const was = old.get(id), size = was || tagSize(g.river || g.name, '88.8 ft below official flood level', g.fc ? 14 : 0)
      for (const [side, off] of [['left', 12], ['right', -12]]) {
        const x = side === 'left' ? at.q.x + off : at.q.x + off - size.w, q = { x0: x, x1: x + size.w, y0: at.q.y - size.h / 2, y1: at.q.y + size.h / 2 }
        if (!free(q)) continue
        boxes.push(q); this._tags.set(id, { ...size, g, z, at: at.c, side, off, img: was?.side === side ? was.img : null, level: was?.side === side ? was.level : null, old: was?.old || [] })
        break
      }
    }
    for (const [id, was] of old) if (!this._tags.has(id)) for (const img of [...was.old, was.img]) if (img && map.hasImage(img)) map.removeImage(img)
  }
  _drawTags() {
    const { map, field, t } = this, src = map.getSource(`${P}-t`)
    if (!src) return
    if (this._tagMoved) { this._tagMoved = false; this._placeTags() }
    const features = []
    for (const tag of this._tags.values()) {
      const { g } = tag, v = g.quiet ? this._quietNow(g) : levelAt(g, t, field.t0, field.hours), f = forecastOf(g, t, field.t0, field.hours)
      const l = floodLevel(g, v), gap = v == null ? '' : amount(Math.abs(v - g.th[0]), g.u)
      const level = v == null ? '' : `${tag.z ? (l ? `${FORECAST[l]} now: ${gap} over flood level` : `${gap} below ${startName(g)}`) : g.th[0] == null && g.normal != null && Math.abs(v - g.normal) >= 0.05 ? aboveLabel(g, v) : amount(v, g.u)}${!tag.z && isRising(g, t, field.t0, field.hours) ? ', rising' : ''}${f && f.l > floodLevel(g, v) ? `\n${FORECAST[f.l]} forecast` : ''}`
      if (level !== tag.level || !map.hasImage(tag.img)) {
        if (tag.img) tag.old.push(tag.img)
        tag.level = level; tag.img = `${P}-tag-${tag.z ? 'r-' : ''}${g.id}-${(this._tagN = (this._tagN || 0) + 1)}`
        map.addImage(tag.img, drawTag(tag, level), { pixelRatio: 2 })
        while (tag.old.length > 4) { const img = tag.old.shift(); if (map.hasImage(img)) map.removeImage(img) } // the last few may still be on their way to the screen
      }
      features.push({ type: 'Feature', properties: { img: tag.img, side: tag.side, off: [tag.off, 0] }, geometry: { type: 'Point', coordinates: tag.at || [g.lng, g.lat] } })
    }
    const key = features.map((f) => f.properties.img + f.properties.off[0] + (f.geometry.coordinates[0])).join()
    if (key !== this._tagShown) { this._tagShown = key; src.setData({ type: 'FeatureCollection', features }) }
  }
  _bars(moved) {
    const { map, field } = this
    if (!map.getSource(`${P}-b`) || !this.visible) return
    if (moved || !this._barList) {
      const b = map.getBounds()
      this._barList = map.getZoom() < BAR_MINZOOM - 0.2 ? [] : [...field.gauges, ...field.quiet.values()].filter((g) => g.th[0] != null && b.contains([g.lng, g.lat])).slice(0, 150)
    }
    if (moved) this._tagMoved = true
    if (this._barTimer) return
    this._barTimer = setTimeout(() => { this._barTimer = 0; this._drawTriangles(); this._drawBars(); this._drawTags() }, 100)
  }
  _drawTriangles() {
    const src = this.map.getSource(`${P}-n`)
    if (!src) return
    const features = []
    this.field.gauges.forEach((g, i) => {
      // Fully drawn for as long as the river really is close to flooding: the fades on both sides once left no marker at all.
      const real = !this._outside && isNear(g, levelAt(g, this.t, this.field.t0, this.field.hours))
      const o = real ? 1 : Math.round(clamp(this._near[i] - 1.5 * this._sev[i]) * 20) / 20
      if (o > 0) features.push({ type: 'Feature', properties: { i, o }, geometry: { type: 'Point', coordinates: [g.lng, g.lat] } })
    })
    const key = features.map((f) => `${f.properties.i}:${f.properties.o}`).join()
    if (key === this._triShown) return
    this._triShown = key
    src.setData({ type: 'FeatureCollection', features })
  }

  /** The arrows. A gauge drawn as the yellow triangle has no dot to put one in: its name says "Rising" instead. */
  _drawRising(outside) {
    const { field, t } = this, src = this.map.getSource(`${P}-u`)
    if (!src || this.map.getZoom() < QUIET_MINZOOM) return
    const up = outside ? [] : [...field.gauges, ...field.quiet.values()].filter((g) => isRising(g, t, field.t0, field.hours) && !isNear(g, levelAt(g, t, field.t0, field.hours)))
    const key = up.map((g) => g.id).join()
    if (key !== this._upShown) { this._upShown = key; src.setData({ type: 'FeatureCollection', features: up.map((g) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [g.lng, g.lat] } })) }) }
  }

  /** One warning triangle per gauge, never two. Beside a dot: flooding is forecast. A river already close to flooding has its own
   *  yellow triangle, and its label says what is forecast: a red triangle there read as "flooding now" (Josh 2026-12-28). */
  _drawNext(outside) {
    const { field, t } = this, features = []
    let n = 0
    if (!outside) for (const g of field.gauges) {
      const f = forecastOf(g, t, field.t0, field.hours)
      if (!f) continue
      const v = levelAt(g, t, field.t0, field.hours), near = isNear(g, v)
      if (f.l <= floodLevel(g, v)) continue
      n++
      if (!near) features.push({ type: 'Feature', properties: { l: f.l }, geometry: { type: 'Point', coordinates: [g.lng, g.lat] } })
    }
    const key = JSON.stringify(features)
    if (key !== this._nextShown) { this._nextShown = key; this.map.getSource(`${P}-f`)?.setData({ type: 'FeatureCollection', features }) }
    return n
  }
  _drawBars() {
    const { map, field, t } = this, src = map.getSource(`${P}-b`)
    if (!src) return
    const outside = t < field.t0 - 3.6e6 || t > field.end + 6 * 3.6e6, features = []
    for (const g of this._barList) {
      const v = g.quiet ? this._quietNow(g) : outside ? null : levelAt(g, t, field.t0, field.hours)
      if (v == null) continue
      const flow = g.u !== 'ft', l = floodLevel(g, v)
      const img = `${P}-bar-${(g.th[0] - v).toFixed(1)}${v >= g.th[0] ? 'o' : ''}-${l || (isNear(g, v) ? 'n' : g.low != null && v <= g.low ? 'low' : 0)}${flow ? `-${g.id}` : ''}-${startName(g)[0]}${startName(g)[1]}`
      if (!map.hasImage(img)) map.addImage(img, barImage(g, v), { pixelRatio: 2 })
      features.push({ type: 'Feature', properties: { img }, geometry: { type: 'Point', coordinates: [g.lng, g.lat] } })
    }
    const key = JSON.stringify(features)
    if (key === this._barShown) return
    this._barShown = key
    src.setData({ type: 'FeatureCollection', features })
  }

  /** Up close, the replay slows down while a river on screen is on the move, and hurries through the quiet days. */
  pace(rc) {
    const { map, field } = this
    this._rate0 ??= rc.rate
    let want = this._rate0
    if (map.getZoom() >= 9) {
      const b = map.getBounds(), lv = (g, dt) => levelAt(g, rc.t + dt * 3.6e6, field.t0, field.hours)
      for (const g of field.gauges) {
        if (!b.contains([g.lng, g.lat])) continue
        const a = lv(g, 0), z = lv(g, 2), size = Math.max(1, g.th[0] - (g._low ??= Math.min(...g.v.filter((x) => x != null))))
        if (a == null || z == null) continue
        const move = (z - a) / size // share of the way from low water to flood level, in two hours
        want = Math.min(want, move > 0.03 ? 2 : move < -0.03 ? 4 : this._rate0)
      }
    }
    rc.rate += (want - rc.rate) * 0.12
  }

  _apply() {
    const { map, field, t } = this
    if (!map.getSource(`${P}-g`)) return
    const outside = t < field.t0 - 3.6e6 || t > field.end + 6 * 3.6e6
    this._outside = outside
    const counts = [0, 0, 0, 0]
    let near = 0
    field.gauges.forEach((g, i) => {
      const s = outside ? 0 : sevAt(g, t, field.t0, field.hours)
      const w = outside ? 0 : sevAt(g, t, field.t0, field.hours, g.near)
      if (!outside) { const v = levelAt(g, t, field.t0, field.hours); counts[floodLevel(g, v)]++; if (isNear(g, v)) near++ }
      if (Math.abs(s - this._sev[i]) > 0.015 || (s === 0) !== (this._sev[i] === 0) || Math.abs(w - this._near[i]) > 0.03 || (w === 0) !== (this._near[i] === 0)) { this._sev[i] = s; this._near[i] = w; map.setFeatureState({ source: `${P}-g`, id: i }, { s, w }) }
    })
    let warnings = 0
    field.warnings.forEach((w, i) => {
      // Fade in after it begins and out before it ends; at the newest moment a warning in force is simply on.
      const a = outside ? 0 : t >= field.end ? +(w.b <= t && w.e > t) : clamp((t - w.b) / FADE_MS) * clamp((w.e - t) / FADE_MS)
      if (!outside && w.b <= t && w.e > t) warnings++
      if (Math.abs(a - this._warn[i]) > 0.02 || (a === 0) !== (this._warn[i] === 0)) { this._warn[i] = a; map.setFeatureState({ source: `${P}-w`, id: i }, { a }) }
    })
    this._water(false, outside)
    const next = this._drawNext(outside)
    this._drawQuiet(); this._drawRising(outside)
    this._bars(false)
    // Set only when the warnings are older than the river levels (their source could not be reached).
    const m = field.meta, warnAt = m.fetched_ms - m.warnings_ms > 60000 ? m.warnings_ms : null
    floodSnap.set({ t, counts, near, next, warnings, warnAt, outside })
    followPopup(field, t)
  }

  /** River level → water edge, only for rivers on screen. */
  /** The land a forecast flood would add, striped in red and slowly pulsing: between the water now and the forecast edge. */
  _coming(z, fc, level) {
    const at = fc ? Math.min(fc.v, z.hi) : 0, from = level == null ? z.normal : Math.max(level, z.normal), key = fc && at > from ? `${at}|${(Math.round(from * 5) / 5).toFixed(1)}` : ''
    if (z.comingShown === key || (key && !this._read(z))) return
    z.comingShown = key
    this.map.getSource(`${P}-coming-${z.id}`)?.setData({ type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: key ? this._landAt(z, at, from) : [] } })
    this._pulse()
  }
  /** One slow breath in, one out, eased by the map itself. Still for people who ask their device for less motion. */
  _pulse() {
    if (this._pulseTimer) return
    const beat = () => {
      const on = this.visible && !this._gone ? this.field.zones.filter((z) => this._loaded.has(z.id) && z.comingShown) : []
      if (!on.length) { this._pulseTimer = null; return }
      this._up = !this._up
      for (const z of on) { this.map.setPaintProperty(`${P}-coming-${z.id}`, 'fill-opacity', this._up || CALM ? 1 : 0.35); this.map.setPaintProperty(`${P}-coming-${z.id}-tint`, 'fill-opacity', this._up || CALM ? 0.34 : 0.1) }
      this._pulseTimer = CALM ? null : setTimeout(beat, PULSE_MS)
    }
    this._pulseTimer = setTimeout(beat, 50)
  }
  _water(moved, outside = false) {
    const { map, field, t } = this
    if (!this.visible || !field.zones.length || map.getZoom() < WATER_MINZOOM - 0.1) return
    const b = map.getBounds(), off = []
    for (const z of field.zones) {
      const [nw, , se] = z.coords, g = z.gauge
      if (se[0] < b.getWest() || nw[0] > b.getEast() || nw[1] < b.getSouth() || se[1] > b.getNorth()) { if (this._loaded.has(z.id)) off.push(z); continue }
      const v = outside ? null : levelAt(g, t, field.t0, field.hours), fc = outside ? null : forecastOf(g, t, field.t0, field.hours)
      const level = v == null ? null : Math.min(v, z.hi) // never past the highest level NOAA mapped
      // Highlighted only from NOAA's action level up (Josh 2026-12-28), easing in just above it so it does not blink on.
      const th = g.th[0], from = g.ac != null && g.ac < th ? g.ac : th
      const alert = v == null || v < from ? 0 : clamp(0.25 + (v - from) / Math.max(0.3, 0.15 * (th - from)))
      z.alert = alert; z.fcNow = fc; z.levelNow = level
      if (!this._loaded.has(z.id)) { if (!alert && !fc) continue; this._need(z) }
      const key = `${level}|${fc?.v}|${(fc || (v != null && v >= th0(g))) && !z.px ? 'wait' : ''}`
      if (moved && this._lv.get(z.id) === key) continue
      this._lv.set(z.id, key)
      // From the river at its normal width, pale, to full strength at flood level.
      const close = level == null ? 0 : clamp((level - z.normal) / (th - z.normal))
      const id = `${P}-water-${z.id}`, rid = `${P}-risk-${z.id}`
      const ramp = !alert ? null : waterRamp(z, level, 0.5 + 0.3 * clamp((v - th) / 0.35), stageColor(g, v))
      if (ramp) map.setPaintProperty(id, 'raster-color', ramp)
      map.setPaintProperty(id, 'raster-opacity', ['interpolate', ['linear'], ['zoom'], WATER_MINZOOM, 0, WATER_MINZOOM + 1, alert])
      // The edge. Solid: the water now, in the color of the flooding. Yellow dots: the land that goes under at flood level. Red dashes:
      // where NOAA forecasts the water to reach, with the land it would add striped in red (Josh 2026-12-28).
      const l = v == null ? 0 : floodLevel(g, v)
      this._line(z, fc, level, l); this._coming(z, fc, level)
      const c = fc ? WARN_COLOR : l ? col(l) : NEAR_COLOR
      map.setPaintProperty(rid, 'line-opacity', fc ? 0.95 : +alert.toFixed(3)); map.setPaintProperty(rid, 'line-color', c); map.setPaintProperty(`${rid}-glow`, 'line-color', c)
      map.setPaintProperty(`${rid}-glow`, 'line-opacity', fc ? 0.5 : +(alert * (0.2 + 0.3 * close)).toFixed(3))
      const dash = fc ? DASHES : l ? SOLID : DOTS
      if (z.dash !== dash) { z.dash = dash; map.setPaintProperty(rid, 'line-dasharray', dash) }
    }
    for (const z of off.slice(3)) this._drop(z) // a few stay, for a small pan back
  }

  /** The picture's numbers, read once; false until they are in. */
  _read(z) {
    if (z.px === undefined) {
      z.px = null
      const im = new Image(); im.crossOrigin = 'anonymous'
      im.onload = () => {
        const c = document.createElement('canvas'); c.width = im.width; c.height = im.height
        const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0)
        const d = x.getImageData(0, 0, im.width, im.height).data, r = new Uint8Array(im.width * im.height)
        for (let i = 0; i < r.length; i++) r[i] = d[i * 4]
        if (!this._loaded.has(z.id)) { z.px = undefined; return }
        z.px = { r, w: im.width, h: im.height }; if (this.visible) this._water(true)
      }
      im.src = z.url
    }
    return !!z.px
  }

  /** How high the river must be to wet a spot; the picture is read once, on the first question. */
  _wetAt(z, lng, lat) {
    const [nw, , se] = z.coords
    if (lng < nw[0] || lng > se[0] || lat > nw[1] || lat < se[1] || !this._read(z)) return null
    const m = (y) => Math.log(Math.tan(Math.PI / 4 + (y * Math.PI) / 360))
    const i = Math.min(z.px.w - 1, Math.floor(((lng - nw[0]) / (se[0] - nw[0])) * z.px.w)), j = Math.min(z.px.h - 1, Math.floor(((m(nw[1]) - m(lat)) / (m(nw[1]) - m(se[1]))) * z.px.h))
    return z.base + (z.px.r[j * z.px.w + i] / 255) * z.span
  }

  /** What is under the pointer: a gauge first, then drawn water, then a warning area. */
  nearest(x, y, tol = 14) {
    const { map, field, t } = this
    if (!this.visible || !map.getLayer(L.dot)) return null
    const hits = map.queryRenderedFeatures([[x - tol, y - tol], [x + tol, y + tol]], { layers: [L.dot, L.zone, L.quiet, L.quietNear, L.near].filter((id) => map.getLayer(id)) })
    let best = null, bd = Infinity
    for (const h of hits) {
      const at = h.source === `${P}-g` ? h.id : h.source === `${P}-n` ? h.properties.i : -1, own = at >= 0, g = own ? field.gauges[at] : field.quiet.get(h.properties.id)
      if (!g || (own && map.getZoom() < 7 && !(this._sev[at] > 0.3 || this._near[at] > 0.3))) continue
      const p = map.project([g.lng, g.lat]), d = (p.x - x) ** 2 + (p.y - y) ** 2
      if (d < bd) { bd = d; best = g }
    }
    if (best) return { kind: 'gauge', gauge: best, field, t }
    if (map.getZoom() >= WATER_MINZOOM) {
      const ll = map.unproject([x, y])
      for (const z of field.zones) {
        const level = z.levelNow
        if (level == null || !z.alert || !this._loaded.has(z.id)) continue
        const wetAt = this._wetAt(z, ll.lng, ll.lat)
        if (wetAt != null && wetAt <= level) return { kind: 'water', zone: z, wetAt, field, t }
      }
    }
    const land = map.getZoom() >= WATER_MINZOOM ? field.zones.filter((z) => z.fcNow && z.comingShown).map((z) => `${P}-coming-${z.id}-tint`).filter((id) => map.getLayer(id)) : []
    const dry = land.length ? map.queryRenderedFeatures([x, y], { layers: land })[0] : null
    if (dry) { const zone = field.zones.find((z) => dry.layer.id === `${P}-coming-${z.id}-tint`); return { kind: 'forecast', fc: zone.fcNow, zone, field, t } }
    const edges = map.getZoom() >= WATER_MINZOOM ? field.zones.map((z) => `${P}-risk-${z.id}`).filter((id) => map.getLayer(id) && map.getPaintProperty(id, 'line-opacity') > 0.05) : []
    const edge = edges.length && map.queryRenderedFeatures([[x - 7, y - 7], [x + 7, y + 7]], { layers: edges })[0]
    if (edge) { const zone = field.zones.find((z) => edge.layer.id.endsWith(z.id)); return { kind: zone.fcNow ? 'forecast' : 'risk', fc: zone.fcNow, zone, field, t } }
    for (const h of map.queryRenderedFeatures([x, y], { layers: [L.warnFill] })) if (this._warn[h.id] > 0.1) return { kind: 'warning', warning: field.warnings[h.id], field, t }
    return null
  }

  hoverAt(x, y) {
    const ev = this.nearest(x, y, 10)
    if (!ev) return null
    const p = floodPopup(ev)
    return { lines: [p.head, p.big, p.alt, p.next].filter(Boolean), color: ev.kind === 'gauge' ? (isNear(ev.gauge, p.v) ? NEAR_COLOR : gaugeColor(ev.gauge, p.v)) : ev.kind === 'warning' || ev.kind === 'forecast' ? WARN_COLOR : p.color || '#5ff0ff' }
  }

  destroy() {
    const { map } = this
    clearTimeout(this._barTimer); clearTimeout(this._readTimer); clearTimeout(this._topTimer); clearTimeout(this._pulseTimer); this._gone = true
    this.wash?.use(false)
    map.off('styledata', this._onStyleData)
    if (this.wash && map.getLayer(this.wash.id)) map.removeLayer(this.wash.id)
    map.off('style.load', this._onStyle); map.off('moveend', this._onMove); map.off('zoom', this._onZoom)
    try {
      for (const z of this.field.zones) if (this._loaded.has(z.id)) this._drop(z)
      for (const id of this._ids()) if (map.getLayer(id)) map.removeLayer(id)
      for (const id of [`${P}-w`, `${P}-g`, `${P}-q`, `${P}-b`, `${P}-n`, `${P}-k`, `${P}-f`, `${P}-u`, `${P}-t`]) if (map.getSource(id)) map.removeSource(id)
    } catch { /* map already gone */ }
  }
}
