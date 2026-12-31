/**
 * /inmotion: Precipitation, Rainfall total and Soil wetness on the map together (Josh, 2026-12-30). Every other color layer still
 * takes the map alone. One of the three owns the clock (the first of WET_MIX that is on) and is drawn by SystemsApp as always;
 * WetMix draws the others and moves them with that clock. Bottom to top: soil color, rain total color, falling rain, US radar,
 * rain total outlines and raindrops, then Flooding. The total is always drawn in bands (RainLines; Josh, 2026-12-30), which the soil can show through.
 */
import { contours } from 'd3-contour'
import { TapeField } from './tape.js'
import { bridge } from './rainGaps.js'
import { runWhileAwake } from './activity.js'

export const WET_MIX = ['wetrain', 'soilwet', 'rain'] // who owns the clock, first wins: the longest and freshest tape
export const inWetMix = (id) => WET_MIX.includes(id)

const DAY = 8.64e7
const day = (ms) => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) // as on the bar
const clock = (ms) => new Date(ms).toLocaleString('en-US', { hour: 'numeric' })

// ---- soil: how much wetter or drier than a day before ------------------------------------------------------------------------

/** A soil tape's frames minus the same hour one day earlier, in points of "% full". Same grid, so everything draws it as usual. */
class ChangeTape extends TapeField {
  constructor(base, pairs) {
    super({ ...base.index, kind: 'soil-change-tape', qscale: 1, offset: -128, nodata0: true, frames: pairs.map((p) => base.index.frames[p.now]) }, '')
    this.base = base
    this.pairs = pairs
  }

  ensureFrame(i) {
    if (this._bytes.has(i)) return Promise.resolve(this._bytes.get(i))
    if (this._pending.has(i)) return this._pending.get(i)
    const { now, before } = this.pairs[i]
    const p = Promise.all([this.base.ensureFrame(now), this.base.ensureFrame(before)]).then(([a, b]) => {
      const out = new Uint8Array(a.length), q = this.base.meta.scale
      for (let k = 0; k < out.length; k++) if (a[k] && b[k]) out[k] = Math.max(1, Math.min(255, Math.round((a[k] - b[k]) / q) + 128))
      this._bytes.set(i, out)
      return out
    }).finally(() => this._pending.delete(i))
    this._pending.set(i, p)
    return p
  }
}

const changeTapes = new WeakMap()
/** The daily-change tape for a soil tape, built once. Null when no frame has a partner a day earlier. */
export function changeTape(base) {
  if (!base) return null
  if (!changeTapes.has(base)) {
    const at = new Map(base.frames.map((f, i) => [f.valid_ms, i]))
    const pairs = base.frames.map((f, i) => ({ now: i, before: at.get(f.valid_ms - DAY) })).filter((p) => p.before != null)
    changeTapes.set(base, pairs.length ? new ChangeTape(base, pairs) : null)
  }
  return changeTapes.get(base)
}

// ---- rain totals in bands, with raindrops ---------------------------------------------------------------------------------

/**
 * The falling drops (Josh, 2026-12-30), drawn 15 times a second on one canvas that the map lays over the view. Decoration: the
 * outlines and the depth of blue carry the numbers. Still for viewers who ask for less motion, and while the page idles.
 *
 * Not a Mapbox fill pattern: the map stores another copy of an animated pattern with every new set of shapes, and once those reach
 * 256 MB (a few minutes of replay) it throws out its oldest small pictures, which turns the city dots into black squares.
 */
const TILE = 128 // drawn at half that size
const DROPS_ID = 'ea-rainline-drops'
const SHARP = 1.25, LONGEST = 1600 // canvas pixels per screen pixel, and its longest side
const LOOP_MS = 2600
// One tile per band, and an inner band holds the outer ones' drops too, so the rain thickens at every line: 3 drops a tile past
// 1 inch, 9 past 2, 21 past 4, up to 135 past 16, each band's own longer, wider and faster (falls = tile heights per loop).
const BANDS = [
  { inches: 1, drops: 3, len: 11, width: 2.6, falls: 1 },
  { inches: 2, drops: 6, len: 14, width: 2.8, falls: 2 },
  { inches: 4, drops: 12, len: 17, width: 3, falls: 2 },
  { inches: 6, drops: 18, len: 20, width: 3.2, falls: 3 },
  { inches: 8, drops: 26, len: 23, width: 3.4, falls: 3 },
  { inches: 12, drops: 32, len: 26, width: 3.6, falls: 4 },
  { inches: 16, drops: 38, len: 30, width: 3.8, falls: 4 },
].map((b, k) => ({
  ...b,
  // Evenly scattered without a visible grid (the plastic-number sequence), started elsewhere for each band.
  at: Array.from({ length: b.drops }, (_, n) => [((0.13 + k * 0.29 + n * 0.7548777) % 1) * TILE, ((0.41 + k * 0.17 + n * 0.5698403) % 1) * TILE]),
}))

const mercX = (lng) => (lng + 180) / 360
const mercY = (lat) => (1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2
const latOf = (y) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI

class Drops {
  constructor(map, tape, opacity) {
    this.map = map
    this.tape = tape
    this.opacity = opacity
    this.shapes = []
    this.canvas = document.createElement('canvas')
    this.canvas.width = this.canvas.height = 2
    this.ctx = this.canvas.getContext('2d')
    this.tiles = BANDS.map(() => { const c = document.createElement('canvas'); c.width = c.height = TILE; const x = c.getContext('2d'); x.lineCap = 'round'; return x })
    this._onMove = () => this.place()
    map.on('moveend', this._onMove)
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    this._stop = still ? () => {} : runWhileAwake((now) => {
      if (!this.on || document.hidden || now - (this.at || 0) < 66) return
      this.at = now
      this.draw((now % LOOP_MS) / LOOP_MS)
    })
  }

  add(visibility) {
    if (!this.map.getSource(DROPS_ID)) this.map.addSource(DROPS_ID, { type: 'canvas', canvas: this.canvas, animate: false, coordinates: this.corners || [[-1, 1], [1, 1], [1, -1], [-1, -1]] })
    this.map.addLayer({ id: DROPS_ID, type: 'raster', source: DROPS_ID, layout: { visibility }, paint: { 'raster-opacity': this.opacity, 'raster-opacity-transition': { duration: 0 }, 'raster-fade-duration': 0 } })
    this.place()
  }

  /** New outlines, as [{ inches, rings }] in longitude and latitude. */
  setShapes(shapes) {
    this.shapes = shapes
    this._paths()
    this.draw(this.phase || 0)
  }

  // Fit the canvas to the view, and a little around it, inside the area the radar covers.
  place() {
    const b = this.map.getBounds(), { nLon, nLat, lon0, dLon, lat0, dLat } = this.tape.meta
    const px = (b.getEast() - b.getWest()) * 0.12, py = (b.getNorth() - b.getSouth()) * 0.12
    const w = Math.max(b.getWest() - px, lon0), e = Math.min(b.getEast() + px, lon0 + nLon * dLon)
    const n = Math.min(b.getNorth() + py, lat0), s = Math.max(b.getSouth() - py, lat0 + nLat * dLat)
    this.box = null
    if (e <= w || n <= s) return
    const x0 = mercX(w), y0 = mercY(n), dx = mercX(e) - x0, dy = mercY(s) - y0
    const world = 512 * 2 ** this.map.getZoom() // screen pixels around the whole map
    const k = Math.min(SHARP, LONGEST / (Math.max(dx, dy) * world)) // canvas pixels per screen pixel
    this.box = { x0, y0, k, scale: world * k }
    this.canvas.width = Math.max(2, Math.round(dx * world * k))
    this.canvas.height = Math.max(2, Math.round(dy * world * k))
    this.corners = [[w, latOf(y0)], [e, latOf(y0)], [e, latOf(y0 + dy)], [w, latOf(y0 + dy)]]
    this.map.getSource(DROPS_ID)?.setCoordinates(this.corners)
    this._paths()
    this.draw(this.phase || 0)
  }

  _paths() {
    if (!this.box) return
    const { x0, y0, scale } = this.box
    this.paths = BANDS.map((band) => {
      const path = new Path2D()
      for (const ring of this.shapes.find((sh) => sh.inches === band.inches)?.rings || []) {
        ring.forEach(([lng, lat], n) => { const x = (mercX(lng) - x0) * scale, y = (mercY(lat) - y0) * scale; if (n) path.lineTo(x, y); else path.moveTo(x, y) })
        path.closePath()
      }
      return path
    })
  }

  draw(phase) {
    this.phase = phase
    if (!this.box || !this.paths) return
    const { ctx, canvas } = this, { x0, y0, k, scale } = this.box, size = (TILE * k) / 2
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    // Tiles are pinned to the ground, so moving the map doesn't shuffle the drops.
    const pin = new DOMMatrix([k / 2, 0, 0, k / 2, -((x0 * scale) % size), -((y0 * scale) % size)])
    BANDS.forEach((band, n) => {
      if (!this.shapes.some((sh) => sh.inches === band.inches && sh.rings.length)) return
      const fill = ctx.createPattern(this._tile(this.tiles[n], band, phase), 'repeat')
      fill.setTransform(pin)
      ctx.fillStyle = fill
      ctx.fill(this.paths[n], 'evenodd')
    })
    try {
      const src = this.map.getSource(DROPS_ID)
      if (!src?.play) return
      src.play(); src.pause() // copies the canvas to the map once
      // The globe keeps a painted copy of the ground, and a new picture alone doesn't refresh it; a paint change does.
      this.odd = !this.odd
      this.map.setPaintProperty(DROPS_ID, 'raster-opacity', this.opacity - (this.odd ? 0.004 : 0))
    } catch { /* style mid-swap */ }
  }

  _tile(ctx, b, phase) {
    ctx.clearRect(0, 0, TILE, TILE)
    ctx.lineWidth = b.width
    for (const [x, y0] of b.at) {
      const y = (y0 + phase * b.falls * TILE) % TILE
      for (const y1 of [y, y - TILE]) { // and its copy across the seam
        const g = ctx.createLinearGradient(x, y1, x, y1 + b.len)
        g.addColorStop(0, 'rgba(225,243,255,0)'); g.addColorStop(1, 'rgba(225,243,255,0.95)')
        ctx.strokeStyle = g
        ctx.beginPath(); ctx.moveTo(x, y1); ctx.lineTo(x, y1 + b.len); ctx.stroke()
      }
    }
    return ctx.canvas
  }

  destroy() {
    this._stop()
    this.map.off('moveend', this._onMove)
    try { if (this.map.getSource(DROPS_ID)) this.map.removeSource(DROPS_ID) } catch { /* style gone */ }
  }
}

/** Inches, and how wide each line is drawn. */
export const RAIN_LINES = [[1, 0.7], [2, 0.8], [4, 1], [6, 1.1], [8, 1.3], [12, 1.6], [16, 1.9]].map(([inches, width]) => ({ inches, width }))
export const RAIN_FILL = 0.17 // opacity each band adds
export const RAIN_LINE_COLORS = { line: '#ffffff', edge: '#0b3fd6', fill: '#7cc4ff' }
// Zoomed out, shapes come from the grid averaged to about 5 miles (a line around every shower would hide the soil). Zoomed in, from
// every cell in view, unsmoothed, so a shape always agrees with the number under the pointer.
const WIDE_CELL = 2, FULL_ZOOM = 5.5
const LINE_IDS = ['ea-rainline-fill', DROPS_ID, 'ea-rainline-edge', 'ea-rainline', 'ea-rainline-label', 'ea-rainline-gap', 'ea-rainline-gap-edge']

export class RainLines {
  constructor(map, tape) {
    this.map = map
    this.tape = tape
    this.drops = new Drops(map, tape, 0.95)
    this.drops.on = true
    this.visible = true
    this._grids = new Map()
    this._data = { type: 'FeatureCollection', features: [] }
    this._onStyle = () => this._add()
    map.on('style.load', this._onStyle)
    this._onMove = () => this.tick()
    map.on('moveend', this._onMove)
    this._add()
    this.tick()
  }

  _add() {
    const { map } = this, id = 'ea-rainline'
    try {
      if (!map.getSource(id)) map.addSource(id, { type: 'geojson', data: this._data })
      if (map.getLayer(DROPS_ID)) return
      const width = (extra) => ['match', ['get', 'inches'], ...RAIN_LINES.flatMap((l) => [l.inches, l.width + extra]), 1.2 + extra]
      const visibility = this.visible ? 'visible' : 'none', round = { 'line-join': 'round', 'line-cap': 'round', visibility }
      // Each line's area holds the areas inside it, so the blue deepens with every line crossed.
      map.addLayer({ id: 'ea-rainline-fill', type: 'fill', source: id, filter: ['!', ['has', 'gap']], layout: { visibility }, paint: { 'fill-color': RAIN_LINE_COLORS.fill, 'fill-opacity': RAIN_FILL, 'fill-antialias': false } })
      this.drops.add(visibility)
      map.addLayer({ id: 'ea-rainline-edge', type: 'line', source: id, filter: ['!', ['has', 'gap']], layout: round, paint: { 'line-color': RAIN_LINE_COLORS.edge, 'line-width': width(1.8), 'line-opacity': 0.6 } })
      map.addLayer({ id, type: 'line', source: id, filter: ['!', ['has', 'gap']], layout: round, paint: { 'line-color': RAIN_LINE_COLORS.line, 'line-width': width(0), 'line-opacity': 0.8 } })
      map.addLayer({
        id: 'ea-rainline-label', type: 'symbol', source: id, filter: ['!', ['has', 'gap']],
        layout: { visibility, 'symbol-placement': 'line', 'symbol-spacing': 180, 'text-field': ['concat', ['to-string', ['get', 'inches']], '+ in'], 'text-size': 12, 'text-font': ['DIN Pro Bold', 'Arial Unicode MS Bold'], 'text-padding': 3 },
        paint: { 'text-color': '#ffffff', 'text-halo-color': RAIN_LINE_COLORS.edge, 'text-halo-width': 2 },
      })
      this._addGaps(id, visibility)
    } catch (err) { console.warn('[systems] rain outlines failed:', err) }
  }

  // Patches with no good reading: a plain gray cover, over the drops and the outlines carried across it.
  _addGaps(source, visibility) {
    const filter = ['==', ['get', 'gap'], true]
    this.map.addLayer({ id: 'ea-rainline-gap', type: 'fill', source, filter, layout: { visibility }, paint: { 'fill-color': '#4a5763', 'fill-opacity': 0.94 } })
    this.map.addLayer({ id: 'ea-rainline-gap-edge', type: 'line', source, filter, layout: { visibility }, paint: { 'line-color': '#c9d3dc', 'line-width': 1, 'line-dasharray': [3, 2] } })
  }

  // The part of the grid to draw from: all of it in wide cells, or the cells in view (and half a view around) at full detail.
  _window() {
    const { nLon, nLat, lon0, dLon, lat0, dLat } = this.tape.meta
    if (this.map.getZoom() < FULL_ZOOM) return { c: WIDE_CELL, x0: 0, y0: 0, W: Math.floor(nLon / WIDE_CELL), H: Math.floor(nLat / WIDE_CELL) }
    const b = this.map.getBounds(), at = (lng, lat) => [(lng - lon0) / dLon, (lat - lat0) / dLat]
    const [l, t] = at(b.getWest(), b.getNorth()), [r, d] = at(b.getEast(), b.getSouth())
    const w = this._win
    if (w?.c === 1 && w.z - this.map.getZoom() < 1 && Math.max(l, 0) >= w.x0 && Math.max(t, 0) >= w.y0 && Math.min(r, nLon) <= w.x0 + w.W && Math.min(d, nLat) <= w.y0 + w.H) return w
    const px = (r - l) / 2, py = (d - t) / 2, clamp = (v, n) => Math.max(0, Math.min(n, Math.round(v)))
    const x0 = clamp(l - px, nLon - 2), y0 = clamp(t - py, nLat - 2)
    return { c: 1, z: this.map.getZoom(), x0, y0, W: Math.max(2, clamp(r + px, nLon) - x0), H: Math.max(2, clamp(d + py, nLat) - y0) }
  }

  // One frame of that window, as the tape stores it (the square root of millimeters), which is also how the pointer reads it.
  _grid(i, { c, x0, y0, W, H }) {
    const key = [i, c, x0, y0, W, H].join()
    if (this._grids.has(key)) return this._grids.get(key)
    const { nLon, scale } = this.tape.meta, bytes = this.tape._bytes.get(i)
    let g = new Float32Array(W * H)
    const holes = new Set()
    for (const k of (this.tape.gaps.get(i) || []).flat()) {
      const x = Math.floor((k % nLon - x0) / c), y = Math.floor((Math.floor(k / nLon) - y0) / c)
      if (x >= 0 && y >= 0 && x < W && y < H) holes.add(y * W + x)
    }
    if (c === 1) {
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) g[y * W + x] = bytes[(y + y0) * nLon + x + x0] / scale
      bridge(g, W, H, holes)
    } else {
      for (let y = 0; y < H * c; y++) for (let x = 0; x < W * c; x++) g[((y / c) | 0) * W + ((x / c) | 0)] += (bytes[y * nLon + x] / scale) ** 2 / (c * c)
      bridge(g, W, H, holes)
      for (const step of [1, W]) {
        const f = g.slice()
        for (let k = step; k < g.length - step; k++) f[k] = (g[k - step] + 2 * g[k] + g[k + step]) / 4
        g = f
      }
      g = g.map(Math.sqrt)
    }
    g.holes = holes
    this._grids.set(key, g)
    if (this._grids.size > 12) this._grids.delete(this._grids.keys().next().value)
    return g
  }

  tick() {
    if (!this.visible || this._destroyed) return
    const { tape } = this, { i, j, mix } = tape.locate()
    if (!tape.hasFrame(i) || !tape.hasFrame(j)) {
      if (!this._wait) this._wait = tape.whenReady().catch(() => {}).then(() => { this._wait = null; if (tape.ready()) this.tick() })
      return
    }
    const m = Math.round(mix * 3) / 3, win = this._window(), key = [i, m.toFixed(2), win.c, win.x0, win.y0, win.W, win.H].join() // three shapes a step is smooth enough to follow
    if (key === this._key) return
    this._key = key
    this._win = win
    const { lon0, dLon, lat0, dLat } = tape.meta, { c, x0, y0, W, H } = win
    const a = this._grid(i, win), b = m > 0 ? this._grid(j, win) : null
    const v = b ? a.map((x, k) => x * (1 - m) + b[k] * m) : a
    // d3 puts cell 0's center at 0.5; in fine cells the center of wide cell 0 is (c - 1) / 2.
    const toLngLat = ([x, y]) => [+(lon0 + (x0 + x * c - 0.5) * dLon).toFixed(3), +(lat0 + (y0 + y * c - 0.5) * dLat).toFixed(3)]
    const least = c === 1 ? 4 : 7 // zoomed out, leave out specks
    this._data = {
      type: 'FeatureCollection',
      features: contours().size([W, H]).thresholds(RAIN_LINES.map((l) => Math.sqrt(l.inches * 25.4)))(v).map((shape, n) => ({
        type: 'Feature', properties: { inches: RAIN_LINES[n].inches },
        geometry: { type: 'MultiPolygon', coordinates: shape.coordinates.map((poly) => poly.filter((ring) => ring.length > least).map((ring) => ring.map(toLngLat))).filter((poly) => poly.length) },
      })),
    }
    this.drops.setShapes(this._data.features.map((f) => ({ inches: f.properties.inches, rings: f.geometry.coordinates.flat() })))
    const holes = new Set([...a.holes, ...(b?.holes || [])])
    if (holes.size) {
      const mask = new Float32Array(W * H)
      for (const k of holes) mask[k] = 1
      const [shape] = contours().size([W, H]).thresholds([0.35])(mask)
      this._data.features.push({ type: 'Feature', properties: { gap: true, inches: 0 }, geometry: { type: 'MultiPolygon', coordinates: shape.coordinates.map((poly) => poly.map((ring) => ring.map(toLngLat))) } })
    }
    this.map.getSource('ea-rainline')?.setData(this._data)
  }

  setVisible(on) {
    if (on === this.visible) return
    this.visible = on
    this.drops.on = on
    for (const id of LINE_IDS) if (this.map.getLayer(id)) this.map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none')
    if (on) this.tick()
  }

  destroy() {
    this._destroyed = true
    this.map.off('style.load', this._onStyle)
    this.map.off('moveend', this._onMove)
    try {
      for (const id of LINE_IDS) if (this.map.getLayer(id)) this.map.removeLayer(id)
      if (this.map.getSource('ea-rainline')) this.map.removeSource('ea-rainline')
    } catch { /* style gone */ }
    this.drops.destroy()
  }
}

// ---- the layers that follow the clock ----------------------------------------------------------------------------------------

const REDRAW_MS = 80 // a follower is redrawn 12 times a second at most: each redraw hands the map a whole picture
const RAIN_RATE = 3  // hours of replay a second while rain is falling on the map; 6 or 12 turns a storm into a flicker

export class WetMix {
  constructor(rc) {
    this.rc = rc
    this.items = new Map()
    this._rate = rc.rate
    this._off = rc.addFollower({
      prefetch: (t, n) => { for (const it of this.items.values()) if (it.covers(t)) it.tape.prefetch(t, it.id === 'rain' ? Math.max(n, 10) : n) },
      ready: (t) => [...this.items.values()].every((it) => !it.covers(t) || it.tape.ready(t)),
      apply: (t) => { for (const it of this.items.values()) this._move(it, t) },
      note: (t) => this.note(t),
    })
  }

  /** specs: [{ id, tape, key, make }]. Keeps what is already drawn and right, swaps the rest. */
  sync(specs, hidden) {
    for (const [id, it] of this.items) {
      const s = specs.find((x) => x.id === id)
      if (!s || s.key !== it.key || s.tape !== it.tape) { clearTimeout(it.timer); it.layer.destroy(); this.items.delete(id) }
    }
    for (const s of specs) {
      if (this.items.has(s.id)) continue
      // Falling rain is stored for 2 days: before that there is none to show. The others hold their newest frame to the end.
      const covers = (t) => t >= s.tape.start_ms && (s.id !== 'rain' || t <= s.tape.end_ms + 3 * 3.6e6)
      s.tape.setTime(this.rc.t)
      const it = { ...s, covers, yields: s.id === 'rain' && hidden, layer: s.make(s.tape), at: 0 }
      this.items.set(s.id, it)
      if (it.covers(this.rc.t)) it.tape.prefetch(this.rc.t, 4)
      this._move(it, this.rc.t)
    }
    this.rc.rate = this.items.has('rain') ? Math.min(this._rate, RAIN_RATE) : this._rate
    this.rc.setEndExtension(this.items.get('rain')?.tape.end_ms)
  }

  _move(it, t) {
    const show = it.covers(t) && !it.yields
    it.tape.setTime(t)
    if (show !== it.shown) { it.shown = show; it.layer.setVisible(show) }
    if (!show) return
    clearTimeout(it.timer)
    const wait = REDRAW_MS - (performance.now() - it.at)
    const draw = () => { it.at = performance.now(); it.layer.tick() }
    if (wait <= 0) draw(); else it.timer = setTimeout(draw, wait)
  }

  tapeOf(id) { return this.items.get(id)?.tape || null }
  has(id) { return this.items.has(id) }
  covers(id) { const it = this.items.get(id); return !!it && it.covers(this.rc.t) }

  /** The US radar steps in for falling rain: hide it outright, or only where the radar can see. */
  setYield(id, on) { const it = this.items.get(id); if (it) { it.yields = on; this._move(it, this.rc.t) } }
  setClip(id, fn) { this.items.get(id)?.layer.setClip?.(fn) }

  /** For the time bar: what on the map is not from the moment it names. */
  note(t) {
    const out = [], rain = this.items.get('rain'), soil = this.items.get('soilwet')
    if (rain && t < rain.tape.start_ms) out.push(`falling rain starts ${day(rain.tape.start_ms)}`)
    if (soil && t < soil.tape.start_ms) out.push(`daily change starts ${day(soil.tape.start_ms)}`)
    if (this.rc.layerId === 'wetrain' && t > this.rc.tape.end_ms + 6e4) out.push(`total to ${clock(this.rc.tape.end_ms)}`)
    const s = soil?.tape || (this.rc.layerId === 'soilwet' ? this.rc.tape : null)
    if (s && t > s.end_ms + 6e4) out.push(`soil to ${clock(s.end_ms)}`)
    return out.join(', ')
  }

  destroy() {
    this._off()
    for (const it of this.items.values()) { clearTimeout(it.timer); it.layer.destroy() }
    this.items.clear()
    this.rc.rate = this._rate
  }
}

/** Put the mix in its order, straight under Flooding (or under the place names). Touches the style only when it is out of order. */
export function stackWet(map, { soil, rain }) {
  let order
  try { order = (map.getStyle()?.layers || []).map((l) => l.id) } catch { return }
  const radar = order.filter((id) => id.startsWith('systems-rainRadar-') || id.startsWith('rainRadar-seam'))
  const want = [soil, rain, ...radar, ...LINE_IDS].filter((id) => id && order.includes(id))
  if (want.length < 2 && !order.includes('ea-flood-warn')) return
  const anchor = order.includes('ea-flood-warn') ? 'ea-flood-warn' : map.getStyle().layers.find((l) => l.type === 'symbol' && !LINE_IDS.includes(l.id))?.id
  const at = [...want, anchor].filter(Boolean).map((id) => order.indexOf(id))
  if (at.every((v, k) => !k || v > at[k - 1])) return
  for (const id of want) map.moveLayer(id, anchor)
}
