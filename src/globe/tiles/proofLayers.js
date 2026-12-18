/**
 * The tiled-Earth proof: sharp imagery plus one sample layer of three kinds, switched on from the address.
 *
 *   ?earth=tiles                       the tiled Earth (NASA imagery, sharper as you zoom)
 *   ?earth=mapbox[&style=dark]         the same, painted by a hidden Mapbox map in the websites' own style, to street level
 *   &layers=sst,tracks,seafloor        any of: sea temperature wash, one month of US ship tracks, seafloor depth
 *
 * This exists to measure the approach in a headset before the real build (Josh, 2026-12-10). It reads the same
 * public files and tile endpoints the live sites use; it bakes and writes nothing.
 *
 *   sst        /inmotion's "Sea temperature" layer: the same baked grid and color ramp (src/systems/layerDefs.js),
 *              sampled live in the tile shader. The newest day only; no playback yet.
 *   tracks     /ships' US-wide ship tracks for the newest month, the same tiles (/api/ship-tracks?r=us), stroked
 *              onto each tile image in /ships' track color.
 *   seafloor   the shared seafloor depth and shading tiles (/api/seafloor-tiles), decoded and colored per tile with
 *              the depth ramp from src/lib/seafloor.js.
 */
import * as THREE from 'three'
import { createLayerPlayer } from './layerPlayer.js'
import { createGroundLayers } from './groundLayers.js'
import { createRiderLayers } from './riderLayers.js'
import { createReadout } from './readout.js'
import { createFlowLayers } from './flowLayers.js'
import { createPointLayers } from './pointLayers.js'
import { TileEarth, TILE_TEX } from './TileEarth.js'
import { readLines } from './mvt.js'

const HEADSET = /OculusBrowser|Quest|Pico/i.test(typeof navigator === 'undefined' ? '' : navigator.userAgent)
const BLOB = import.meta.env.VITE_BLOB_PUBLIC_BASE || 'https://fxj3imydg9misw9w.public.blob.vercel-storage.com'

// ─── Loading tile images ─────────────────────────────────────────────────────
const bitmaps = new Map()            // url → Promise<ImageBitmap | null>, a small cache (overzoomed tiles share a parent image)
function bitmap(url) {
  let p = bitmaps.get(url)
  if (!p) {
    p = fetch(url).then((r) => (r.ok && r.status !== 204 ? r.blob() : null)).then((b) => (b && b.size ? createImageBitmap(b) : null)).catch(() => null)
    bitmaps.set(url, p)
    if (bitmaps.size > 160) { const first = bitmaps.keys().next().value; bitmaps.delete(first) }
  }
  return p
}
/** A source's image for a tile and where the tile sits in it: cut from the source's deepest tile when the tile is finer than the source goes. */
async function sourceFor(urlFor, maxZ, tile) {
  const dz = Math.max(0, tile.z - maxZ), f = 2 ** dz
  const sx = tile.x >> dz, sy = tile.y >> dz
  const img = await bitmap(urlFor(tile.z - dz, sx, sy))
  if (!img) return null
  const w = img.width / f
  return { img, x: (tile.x - sx * f) * w, y: (tile.y - sy * f) * w, w }
}
/** Draw it. Nothing waits in here, so several tiles loading at once can share one scratch canvas. */
function drawSource(ctx, src, size, smooth = true) {
  ctx.imageSmoothingEnabled = smooth
  ctx.drawImage(src.img, src.x, src.y, src.w, src.w, 0, 0, size, size)
}
async function drawFrom(ctx, urlFor, maxZ, tile, size) {
  const src = await sourceFor(urlFor, maxZ, tile)
  if (src) drawSource(ctx, src, size)
  return !!src
}

// ─── Imagery: NASA Blue Marble, as tiles ─────────────────────────────────────
export const IMAGERY = {
  maxZoom: 8,
  url: (z, x, y) => `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/2004-08-01/GoogleMapsCompatible_Level8/${z}/${y}/${x}.jpeg`,
  credit: { text: 'NASA Blue Marble, served by NASA GIBS', url: 'https://www.earthdata.nasa.gov/engage/open-data-services-software/earthdata-developer-portal/gibs-api' },
}
const paintImagery = (ctx, tile, size) => drawFrom(ctx, IMAGERY.url, IMAGERY.maxZoom, tile, size)

// ─── Imagery painted by a hidden Mapbox map ──────────────────────────────────
// A test of matching the websites exactly (Josh, 10 Dec 2026): the same Mapbox map engine and style the sites use,
// kept off screen at one tile's size. For each tile it is moved to that tile and, once it has finished drawing,
// its picture is copied in. One map, one tile at a time. It counts as one Mapbox map load, like opening a site.
const MAPBOX_STYLES = { satellite: 'mapbox://styles/mapbox/satellite-streets-v12', dark: 'mapbox://styles/mapbox/dark-v11',
  light: 'mapbox://styles/mapbox/light-v11', streets: 'mapbox://styles/mapbox/streets-v12' }
const MAPBOX_CREDIT = { text: '© Mapbox © OpenStreetMap', url: 'https://www.mapbox.com/about/maps/' }
function mapboxPainter(styleId) {
  // The map draws a block of 4 by 4 tiles at a time (1,024 pixels square) and each tile is cut from it: one wait
  // for the map serves 16 tiles, and neighbors are instant.
  const TILE = 256, ACROSS = 4, SIZE = TILE * ACROSS
  const CUT = TILE_TEX, SHOT = CUT * ACROSS          // a block is copied at the tiles' own size (the map draws two pixels to a point on a sharp display)
  let map = null, holder = null, lastRender = 0, busy = false
  let gone = false                   // disposed: add nothing more to the map
  let whole = false                  // the map is lent out to draw one whole view (the VR map screen); no tiles meanwhile
  const stats = { blocks: 0, ms: 0, timeouts: 0, pumps: 0, stage: 'starting', error: '' }
  const ready = (async () => {
    const mapboxgl = (await import('mapbox-gl')).default
    mapboxgl.accessToken = import.meta.env.VITE_MAPBOX_TOKEN
    const el = document.createElement('div')
    el.setAttribute('aria-hidden', 'true')
    el.style.cssText = `position:fixed;left:-${SIZE * 2}px;top:0;width:${SIZE}px;height:${SIZE}px;pointer-events:none;`
    document.body.appendChild(el)
    holder = el
    map = new mapboxgl.Map({ container: el, style: MAPBOX_STYLES[styleId] || MAPBOX_STYLES.satellite, projection: 'mercator', center: [0, 0], zoom: 1,
      interactive: false, attributionControl: false, preserveDrawingBuffer: true, fadeDuration: 0, trackResize: false })
    map.on('render', () => { lastRender = performance.now() })
    const seen = (e) => { lastData = performance.now(); if (e?.source?.type === 'raster' && e.sourceId) rasters.add(e.sourceId) }
    map.on('sourcedata', seen); map.on('sourcedataloading', seen)
    // lent out as one whole view (the curved screen): a website's pins are chosen for each view, as on its own page
    map.on('moveend', () => { if (whole) for (const pk of packs.values()) pk.ctl?.thin?.() })
    map.on('error', (e) => { stats.error = String(e?.error?.message || e?.error || 'map error').slice(0, 40) })
    map.on('webglcontextlost', () => { stats.error = 'graphics context lost' })
    stats.stage = 'loading style'
    await new Promise((res) => map.once('load', res))
    baseSources = Object.keys(map.getStyle()?.sources || {})
    stats.stage = 'ready'
    return el
  })()
  ready.catch((e) => { stats.stage = 'failed'; stats.error = String(e?.message || e).slice(0, 40) })
  // Drawn and at rest: the map's own 'idle', or, for a map that never rests (a website's animated layers keep it
  // repainting), everything loaded on two looks in a row.
  const settled = (key) => new Promise((res) => {
    let done = false, calm = 0
    const end = (isLate) => {
      if (done) return
      done = true; clearTimeout(t); clearInterval(look)
      if (isLate) {
        stats.timeouts++
        // drawn before its photos arrived: once they have had time to, forget the block and have the tiles painted again
        if (key && packs.size && (late.get(key) || 0) < 2) {
          late.set(key, (late.get(key) || 0) + 1)
          clearTimeout(lateTimer)
          lateTimer = setTimeout(() => { let any = false; for (const k of late.keys()) if (blocks.delete(k)) any = true; if (any && !gone) paint.onStale?.() }, 5000)
        }
      }
      res()
    }
    const t = setTimeout(() => end(true), 6000)
    const t0 = performance.now()
    const look = setInterval(() => {
      if (!packs.size) return
      if (lastRender <= t0) { calm = 0; return }             // not drawn at this place yet: nothing on the canvas is this block
      calm = map.loaded() && map.areTilesLoaded() ? calm + 1 : 0
      // everything in; or the map's own photos and labels are in and nothing has arrived or been asked for in a
      // second (a website's source with no tile here never reports loaded)
      const quiet = performance.now() - Math.max(t0, lastData, lastRenderAsk) > 1000 && baseSources.every((id) => map.isSourceLoaded(id)) && [...rasters].every((id) => !map.getSource(id) || map.isSourceLoaded(id))
      if (calm >= 2 || quiet) end(false)
    }, 120)
    map.once('idle', () => end(false))
  })
  const packs = new Map()           // pack key → { ctl, off: Set, adding: Promise }
  const asks = []                   // readings asked for by a click, each a promise; tile drawing waits for them
  let active = Promise.resolve()    // the block being drawn now
  const rasters = new Set()         // every photo and tint source seen (aerials, seafloor): a tile waits for them
  let baseSources = []              // the base map's own sources (its photos and labels)
  let lastRenderAsk = 0
  let lastData = 0                  // when the map last asked for or received data
  let cutNow = null                 // ends the wait of the block being drawn, for a reading
  const late = new Map()            // block key → times it was copied before everything had loaded (a website's slow photo tiles)
  let lateTimer = 0
  const blocks = new Map()          // "z/bx/by" → Promise<ImageBitmap | null>, most recently used last
  let chain = Promise.resolve()
  function block(z, bx, by) {
    const key = `${z}/${bx}/${by}`
    if (whole) return Promise.resolve(null)
    let p = blocks.get(key)
    if (p) { blocks.delete(key); blocks.set(key, p); return p }
    p = (chain = chain.then(async () => {
      await ready
      while (asks.length) await asks[0]                                 // a click's reading goes ahead of the tiles still waiting
      if (whole) { blocks.delete(key); return null }
      let done; active = new Promise((r) => { done = r })
      try {
      const t0 = performance.now(), n = 2 ** z / ACROSS                 // blocks across the world at this level
      const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (by + 0.5)) / n))) * 180) / Math.PI
      busy = true; stats.stage = 'drawing'
      // tiles of 256 pixels at level z are Mapbox zoom z-1, so the 1,024-pixel view is exactly this block
      map.jumpTo({ center: [((bx + 0.5) / n) * 360 - 180, lat], zoom: z - 1, bearing: 0, pitch: 0 })
      for (const pk of packs.values()) pk.ctl?.thin?.()                  // a website's pins are chosen for the zoom in view, as on its own page
      const cut = await Promise.race([settled(key).then(() => false), new Promise((r) => { cutNow = () => r(true) })])
      cutNow = null
      if (cut) { busy = false; blocks.delete(key); return null }        // a click's reading took the map: this block is drawn again when next asked for
      busy = false; stats.stage = 'copying'
      if (whole) { blocks.delete(key); return null }                    // the map was lent out while this waited
      const image = await createImageBitmap(map.getCanvas(), { resizeWidth: SHOT, resizeHeight: SHOT })
      stats.blocks++; stats.ms += performance.now() - t0; stats.stage = 'ready'
      return image
      } finally { done() }
    }).catch((e) => { busy = false; stats.error = String(e?.message || e).slice(0, 40); return null }))
    blocks.set(key, p)
    if (blocks.size > (HEADSET ? 6 : 14)) { const [old, gone] = blocks.entries().next().value; blocks.delete(old); gone.then((img) => img?.close()) }
    return p
  }
  const paint = async (ctx, tile, size) => {
    const image = await block(tile.z, Math.floor(tile.x / ACROSS), Math.floor(tile.y / ACROSS))
    if (!image) throw new Error('map tile not painted')
    try { ctx.drawImage(image, (tile.x % ACROSS) * CUT, (tile.y % ACROSS) * CUT, CUT, CUT, 0, 0, size, size) } catch { throw new Error('map tile released') }
  }
  // In a headset the page's own animation clock stops while VR is showing, and the map draws on that clock.
  // So while a block is waiting, the viewer's frame loop draws the map by hand.
  // Mapbox also hands a new source its settings on that clock, so a layer switched on in VR never loaded and the
  // map never settled again: every block then waited the full settle time. While the clock is stopped, the frame
  // loop runs what is waiting on it (at most ten times a second). With the clock running this does nothing.
  const waiting = new Map()                                // request id → { fn, at }
  const pageRaf = window.requestAnimationFrame, pageCancel = window.cancelAnimationFrame
  const ourRaf = (fn) => { const id = pageRaf.call(window, (t) => { waiting.delete(id); fn(t) }); waiting.set(id, { fn, at: performance.now() }); return id }
  const ourCancel = (id) => { waiting.delete(id); pageCancel.call(window, id) }
  window.requestAnimationFrame = ourRaf
  window.cancelAnimationFrame = ourCancel
  let lastTick = 0
  const tickStopped = () => {
    const now = performance.now()
    if (now - lastTick < (whole ? 45 : 100)) return        // the curved screen shows the map itself, so its moving layers get a quicker beat
    let stopped = false
    for (const w of waiting.values()) if (now - w.at > 250) { stopped = true; break }
    if (!stopped) return
    lastTick = now
    for (const [id, w] of [...waiting]) { waiting.delete(id); pageCancel.call(window, id); try { w.fn(now) } catch { /* one waiting task failing must not stop the rest */ } }
  }
  paint.tick = tickStopped
  paint.pump = () => { tickStopped(); if (busy && map && performance.now() - lastRender > 80) { try { stats.pumps++; map._render(performance.now()) } catch (e) { stats.error = `draw: ${String(e?.message || e).slice(0, 30)}` } } }
  paint.status = () => `map ${stats.stage}, ${stats.blocks} drawn, ${stats.timeouts} timed out, ${stats.pumps} by hand${stats.error ? `, ${stats.error}` : ''}`
  paint.stats = stats
  paint.debugMap = () => map         // for checks from the console
  /**
   * Lend the map out to draw one whole view of `w` by `h` pixels (the VR map screen), and take it back. While lent,
   * no tiles are painted. Returns the Mapbox map; the borrower moves it, draws it and reads its canvas.
   */
  paint.lend = async (w, h = w) => {
    await ready
    whole = true; busy = false
    for (const id of gridOn) syncGrid(id)
    for (const id of pointsOn) syncPoints(id)
    holder.style.width = `${w}px`; holder.style.height = `${h}px`
    map.resize()
    return map
  }
  paint.takeBack = () => {
    if (!whole) return
    holder.style.width = holder.style.height = `${SIZE}px`
    map.resize()
    whole = false
    for (const id of gridOn) syncGrid(id)
    for (const id of pointsOn) syncPoints(id)
  }
  /**
   * A grid layer on the map itself, for whole views (the curved screen): `canvas` is the layer player's picture of
   * the moment on the clock (layerPlayer.js, /inmotion's own drawer), draped under the labels as /inmotion does.
   * Tiles never carry grid layers: on the globe the same picture is laid over them (TileEarth.setOverlay), so time
   * can move without repainting a tile.
   */
  const gridOn = new Set()
  // The map re-reads a grid's picture only when told to (`animate: false` below). A canvas source left playing
  // counts as a map that is never finished: no 'idle' ever comes, so every block of tiles waited out the full six
  // seconds of `settled()` and close-in views stayed blurred (seen on a Quest, 14 Dec 2026).
  const refreshGrid = (id) => {
    const src = map.getSource(`ea-grid-${id}`)
    if (!src?.play) return
    src.play(); map.triggerRepaint()
    map.once('render', () => { src.pause(); map.triggerRepaint() })             // pause() reads the picture once more
  }
  const syncGrid = (id) => {
    if (!map.getLayer(`ea-grid-${id}`)) return
    const show = whole && gridOn.has(id)
    map.setLayoutProperty(`ea-grid-${id}`, 'visibility', show ? 'visible' : 'none')
    if (show) refreshGrid(id)
  }
  /** A grid's picture changed (its clock moved): the map reads it again, and the curved screen redraws. */
  paint.gridChanged = () => { if (map && whole && !gone) for (const id of gridOn) refreshGrid(id); paint.redrawWhole?.() }
  paint.addGrid = async (def, canvas) => {
    const id = `ea-grid-${def.id}`
    await ready
    if (gone || map.getSource(id)) return
    map.addSource(id, { type: 'canvas', canvas, animate: false, coordinates: [[-180, 85.0511], [180, 85.0511], [180, -85.0511], [-180, -85.0511]] })
    const firstSymbol = (map.getStyle()?.layers || []).find((l) => l.type === 'symbol')?.id
    const under = map.getLayer('ea-tracks') ? 'ea-tracks' : firstSymbol          // ships stay on top of the wash
    map.addLayer({ id, type: 'raster', source: id, layout: { visibility: 'none' }, paint: { 'raster-opacity': def.scalar?.opacity ?? 0.6, 'raster-fade-duration': 0 } }, under)
  }
  paint.showGrid = (id, on) => { if (on) gridOn.add(id); else gridOn.delete(id); if (!gone) ready.then(() => { if (!gone) syncGrid(id) }) }
  /**
   * A point layer (pointLayers.js: fires, storms) as circles on the map, for whole views only. On the globe the
   * same points are their own mesh, so tiles never carry them.
   */
  const pointsOn = new Set()
  const syncPoints = (id) => { if (map.getLayer(`ea-pts-${id}`)) map.setLayoutProperty(`ea-pts-${id}`, 'visibility', whole && pointsOn.has(id) ? 'visible' : 'none') }
  paint.addPoints = async (layerId, geojson, glow) => {
    const id = `ea-pts-${layerId}`
    await ready
    if (gone || map.getSource(id)) return
    map.addSource(id, { type: 'geojson', data: geojson })
    const firstSymbol = (map.getStyle()?.layers || []).find((l) => l.type === 'symbol')?.id
    map.addLayer({ id, type: 'circle', source: id, layout: { visibility: 'none' },
      paint: { 'circle-radius': ['get', 'r'], 'circle-color': ['get', 'c'], 'circle-opacity': ['get', 'a'], 'circle-blur': glow ? 0.85 : 0.1,
        'circle-stroke-width': glow ? 0 : 1.5, 'circle-stroke-color': '#ffffff', 'circle-stroke-opacity': glow ? 0 : 0.7 } }, firstSymbol)
  }
  paint.setPoints = (layerId, geojson) => { if (!gone) map?.getSource(`ea-pts-${layerId}`)?.setData(geojson) }
  paint.showPoints = (id, on) => { if (on) pointsOn.add(id); else pointsOn.delete(id); if (!gone) ready.then(() => { if (!gone) syncPoints(id) }) }
  paint.redrawWhole = null                                                       // set by the curved screen while it has the map
  /**
   * Turn a catalog layer (layers/catalog.js) on or off on the map. Resolves when the map has it. A grid layer's
   * picture is built once and kept, so switching it back on is instant.
   */
  /**
   * A picture layer from /inmotion (catalog kind 'picture'), added the way SystemsApp.jsx adds it: the layer's own
   * loader says what to put on the map (one image, picture tiles, or a single tile address); weather pictures go
   * under the place names, clouds under every other layer. Fungi use /inmotion's FungiTilesOverlay as it is.
   */
  const pictures = new Map()        // layer id → { ids: [map layer ids], fungi }
  paint.addPicture = async (def) => {
    if (def.id === 'fungi') {
      const [{ FungiTilesOverlay }, { loadSystemsJson }] = await Promise.all([import('../../systems/fungiTiles.js'), import('../../systems/windField.js')])
      const index = await loadSystemsJson('spun-tiles', 'spun-tiles')
      await ready
      if (gone) return
      const fungi = new FungiTilesOverlay(map, index, def.scalar.opacity)
      if (!fungi.show(def.measure)) throw new Error(`no fungi tiles for ${def.measure}`)
      pictures.set(def.id, { ids: [], fungi })
      return
    }
    if (def.id === 'emissions') {
      // Climate TRACE's facilities exist only as map tiles (/inmotion reads them off its map to paint its canvas),
      // so the map draws them here: /inmotion's sector colors and its area-shows-emissions disc size, from each
      // facility's estimate for one month, read out of the monthly series every facility carries in the tile
      // (the newest published month at rest, the time bar's month while it is in the past: setTraceMonth below).
      const { loadTraceIndex, traceTileUrl, SECTOR_STYLE, decodeMonth } = await import('../../systems/traceData.js')
      let index = await loadTraceIndex()
      // A dev machine can hold an old local index whose tiles are gone. Check one tile; if it is missing, use the
      // release the live site points at (the same pointer file /inmotion reads in production).
      let tiles = traceTileUrl()
      const probe = (t) => fetch(t.replace('{z}', '0').replace('{x}', '0').replace('{y}', '0')).then((r) => r.ok).catch(() => false)
      if (!(await probe(tiles))) {
        const { default: cfg } = await import('../../systems/traceSource.json')
        const pointer = await fetch(`${cfg.blobBase.replace(/\/+$/, '')}/${cfg.pointer}`, { cache: 'no-cache' }).then((r) => r.json())
        tiles = `${window.location.origin}/api/trace-tiles?v=${encodeURIComponent(pointer.build)}${pointer.measures ? '&g=co2e_100yr' : ''}&z={z}&x={x}&y={y}`
        if (!(await probe(tiles))) throw new Error('Climate TRACE tiles are not reachable')
        index = await fetch(pointer.index).then((r) => r.json()).catch(() => index)      // the months those tiles hold
      }
      await ready
      if (gone) return
      map.addSource('ea-trace', { type: 'vector', tiles: [tiles], minzoom: 0, maxzoom: 8 })
      const yearly = ['max', ['to-number', ['get', 'y'], 0], 0]
      // One month of a facility's series, as a map expression: decodeMonth (traceData.js) is three base-36 digits,
      // 0 = none, else (c % 900 + 100) x 10^(floor(c / 900) - 3) with c = code - 1. Months before the series
      // starts or after it ends, and '---' (not reported), come out as 0 and are not drawn, as on /inmotion.
      const ALPHA = '0123456789abcdefghijklmnopqrstuvwxyz'
      const monthValue = (mi) => {
        const at = ['*', 3, ['-', mi, ['to-number', ['get', 'm0'], 0]]]
        const digit = (k) => ['index-of', ['downcase', ['slice', ['var', 's'], k, k + 1]], ALPHA]
        return ['let', 's', ['case', ['<', at, 0], '', ['slice', ['to-string', ['get', 'm']], at, ['+', at, 3]]],
          ['case', ['any', ['<', ['length', ['var', 's']], 3], ['<', digit(0), 0], ['<', digit(1), 0], ['<', digit(2), 0]], 0,
            ['let', 'c', ['-', ['+', ['*', 1296, digit(0)], ['*', 36, digit(1)], digit(2)], 1],
              ['case', ['<', ['var', 'c'], 0], 0, ['*', ['+', ['%', ['var', 'c'], 900], 100], ['^', 10, ['-', ['floor', ['/', ['var', 'c'], 900]], 3]]]]]]]
      }
      const months = index?.months || []
      const radiusOf = (v) => (zs) => ['min', ['case', ['to-boolean', ['get', 'b']], 95, 60], ['*', zs, ['+', 0.9, ['*', 0.0115, ['sqrt', v]]]]]
      let radius = radiusOf(['/', yearly, 12]), shownMonth = -1
      paint.traceMonths = months
      /** Show one month (an index into the release's months). Returns whether it changed. */
      paint.setTraceMonth = (mi) => {
        if (gone || !months.length || !map.getLayer('ea-trace')) return false
        mi = Math.max(0, Math.min(months.length - 1, mi))
        if (mi === shownMonth) return false
        shownMonth = mi
        const v = monthValue(mi), r = radiusOf(v)
        map.setFilter('ea-trace', ['>', v, 0])
        map.setPaintProperty('ea-trace', 'circle-radius', ['interpolate', ['exponential', 1.3], ['zoom'], 1.38, r(0.85), 7.28, r(4)])
        map.setLayoutProperty('ea-trace', 'circle-sort-key', ['-', 0, v])
        blocks.clear()
        return true
      }
      paint.traceMonth = () => (shownMonth >= 0 ? months[shownMonth] : null)
      /** The facility nearest a point among those the map holds, with its estimate for the month shown. */
      paint.traceNear = (lon, lat, reachDeg) => {
        if (gone || shownMonth < 0 || !map.getLayer('ea-trace') || map.getLayoutProperty('ea-trace', 'visibility') === 'none') return null
        const cos = Math.max(0.05, Math.cos((lat * Math.PI) / 180))
        let best = null, bestD = reachDeg
        for (const f of map.querySourceFeatures('ea-trace', { sourceLayer: 'facilities' })) {
          const [x, y] = f.geometry.coordinates, d = Math.hypot((((x - lon + 540) % 360) - 180) * cos, y - lat)
          if (d > bestD) continue
          const q = f.properties, at = 3 * (shownMonth - (q.m0 || 0)), code = at >= 0 ? String(q.m || '').slice(at, at + 3) : ''
          const value = code.length === 3 ? decodeMonth(code) : NaN
          if (!(value > 0)) continue
          bestD = d; best = { name: q.n, sec: q.sec, sub: q.sub, value, month: months[shownMonth] }
        }
        return best
      }
      /** The same facility as /inmotion's click hands its card (traceFacilitiesOverlay.eventFor): series, twins, neighbors. */
      paint.traceEvent = async (lon, lat, reachDeg) => {
        if (gone || shownMonth < 0 || !map.getLayer('ea-trace') || map.getLayoutProperty('ea-trace', 'visibility') === 'none') return null
        const { nearbyOf } = await import('../../systems/traceCard.js')
        // the map holds only the sources of the place it last drew: draw the clicked place before asking
        if (!whole) {
          busy = true
          try {
            map.jumpTo({ center: [lon, lat], zoom: Math.min(8, Math.max(3, Math.log2(4 / Math.max(0.02, reachDeg)))), bearing: 0, pitch: 0 })
            const t0 = performance.now()
            await new Promise((res) => { const look = setInterval(() => { const now = performance.now(); if ((now - t0 > 200 && map.isSourceLoaded('ea-trace')) || now - t0 > 3000) { clearInterval(look); res() } }, 80) })
          } finally { busy = false }
        }
        const n = months.length, items = new Map(), cos = Math.max(0.05, Math.cos((lat * Math.PI) / 180))
        for (const f of map.querySourceFeatures('ea-trace', { sourceLayer: 'facilities' })) {
          const p = f.properties
          if (items.has(p.id)) continue
          const vals = new Float32Array(n).fill(NaN), m = p.m ? String(p.m) : ''
          for (let i = 0; i * 3 < m.length; i++) { const mi = (p.m0 || 0) + i; if (mi < n) vals[mi] = decodeMonth(m.slice(i * 3, i * 3 + 3)) }
          const [lng, la] = f.geometry.coordinates
          items.set(p.id, { id: p.id, n: p.n, sec: p.sec, sub: p.sub, c: p.c, at: p.at || null, b: !!p.b, y: p.y || 0, r: p.r, o: p.o || null, q: p.q || null, k: p.k || null, vals, lng, lat: la })
        }
        let it = null, bestD = reachDeg
        for (const o of items.values()) {
          const d = Math.hypot((((o.lng - lon + 540) % 360) - 180) * cos, o.lat - lat)
          if (d <= bestD && o.vals[shownMonth] > 0) { bestD = d; it = o }
        }
        if (!it) return null
        const { twins, nearby } = nearbyOf(it, [...items.values()])
        const series = []
        for (let i = 0; i < n; i++) {
          let v = Number.isNaN(it.vals[i]) ? null : it.vals[i]
          for (const tw of twins) { const x = tw.vals[i]; if (!Number.isNaN(x)) v = (v || 0) + x }
          series.push(v)
        }
        return { ...it, vals: undefined, twins: twins.map(({ id, sub }) => ({ id, sub })), nearby, series, month: months[shownMonth], months, monthIdx: shownMonth,
          value: series[shownMonth], clamped: false, latest: shownMonth === n - 1, fullYear: index.fullYear, measure: 'co2e_100yr',
          measureTotal: index.measures?.co2e_100yr?.count ?? index.count, total: index.count, shards: index.shards, country: index.countries?.[it.c] || it.c }
      }
      const firstSymbol = (map.getStyle()?.layers || []).find((l) => l.type === 'symbol')?.id
      map.addLayer({ id: 'ea-trace', type: 'circle', source: 'ea-trace', 'source-layer': 'facilities', filter: ['>', yearly, 0],
        layout: { 'circle-sort-key': ['-', 0, yearly] },
        paint: {
          'circle-radius': ['interpolate', ['exponential', 1.3], ['zoom'], 1.38, radius(0.85), 7.28, radius(4)],
          'circle-color': ['match', ['get', 'sec'], ...Object.entries(SECTOR_STYLE).flatMap(([k, v]) => [k, v.color]), '#e5e7eb'],
          'circle-opacity': 0.5, 'circle-blur': 0.35,
        } }, firstSymbol)
      pictures.set(def.id, { ids: ['ea-trace'] })
      if (months.length) paint.setTraceMonth(months.length - 1)
      return
    }
    const payload = await def.load()
    await ready
    if (gone) return
    const ids = []
    const labels = () => (map.getStyle()?.layers || []).find((l) => l.type === 'symbol')?.id
    const firstOurs = () => (map.getStyle()?.layers || []).find((l) => l.id.startsWith('ea-'))?.id
    const opacity = def.raster?.opacity ?? 0.85
    for (const im of payload.images || []) {
      const id = `ea-pic-${def.id}-${im.key}`
      map.addSource(id, { type: 'image', url: im.url, coordinates: im.coordinates })
      map.addLayer({ id, type: 'raster', source: id, paint: { 'raster-opacity': im.opacity ?? opacity, 'raster-fade-duration': 0 } }, (def.raster?.underlay && firstOurs()) || labels())
      ids.push(id)
    }
    const tier = (key) => (payload.tiers || []).find((t) => t.key === key)
    const sources = [...(payload.sources || []), ...(payload.tileUrl ? [{ key: 'tiles', tiles: payload.tileUrl }] : [])]
    for (const src of sources) {
      const id = `ea-pic-${def.id}-${src.key}`, t = tier(src.key)
      map.addSource(id, { type: 'raster', tiles: [src.tiles], tileSize: 256, ...(src.maxzoom != null ? { maxzoom: src.maxzoom } : {}), ...(src.bounds ? { bounds: src.bounds } : {}) })
      map.addLayer({ id, type: 'raster', source: id, ...(t?.minzoom != null ? { minzoom: t.minzoom } : {}), paint: { 'raster-opacity': opacity, 'raster-fade-duration': 0 } }, labels())
      ids.push(id)
    }
    pictures.set(def.id, { ids, tiers: payload.tiers || [], payload, def, on: false, hidden: new Set(), timeKey: {} })
  }
  /**
   * Move a time-following picture (/inmotion's `raster.followsTime`: the US radar, the clouds) to the time bar's
   * moment, by /inmotion's own rule (rasterTimeState in SystemsApp.jsx): a piece with an archive shows the frame
   * for that moment, or nothing where the archive has none; a piece that is one live picture shows only at the
   * newest data. Returns whether anything is showing, or null for a picture that does not follow time.
   */
  paint.pictureTime = (id, t, atLive, playing) => {
    const pic = pictures.get(id)
    if (gone || !pic?.payload || !pic.def.raster?.followsTime) return null
    let showing = false, changed = false
    for (const e of [...(pic.payload.images || []), ...(pic.payload.sources || [])]) {
      const lid = `ea-pic-${id}-${e.key}`
      if (!e.key || !map.getLayer(lid)) continue
      const url = typeof e.at === 'function' ? (atLive ? (e.tiles || e.url) : e.at(t, playing)) : (atLive ? 'live' : null)
      if (url) showing = true
      if (pic.timeKey[e.key] === (url || 'none')) continue
      pic.timeKey[e.key] = url || 'none'; changed = true
      if (url) pic.hidden.delete(lid); else pic.hidden.add(lid)
      if (url && e.tiles) map.getSource(lid)?.setTiles?.([url])
      map.setLayoutProperty(lid, 'visibility', pic.on && url ? 'visible' : 'none')
    }
    if (changed) blocks.clear()
    return { showing, changed }
  }
  /**
   * /inmotion's basemap dimmer (setBasemapDimmer in SystemsApp.jsx): a dark veil over the imagery, under the place
   * names and every layer of ours, while a color wash is on, so the data reads first. Returns whether it changed.
   */
  paint.setDimmer = (on) => {
    if (gone || !map) return false
    const id = 'ea-dimmer', has = !!map.getLayer(id)
    if (on === has) return false
    if (!on) map.removeLayer(id)
    else {
      const below = (map.getStyle()?.layers || []).find((l) => l.type === 'symbol' || l.id.startsWith('ea-'))?.id
      map.addLayer({ id, type: 'background', paint: { 'background-color': '#0a0d12', 'background-opacity': 0.42 } }, below)
    }
    blocks.clear()
    return true
  }
  /** Shapes or points from a layer's companion data (riderLayers.js), drawn by the map above the pictures, under the labels. */
  const geos = new Map()            // key → [map layer ids]
  paint.addGeo = async (key, data, layers) => {
    await ready
    if (gone || geos.has(key)) return
    const src = `ea-geo-${key}`, labels = (map.getStyle()?.layers || []).find((l) => l.type === 'symbol')?.id
    map.addSource(src, { type: 'geojson', data })
    const font = (map.getStyle()?.layers || []).find((l) => l.type === 'symbol' && l.layout?.['text-font'])?.layout['text-font']     // names use the map's own lettering
    const ids = layers.map((l, i) => {
      const id = `${src}-${i}`, text = l.type === 'symbol'
      map.addLayer({ id, source: src, ...l, layout: { ...(text && font ? { 'text-font': font } : {}), ...(l.layout || {}), visibility: 'none' } }, text ? undefined : labels)
      return id
    })
    geos.set(key, ids)
  }
  /** New data for a set added with addGeo (it grows as more of the Earth comes into view). */
  paint.setGeoData = (key, data) => { if (gone || !geos.has(key)) return; map.getSource(`ea-geo-${key}`)?.setData(data); blocks.clear() }
  paint.showGeo = (key, on) => {
    if (gone) return
    for (const id of geos.get(key) || []) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none')
    blocks.clear()
  }
  /** The shape of a companion overlay under a point (a smoke plume), as its properties, or null. */
  paint.geoAt = (key, lon, lat) => {
    if (gone || !geos.has(key)) return null
    const inRing = (ring) => { let inside = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, yi] = ring[i], [xj, yj] = ring[j]; if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside } return inside }
    const data = map.getSource(`ea-geo-${key}`)?._data
    for (const f of data?.features || []) {
      const polys = f.geometry?.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry?.type === 'MultiPolygon' ? f.geometry.coordinates : []
      if (polys.some((p) => p[0] && inRing(p[0]))) return f.properties
    }
    return null
  }
  /** What a time-following picture is showing now: [{ key, url, maxzoom }] (url null while that piece is hidden). */
  paint.pictureNow = (id) => {
    const pic = pictures.get(id)
    return (pic?.payload?.sources || []).map((e) => { const k = pic.timeKey[e.key]; return { key: e.key, maxzoom: e.maxzoom, url: !pic.on || k === 'none' ? null : (k && k !== 'live' ? k : e.tiles) } })
  }
  /** A picture pinned to a box on the map (a regional grid, already colored), drawn from `minzoom` up, under the labels. */
  paint.addImage = async (id, canvas, coordinates, { minzoom = 0, opacity = 0.8 } = {}) => {
    await ready
    if (gone || map.getSource(`ea-img-${id}`)) return
    const labels = (map.getStyle()?.layers || []).find((l) => l.type === 'symbol')?.id
    map.addSource(`ea-img-${id}`, { type: 'canvas', canvas, animate: false, coordinates })
    map.addLayer({ id: `ea-img-${id}`, type: 'raster', source: `ea-img-${id}`, minzoom, layout: { visibility: 'none' }, paint: { 'raster-opacity': opacity, 'raster-fade-duration': 0 } }, labels)
  }
  paint.showImage = (id, on) => {
    if (gone || !map?.getLayer(`ea-img-${id}`)) return
    map.setLayoutProperty(`ea-img-${id}`, 'visibility', on ? 'visible' : 'none')
    blocks.clear()
  }
  /** Where and from which zoom a picture layer draws (the US radar: its box, coverage map and first zoom). */
  paint.pictureTiers = (id) => pictures.get(id)?.tiers || []
  /** /inmotion's fungi tile overlay, once Underground fungi is on (the living threads read its density). */
  paint.fungi = () => pictures.get('fungi')?.fungi || null
  /** The map's zoom while it is lent out to draw one whole view (the curved screen), else null. */
  paint.wholeZoom = () => (whole && map ? map.getZoom() : null)
  paint.wholeBounds = () => (whole && map ? map.getBounds() : null)
  paint.setLayer = async (layer, on) => {
    await ready
    if (gone) return
    if (layer.kind === 'lines') {
      const ids = ['ea-tracks', 'ea-tracks-hi', 'ea-tracks-salish']               // grid layers go through the layer player
      if (on && !map.getLayer(ids[0])) await paint.addTracks()
      if (gone) return
      for (const id of ids) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none')
    } else {
      if (on && !pictures.has(layer.id)) await paint.addPicture(layer.def)
      if (gone) return
      const pic = pictures.get(layer.id)
      pic?.fungi?.setVisible(on)
      if (pic) pic.on = on
      for (const id of pic?.ids || []) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on && !pic.hidden?.has(id) ? 'visible' : 'none')
    }
    blocks.clear()
  }
  /**
   * A website's own map layers (catalog kind 'style': /shoreline). The layer's pack adds the whole set once, with
   * the website's own function, and returns its controller; a switch then shows or hides one of its ids.
   */
  paint.setStyle = async (layer, on) => {
    const pack = layer.pack
    let p = packs.get(pack.key)
    if (!p) {
      p = { ctl: null, pack, off: new Set(pack.ids) }
      packs.set(pack.key, p)
      p.adding = (async () => { const data = await pack.load(); await ready; if (!gone) p.ctl = pack.add(map, data) })()
    }
    if (on) p.off.delete(layer.id); else p.off.add(layer.id)
    await p.adding
    if (gone || !p.ctl) return
    p.ctl.setVisible(p.off)
    blocks.clear()
  }
  /** A click on a website's own layers: the map looks at the place, and the pack reads what its popup would open. */
  paint.readStyle = (lon, lat, zoom) => {
    // the layers a click can hit are loaded when their own sources are; the base photos need not be
    const sourcesIn = () => new Promise((res) => {
      const t0 = performance.now()
      const look = setInterval(() => {
        const ids = Object.keys(map.getStyle()?.sources || {}).filter((id) => /^(sl-|fhab)/.test(id))
        const now = performance.now()
        const drawn = lastRender > t0                      // the map has drawn at the clicked place
        if ((drawn && (ids.every((id) => map.isSourceLoaded(id)) || (now - t0 > 250 && now - lastData > 450))) || now - t0 > 3000) { clearInterval(look); res() }
      }, 80)
    })
    const q = (async () => {
      await ready
      cutNow?.()
      await active
      for (const p of packs.values()) {
        const pack = p.pack
        if (!p.ctl || !pack?.read) continue
        if (!whole) { busy = true; map.jumpTo({ center: [lon, lat], zoom, bearing: 0, pitch: 0 }); p.ctl.thin?.(); await sourcesIn(); busy = false }
        const hit = await pack.read(map, map.project([lon, lat]), { lon, lat }, p.off)
        if (hit) return hit
      }
      return null
    })().catch((e) => { busy = false; console.warn('[globe] no reading from the site layers:', e); return null })
    asks.push(q)
    q.then(() => { asks.splice(asks.indexOf(q), 1) })
    return q
  }
  /** Add /ships' US ship tracks to the map itself, styled as /ships styles them, so they are part of everything it draws. */
  paint.addTracks = async () => {
    const info = await loadTracks()
    await ready
    if (gone || !info || map.getSource('ea-tracks')) return
    // The same three layers /ships draws (ShipsApp.jsx, "US-wide tracks" and "Exact kinds"): US-wide lines below
    // the hand-over zoom; from there up, US-wide lines that are not wholly inside the Salish Sea box, and /ships'
    // detailed Salish tracks inside it. With kinds picked (tankers, as /ships opens) the hand-over is zoom 5
    // (KIND_HANDOVER_Z), otherwise zoom 9 (SALISH_Z). Under the basemap's labels, as on /ships.
    const { default: src } = await import('../../ships/trackSource.json')
    if (gone || map.getSource('ea-tracks')) return
    const labels = (map.getStyle()?.layers || []).find((l) => l.type === 'symbol')?.id
    const month = [...src.months].sort().pop()
    const hand = TRACK_KINDS ? 5 : 9
    const kind = TRACK_KINDS ? ['in', ['get', 'kind'], ['literal', TRACK_KINDS]] : null
    const [w, s, e, n] = src.bbox
    const outsideSalish = ['!', ['within', { type: 'Polygon', coordinates: [[[w, s], [w, n], [e, n], [e, s], [w, s]]] }]]
    const line = (id, source, sourceLayer, extra) => map.addLayer({ id, type: 'line', source, 'source-layer': sourceLayer, ...extra, layout: { 'line-join': 'round' }, paint: TRACK_PAINT }, labels)
    map.addSource('ea-tracks', { type: 'vector', tiles: [window.location.origin + info.url('{z}', '{x}', '{y}')], minzoom: src.us.minzoom, maxzoom: src.us.maxzoom })
    if (!month) { line('ea-tracks', 'ea-tracks', src.us.sourceLayer, kind ? { filter: kind } : {}); blocks.clear(); return }
    line('ea-tracks', 'ea-tracks', src.us.sourceLayer, { maxzoom: hand, ...(kind ? { filter: kind } : {}) })
    line('ea-tracks-hi', 'ea-tracks', src.us.sourceLayer, { minzoom: hand, filter: kind ? ['all', kind, outsideSalish] : outsideSalish })
    map.addSource('ea-tracks-salish', { type: 'vector', tiles: [`${window.location.origin}/api/ship-tracks?t=${month}&v=${src.version}${import.meta.env.DEV ? '&dev=1' : ''}&z={z}&x={x}&y={y}`],
      minzoom: 5, maxzoom: 10, bounds: src.bbox })
    line('ea-tracks-salish', 'ea-tracks-salish', src.sourceLayer, { minzoom: hand, ...(kind ? { filter: kind } : {}) })
    blocks.clear()
  }
  paint.dispose = () => { gone = true; waiting.clear(); if (window.requestAnimationFrame === ourRaf) window.requestAnimationFrame = pageRaf; if (window.cancelAnimationFrame === ourCancel) window.cancelAnimationFrame = pageCancel; ready.then((el) => { map.remove(); el.remove() }).catch(() => {}) }
  return paint
}

// ─── Seafloor depth and shading ──────────────────────────────────────────────
// The depth ramp of src/lib/seafloor.js (DEPTH_RAMP): depth in meters → color. Shading: 180 = flat.
const DEPTH_STOPS = [[0, [0, 0, 0, 0]], [0.3, [63, 143, 176, 0]], [0.6, [63, 143, 176, 0.8]], [10, [47, 122, 156, 0.85]], [30, [34, 98, 127, 0.9]],
  [60, [26, 78, 104, 0.92]], [120, [18, 60, 82, 0.92]], [250, [12, 44, 62, 0.92]], [400, [7, 28, 41, 0.92]]]
const depthLut = (() => {
  const lut = new Uint8ClampedArray(4001 * 4)             // one entry per 0.1 m, 0 to 400 m
  for (let i = 0; i <= 4000; i++) {
    const v = i / 10
    let k = 0
    while (k < DEPTH_STOPS.length - 2 && v > DEPTH_STOPS[k + 1][0]) k++
    const [v0, c0] = DEPTH_STOPS[k], [v1, c1] = DEPTH_STOPS[k + 1]
    const f = Math.min(1, Math.max(0, (v - v0) / (v1 - v0)))
    for (let ch = 0; ch < 3; ch++) lut[i * 4 + ch] = c0[ch] + (c1[ch] - c0[ch]) * f
    lut[i * 4 + 3] = (c0[3] + (c1[3] - c0[3]) * f) * 255
  }
  return lut
})()
let seafloorIndex = null
const loadSeafloor = () => (seafloorIndex ||= fetch(`${BLOB}/seafloor/index.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null))
let scratch = null
function scratchCtx(size) {
  if (!scratch) { scratch = document.createElement('canvas'); scratch.width = scratch.height = size }
  return scratch.getContext('2d', { willReadFrequently: true })
}
async function paintSeafloor(ctx, tile, size) {
  const index = await loadSeafloor()
  const g = index?.tiers?.g, m = index?.tiers?.m
  if (!g) return
  // the world tier, except the few tiles where the regional tier takes over
  const dz = Math.max(0, tile.z - g.maxzoom)
  const inHole = m && g.hole?.includes(`${tile.x >> dz}/${tile.y >> dz}`) && tile.z >= m.minzoom
  const tier = inHole ? m : g
  const url = (layer) => (z, x, y) => `/api/seafloor-tiles?l=${layer}&v=${tier.version}&z=${z}&x=${x}&y=${y}`
  // fetch both first; from here on nothing waits, because the scratch canvas is shared between tiles
  const [depth, shade] = await Promise.all([sourceFor(url(tier.depth), tier.maxzoom, tile), sourceFor(url(tier.shade), tier.maxzoom, tile)])
  const sc = scratchCtx(size)
  if (depth) {
    // each pixel holds tenths of a meter in its three color bytes, so it is read exactly (no smoothing) and colored here
    sc.clearRect(0, 0, size, size)
    drawSource(sc, depth, size, false)
    const img = sc.getImageData(0, 0, size, size), d = img.data
    for (let i = 0; i < d.length; i += 4) {
      const k = Math.min(4000, d[i] * 65536 + d[i + 1] * 256 + d[i + 2]) * 4
      d[i] = depthLut[k]; d[i + 1] = depthLut[k + 1]; d[i + 2] = depthLut[k + 2]; d[i + 3] = depthLut[k + 3]
    }
    sc.putImageData(img, 0, 0)
    ctx.drawImage(scratch, 0, 0)
  }
  if (shade) {
    // darker than 180 is a slope facing away from the light, brighter one facing it
    sc.clearRect(0, 0, size, size)
    drawSource(sc, shade, size, true)
    const img = sc.getImageData(0, 0, size, size), d = img.data
    for (let i = 0; i < d.length; i += 4) {
      const b = d[i]
      if (d[i + 3] === 0) continue
      if (b <= 180) { d[i] = 4; d[i + 1] = 18; d[i + 2] = 28; d[i + 3] = 0.75 * 255 * (1 - b / 180) }
      else { d[i] = 150; d[i + 1] = 210; d[i + 2] = 235; d[i + 3] = 0.28 * 255 * ((b - 181) / 74) }
    }
    sc.putImageData(img, 0, 0)
    ctx.drawImage(scratch, 0, 0)
  }
}

// ─── Ship tracks ─────────────────────────────────────────────────────────────
// /ships' own line style (ShipsApp.jsx): one yellow, width by zoom, slight blur, 0.7 opacity for a single month.
const TRACK_PAINT = { 'line-color': '#fde047', 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.35, 10, 0.8, 14, 1.5], 'line-blur': 0.6, 'line-opacity': 0.7 }
// /ships opens on tankers (DEFAULT_TRACK_KINDS), since every kind at once is a solid sheet of yellow close in.
// `kinds=cargo,tanker` or `kinds=all` in the address picks others. Applies to the detailed Salish Sea lines.
const TRACK_KINDS = (() => { const k = new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search).get('kinds'); return k === 'all' ? null : (k ? k.split(',') : ['tanker']) })()
const TRACK_COLOR = '#fde047'                             // /ships' track color (src/ships/ShipsApp.jsx)
let tracksInfo = null
/** The newest month of US-wide tracks, and its tile address: the same one /ships asks for, so both share the cache. */
function loadTracks() {
  return (tracksInfo ||= fetch(`${BLOB}/ships/tracks/us-v2/index.json`).then((r) => r.json()).then((idx) => {
    const month = Object.keys(idx.months).sort().pop()
    const stamp = idx.months[month]?.classes?.rules?.replace(/^.*-(cls\d+)$/, '$1')
    return { month, url: (z, x, y) => `/api/ship-tracks?r=us&t=${month}&v=us-v2${stamp ? `.${stamp}` : ''}${import.meta.env.DEV ? '&dev=1' : ''}&z=${z}&x=${x}&y=${y}` }
  }).catch(() => null))
}
const TRACK_ZOOMS = [3, 10]
async function paintTracks(ctx, tile, size) {
  if (tile.z < TRACK_ZOOMS[0]) return
  const info = await loadTracks()
  if (!info) return
  const dz = Math.max(0, tile.z - TRACK_ZOOMS[1]), f = 2 ** dz
  const sx = tile.x >> dz, sy = tile.y >> dz
  const res = await fetch(info.url(tile.z - dz, sx, sy)).catch(() => null)
  if (!res || !res.ok || res.status === 204) return
  const buf = await res.arrayBuffer()
  if (!buf.byteLength) return
  const { extent, lines } = await readLines(buf, 'tracks')
  const k = (size * f) / extent, ox = (tile.x - sx * f) * size, oy = (tile.y - sy * f) * size
  ctx.save()
  ctx.strokeStyle = TRACK_COLOR
  ctx.globalAlpha = 0.7                                   // /ships' opacity for a single month
  ctx.lineWidth = Math.max(0.6, 0.35 + (Math.min(10, tile.z) - 5) * 0.1)
  ctx.lineJoin = 'round'
  // a few hundred lines to a stroke: overlapping tracks still build up, without a stroke call per line
  for (let i = 0; i < lines.length; i += 200) {
    ctx.beginPath()
    for (let j = i; j < Math.min(lines.length, i + 200); j++) {
      const l = lines[j]
      ctx.moveTo(l[0] * k - ox, l[1] * k - oy)
      for (let p = 2; p < l.length; p += 2) ctx.lineTo(l[p] * k - ox, l[p + 1] * k - oy)
    }
    ctx.stroke()
  }
  ctx.restore()
}

// ─── Sea temperature wash ────────────────────────────────────────────────────
function parseColor(css) {
  const m = /rgba?\(([^)]+)\)/.exec(css)
  return m[1].split(',').map(Number)
}
async function loadWash() {
  const [{ LAYERS }, { loadGridField }] = await Promise.all([import('../../systems/layerDefs.js'), import('../../systems/windField.js')])
  const def = LAYERS.find((l) => l.id === 'sst')
  const field = await loadGridField(def.dataset, def.expectKind)
  const m = field.meta, { min, max } = def.legend
  // value (0..1 across the legend) and coverage, as half floats so the graphics card can blend between cells
  const data = new Uint16Array(m.nLat * m.nLon * 2)
  const one = THREE.DataUtils.toHalfFloat(1)
  for (let row = 0, i = 0; row < m.nLat; row++) {
    for (let col = 0; col < m.nLon; col++, i += 2) {
      const raw = field._raw(0, row, col)
      if (raw === m.missing) continue
      data[i] = THREE.DataUtils.toHalfFloat(Math.min(1, Math.max(0, (raw / m.scale - min) / (max - min))))
      data[i + 1] = one
    }
  }
  const texture = new THREE.DataTexture(data, m.nLon, m.nLat, THREE.RGFormat, THREE.HalfFloatType)
  texture.minFilter = texture.magFilter = THREE.LinearFilter
  texture.wrapS = THREE.RepeatWrapping
  texture.needsUpdate = true
  const N = 256, px = new Uint8Array(N * 4), stops = def.stops.map(([v, c]) => [v, parseColor(c)])
  for (let i = 0; i < N; i++) {
    const v = min + ((max - min) * i) / (N - 1)
    let k = 0
    while (k < stops.length - 2 && v > stops[k + 1][0]) k++
    const f = Math.min(1, Math.max(0, (v - stops[k][0]) / (stops[k + 1][0] - stops[k][0])))
    for (let ch = 0; ch < 3; ch++) px[i * 4 + ch] = stops[k][1][ch] + (stops[k + 1][1][ch] - stops[k][1][ch]) * f
    px[i * 4 + 3] = 255
  }
  const lut = new THREE.DataTexture(px, N, 1, THREE.RGBAFormat, THREE.UnsignedByteType)
  lut.colorSpace = THREE.SRGBColorSpace
  lut.minFilter = lut.magFilter = THREE.LinearFilter
  lut.needsUpdate = true
  return { texture, lut, geo: m, opacity: def.scalar?.opacity ?? 0.6, def, validMs: m.valid_ms }
}

// ─── Switching it on from the address ────────────────────────────────────────
export const PROOF_LAYERS = {
  sst: { name: 'Sea temperature', credit: { text: 'NOAA Coral Reef Watch', url: 'https://coralreefwatch.noaa.gov/product/5km/index_5km_sst.php' } },
  tracks: { name: 'Ship tracks, US waters', credit: { text: 'MarineCadastre AIS', url: 'https://hub.marinecadastre.gov/pages/vesseltraffic' } },
  seafloor: { name: 'Seafloor depth', credit: { text: 'GEBCO 2026 Grid', url: 'https://www.gebco.net/data-products/gridded-bathymetry-data' } },
}

/**
 * Read `earth`, `style` and `layers` from the address and, if asked, give the scene a tiled Earth. Returns what is
 * on, or null.
 *
 * With the websites' map (`earth=mapbox`) the layers are the viewer's catalog (layers/catalog.js): any of them can
 * be named in `layers=` and switched while the page is open with `setLayer(id, on)`; `subscribe(fn)` hears each
 * change, and the address keeps `layers=` current (docs/MAP_TOOL_CONVENTIONS.md: shareable state).
 */
export function tilesFromUrl(scene, site = null) {
  const q = new URLSearchParams(window.location.search)
  const kind = q.get('earth') || site?.earth          // a layers-first subsite names its own Earth and opening layers
  if (kind !== 'tiles' && kind !== 'mapbox') return null
  const asked = (q.has('layers') ? q.get('layers') : (site?.layers || []).join(',')).split(',').map((v) => v.trim()).filter(Boolean)
  const mapbox = kind === 'mapbox' ? mapboxPainter(q.get('style') || 'satellite') : null
  const on = mapbox ? [] : asked.filter((v) => PROOF_LAYERS[v])
  const painters = [mapbox || paintImagery]
  if (on.includes('seafloor')) painters.push(paintSeafloor)
  if (on.includes('tracks')) painters.push(paintTracks)
  const earth = scene.enableTiles((opts) => new TileEarth({ ...opts, painters, maxZoom: mapbox ? 22 : 10 }))
  const player = mapbox ? createLayerPlayer({ earth, mapbox }) : null     // time for the grid layers: /inmotion's own player
  const flow = mapbox ? createFlowLayers({ earth }) : null                // wind and currents: /inmotion's own particle drawer
  if (mapbox) mapbox.onStale = () => { if (alive) earth.setPainters(earth.painters) }   // blocks drawn before their photos arrived: paint the tiles again
  const points = mapbox ? createPointLayers({ scene, mapbox, earth, zoomNow: () => mapbox.wholeZoom() ?? earth.stats?.deepest ?? 0 }) : null     // fires and storms: one mesh each on the globe
  const ground = mapbox ? createGroundLayers({ earth, mapbox, player, zoomNow: () => mapbox.wholeZoom() ?? earth.stats?.deepest ?? 0 }) : null   // the finer regional grid some layers switch to zoomed in
  const riders = mapbox ? createRiderLayers({ earth, mapbox, player }) : null     // observed overlays that ride with smoke, methane and CO2
  // Pictures that follow the time bar (the US radar with Precipitation, the clouds). Checked a few times a second;
  // a change repaints the tiles, so while playing it moves at most every 1.5 s.
  const timed = new Map()           // picture id → the grid layer it rides with (or null)
  let timedAt = 0
  const pumpTimed = () => {
    const now = performance.now()
    if ((!timed.size && !shown.has('emissions')) || now - timedAt < 250) return
    const c = player.controller, live = !c || c.atLive, playing = !!c?.playing
    if (playing && now - timedAt < 1500) return
    timedAt = now
    if (shown.has('emissions') && mapbox.traceMonths?.length) {
      // /inmotion: the newest published month at rest; the time bar's month while another layer's clock is in the past
      const ms = mapbox.traceMonths
      let mi = ms.length - 1
      if (!live) { const d = new Date(c.t); mi = (d.getUTCFullYear() - Number(ms[0].slice(0, 4))) * 12 + d.getUTCMonth() - (Number(ms[0].slice(5, 7)) - 1) }
      if (mapbox.setTraceMonth(mi)) { earth.setPainters(earth.painters); tell() }
    }
    for (const [id, parent] of timed) {
      const r = mapbox.pictureTime(id, c?.t ?? Date.now(), live, playing)
      if (!r) continue
      if (parent && (r.changed || parent.shown !== r.showing)) { parent.shown = r.showing; player.setYield(parent.id, r.showing ? mapbox.pictureTiers(id)[0] || null : null) }
      if (r.changed) earth.setPainters(earth.painters)
    }
  }
  if (mapbox) { earth.onFrame = () => { mapbox.pump(); player.pump(); flow.pump(); points.pump(); ground.pump(); riders.pump(); pumpTimed() }; earth.describe = mapbox.status; earth.mapbox = mapbox; mapbox.flow = flow }
  let alive = true
  if (on.includes('sst')) loadWash().then((w) => { if (alive) earth.setWash(w); else { w.texture.dispose(); w.lut.dispose() } }).catch(() => {})

  // The catalog's layers, drawn by the map itself.
  const shown = new Set(), loading = new Set(), heard = new Set()
  let readout = null
  let catalog = null
  const tell = () => { for (const fn of heard) fn() }
  const setLayer = async (id, want) => {
    const layer = catalog?.find((l) => l.id === id)
    if (!mapbox || !layer || loading.has(id) || shown.has(id) === want) return
    loading.add(id); tell()
    try {
      if (layer.kind === 'grid') {
        await player.setLayer(layer.def, want)
        // its companion (the US rain radar) rides along, and the grid steps aside where the companion draws
        if (layer.def.ground) { try { await ground.setLayer(layer, want) } catch (e) { console.warn(`[globe] ${layer.id}: zoomed-in detail failed:`, e) } }
        // Bird migration: flying-bird sprites follow the radar-measured direction in the same history frames
        // (/inmotion's `flight`), drawn by its own particle drawer and kept in step with the time bar.
        if (layer.def.flight) {
          try {
            const fid = `${layer.id}:flight`
            if (!want) await flow.setLayer({ id: fid }, false)
            else {
              const tape = player.tapeOf(layer.id)
              if (tape?.extraBands) {
                const { TapeVectorField } = await import('../../systems/flightField.js')
                const f = layer.def.flight, field = new TapeVectorField({ tape, toValue: layer.def.toValue, minValue: f.minMtr })
                let last = 0
                await flow.setLayer({ id: fid, stops: f.stops, vector: f.vector }, true, {
                  field, opts: { countByCoverage: true, coverageBoost: f.coverageBoost, glyph: f.glyph },
                  follow: (pl) => player.subscribe(() => { const now = performance.now(); if (now - last > 250 && field.ready()) { last = now; pl.resample() } }),
                })
              }
            }
          } catch (e) { console.warn(`[globe] ${layer.id}: flight failed:`, e) }
        }
        try { await riders.setLayer(layer, want) } catch (e) { console.warn(`[globe] ${layer.id}: observed overlay failed:`, e) }
        if (layer.companion) {
          try {
            await mapbox.setLayer(layer.companion, want)
            if (alive) earth.setPainters(earth.painters)
            player.setYield(layer.id, want ? mapbox.pictureTiers(layer.companion.id)[0] || null : null)
            if (want) timed.set(layer.companion.id, { id: layer.id, shown: true }); else timed.delete(layer.companion.id)
          } catch (e) { console.warn(`[globe] layer ${layer.companion.id} failed:`, e) }
        }
      }
      else if (layer.kind === 'flow') await flow.setLayer(layer.def, want)
      else if (layer.kind === 'style') { await mapbox.setStyle(layer, want); if (alive) earth.setPainters(earth.painters) }
      else if (layer.kind === 'points') {
        await points.setLayer(layer, want)
        try { await riders.setLayer(layer, want) } catch (e) { console.warn(`[globe] ${layer.id}: shapes failed:`, e) }
      }
      else {
        await mapbox.setLayer(layer, want)
        if (alive) earth.setPainters(earth.painters)               // tiles already painted lack (or still have) it
        if (layer.def?.raster?.followsTime) { if (want) timed.set(layer.id, null); else timed.delete(layer.id) }
        // Underground fungi, networks map: /inmotion's living threads (fungiThreads.js, an illustration seeded by
        // the measured density), drawn by its own class on the picture the wind streaks use.
        if (layer.id === 'fungi' && layer.def.measure === 'hyphae') {
          try {
            if (!want) await flow.setLayer({ id: 'fungi:threads' }, false)
            else {
              const [{ FungiThreadsLayer }, { loadFungiField }] = await Promise.all([import('../../systems/fungiThreads.js'), import('../../systems/fungiData.js')])
              const field = await loadFungiField('hyphae')
              await flow.setLayer({ id: 'fungi:threads' }, true, { field, make: (fmap, canvas) => {
                const t = new FungiThreadsLayer(fmap, canvas, field, () => mapbox.fungi()?.sampler('hyphae'))
                t._stop?.()                                             // stepped with the streaks, not by its own loop
                t._rebuild = () => { t.threads = []; t.sampler?.prepare(fmap) }      // the view moved: regrow for it
                t.setCount = () => {}; t._stopLoop = () => {}
                return t
              } })
            }
          } catch (e) { console.warn('[globe] fungi threads failed:', e) }
        }
      }
      if (want) shown.add(id); else shown.delete(id)
      // the basemap dims under a color wash (not under rain, which /inmotion leaves bright: `noDimmer`)
      const dim = [...shown].some((x) => { const l = catalog.find((c) => c.id === x); return l?.kind === 'grid' && !l.def.scalar?.noDimmer })
      if (mapbox.setDimmer(dim) && alive) earth.setPainters(earth.painters)
    } catch (e) { console.warn(`[globe] layer ${id} failed:`, e) }
    loading.delete(id)
    if (!alive) return
    const url = new URL(window.location.href)
    if (shown.size || site) url.searchParams.set('layers', [...shown].join(',')); else url.searchParams.delete('layers')
    window.history.replaceState(window.history.state, '', url)
    tell()
  }
  // A switch the viewer presses. /inmotion's rule on a turn-on (SystemsApp.jsx, toggleLayer): a wind-carried layer
  // (smoke, dust, PM2.5, carbon monoxide) also lights Wind, whose streaks show what is carrying it; fires and
  // wildfire smoke bring each other, and Wind. Each then switches off on its own. A layer named in the address
  // comes on alone, as there.
  const userSet = async (id, want) => {
    await setLayer(id, want)
    if (!want || !shown.has(id)) return
    const def = catalog?.find((l) => l.id === id)?.def
    const also = [...(def?.flow ? ['wind'] : []), ...(id === 'hotspots' ? ['smoke', 'wind'] : []), ...(id === 'smoke' ? ['hotspots'] : [])]
    for (const other of also) if (!shown.has(other)) await setLayer(other, true)
  }
  const ready = mapbox
    ? (site?.catalog ? site.catalog() : import('../layers/catalog.js').then(({ loadCatalog }) => loadCatalog())).then(async (list) => {
        catalog = list; tell()
        for (const id of asked) await setLayer(id, true)
        return list
      }).catch((e) => { console.warn('[globe] the layer catalog failed to load:', e); return [] })
    : Promise.resolve([])

  return {
    earth,
    mapbox,
    player,
    flow,
    points,
    riders,
    /** What the layers that are on show at a place, as a card item (tiles/readout.js); null when nothing does. */
    readAt: async (lon, lat, reachDeg, zoomNow) => {
      if (!catalog || !mapbox) return null
      if (catalog.some((l) => l.kind === 'style' && shown.has(l.id))) {
        // a website's own layers answer first, with its own popup
        // the zoom the viewer is showing when it knows it (the dome does); else the deepest tiles drawn so far
        const z = Math.min(16, Math.max(10, (mapbox.wholeZoom() ?? (Number.isFinite(zoomNow) ? zoomNow : (earth.stats?.deepest ?? 12) - 1))))
        const where = `${Math.abs(lat).toFixed(4)}°${lat < 0 ? 'S' : 'N'}, ${Math.abs(lon).toFixed(4)}°${lon < 0 ? 'W' : 'E'}`
        const wrap = (hit, n = 0) => hit && ({
          id: `reading:${lon.toFixed(5)},${lat.toFixed(5)}:${n}`, reading: true,
          sections: [{ layer: hit.layer, head: hit.label, big: hit.layer, alt: '', meta: '', html: hit.html, mount: hit.mount, wide: !!hit.wide,
            choices: hit.choices?.map((pick, k) => () => pick().then((h) => wrap(h, k + 1))), picks: hit.choiceNames,
            links: hit.sourceUrl ? [{ href: hit.sourceUrl, label: `Source: ${hit.sourceText} ↗` }] : [] }],
          geometry: { type: 'Point', coordinates: [lon, lat] },
          properties: { label: hit.label, value: null, color: hit.color || '#93c5fd',
            details: [{ name: 'Layer', value: hit.layer }, ...(hit.details || []), { name: 'Where', value: where }],
            source_text: hit.sourceText || '', source_url: hit.sourceUrl || '' },
        })
        const card = wrap(await mapbox.readStyle(lon, lat, z))
        if (card) return card
      }
      readout ||= createReadout({ catalog, isOn: (id) => shown.has(id), player, flow, points, riders, ground, mapbox, zoomNow: () => mapbox.wholeZoom() ?? earth.stats?.deepest ?? 0 })
      return readout.cardAt(lon, lat, reachDeg)
    },
    ready,
    get catalog() { return catalog },
    isOn: (id) => shown.has(id),
    isLoading: (id) => loading.has(id),
    setLayer: userSet,
    subscribe(fn) { heard.add(fn); return () => heard.delete(fn) },
    get layers() { return mapbox ? [...shown] : on },
    get credits() {
      const layers = mapbox
        ? (catalog || []).filter((l) => shown.has(l.id)).flatMap((l) => [l, ...(l.companion ? [l.companion] : [])]).map((l) => ({ name: l.name, text: l.source.name, url: l.source.url }))
        : on.map((id) => ({ name: PROOF_LAYERS[id].name, ...PROOF_LAYERS[id].credit }))
      // one credit per source: layers that share a source are named together (a site's own layers mostly do)
      const all = [...layers, ...(ground?.credits() || []), ...(riders?.credits() || [])], bySource = new Map()
      for (const c of all) { const k = `${c.text}|${c.url}`; if (bySource.has(k)) bySource.get(k).names.push(c.name); else bySource.set(k, { ...c, names: [c.name] }) }
      const merged = [...bySource.values()].map(({ names, ...c }) => ({ ...c, name: names.length > 2 ? `${names[0]} and ${names.length - 1} more` : names.join(', ') }))
      return [{ name: 'Map', ...(mapbox ? MAPBOX_CREDIT : IMAGERY.credit) }, ...merged]
    },
    dispose() { alive = false; heard.clear(); player?.dispose(); flow?.dispose(); points?.dispose(); ground?.dispose(); riders?.dispose(); mapbox?.dispose() },
  }
}
