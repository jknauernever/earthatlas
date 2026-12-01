// Seafloor depth, shared by every map that shows it (/ships, /shiptraffic, /spillrisk). One layer, one look (Josh 2026-11-30):
// a 45% see-through depth tint with relief shading, so docks, buoys and boats in the photo stay visible, and depth lines only
// at zoom 13 and closer (every 10 m, and every 2 m down to 20 m).
//
// Data: NOAA NCEI CUDEM 1/9 arc-second, baked by scripts/bake-seafloor/bake.py into three PMTiles archives that
// api/seafloor-tiles.js serves, plus an index.json naming them:
//   depth tiles   each pixel holds the depth in tenths of a meter: depth = (R*65536 + G*256 + B) * 0.1, land = 0.
//                 Colored in the browser (Mapbox raster-color), and read directly for the depth under the pointer.
//   shade tiles   hillshade brightness 0-255 (180 = flat); the browser draws dark as shadow and bright as highlight.
//   contours      vector tiles: layer `ct` every 10 m, layer `cs` every 2 m down to 20 m; each line has `elev` (negative meters).
// Depths are below the NAVD88 height zero, not below low tide as on a nautical chart.
//
// Localhost reads a test bake from public/dev-data/seafloor (a couple of CUDEM tiles). Production reads the index the
// seafloor-bake workflow publishes to Blob. Until a bake has been published there is no index, the layer reports itself
// unavailable, and no site shows its row.

const PROD_INDEX = 'https://fxj3imydg9misw9w.public.blob.vercel-storage.com/seafloor/index.json'
const INDEX_URL = import.meta.env.DEV ? '/dev-data/seafloor/index.json' : PROD_INDEX
const ORIGIN = typeof window !== 'undefined' ? window.location.origin : ''

export const SEAFLOOR_HUE = '#3f8fb0'
export const SEAFLOOR_CONTOURS_FROM = 13
export const CUDEM_URL = 'https://www.ncei.noaa.gov/metadata/geoportal/rest/metadata/item/gov.noaa.ngdc.mgg.dem:199919/html'
export const SEAFLOOR_CREDIT = 'NOAA NCEI CUDEM 1/9 arc-second'

/** The "How this is sourced" section every site adds to its SourcesFooter while the layer is available. */
export const SEAFLOOR_SOURCES_SECTION = {
  heading: 'Seafloor depth',
  sources: [
    { name: 'Continuously Updated Digital Elevation Model (CUDEM), 1/9 arc-second bathymetric-topographic tiles', href: CUDEM_URL,
      publisher: 'NOAA National Centers for Environmental Information', licence: 'Not subject to copyright protection within the United States', licenceHref: CUDEM_URL,
      method: 'EarthAtlas reprojects each tile, keeps heights below zero as depth, and bakes depth tiles, relief shading and depth lines (every 10 m; every 2 m down to 20 m). Depths are below the NAVD88 height zero, not below low tide as on a nautical chart. Not for navigation.' },
  ],
}

let indexPromise = null
/** The bake's index.json, or null when there is no data here (production, or a checkout without the test bake). */
export function loadSeafloorIndex() {
  if (!INDEX_URL) return Promise.resolve(null)
  if (!indexPromise) indexPromise = fetch(INDEX_URL).then((r) => (r.ok ? r.json() : null)).then((j) => (j && j.files?.depth ? j : null)).catch(() => null)
  return indexPromise
}
// Absolute, as Mapbox's worker needs for tile templates.
const tileUrl = (index, layer) => `${ORIGIN}/api/seafloor-tiles?l=${layer}&v=${index.version}&z={z}&x={x}&y={y}`

const LAYERS = ['seafloor-depth', 'seafloor-shade', 'seafloor-cs', 'seafloor-ct', 'seafloor-cs-l', 'seafloor-ct-l']
const SOURCES = ['seafloor-depth', 'seafloor-shade', 'seafloor-lines']

// Mapbox's raster-color read these tiles at 255/256 of their true value in the one-tile test (measured against the tile
// bytes, mapbox-gl 3.24), so the mix is scaled back. Re-measure after a mapbox-gl upgrade.
const K = 256 / 255
const DEPTH_RAMP = ['interpolate', ['linear'], ['raster-value'],
  0, 'rgba(0,0,0,0)', 0.3, 'rgba(63,143,176,0)', 0.6, 'rgba(63,143,176,1)', 10, 'rgba(47,122,156,1)', 30, 'rgba(34,98,127,1)',
  60, 'rgba(26,78,104,1)', 120, 'rgba(18,60,82,1)', 250, 'rgba(12,44,62,1)', 400, 'rgba(7,28,41,1)']
const SHADE_RAMP = ['interpolate', ['linear'], ['raster-value'],
  0, 'rgba(4,18,28,0.75)', 180, 'rgba(4,18,28,0)', 181, 'rgba(150,210,235,0)', 255, 'rgba(150,210,235,0.28)']
const LINE = '#9bd3ea'
const LABEL = { 'text-color': '#d6efff', 'text-halo-color': '#0b1220', 'text-halo-width': 1.2 }
const depthText = ['concat', ['to-string', ['abs', ['get', 'elev']]], ' m']

/** Under the style's roads and labels, so it sits over the photos and under everything a site draws. */
const slot = (map) => (map.getStyle()?.layers || []).find((l) => (l.type === 'line' || l.type === 'symbol') && !LAYERS.includes(l.id))?.id

/** Draw the layer (call on every style.load while it is on). Safe to call again: it re-seats the layers over the photos. */
export function addSeafloor(map, index) {
  if (!map || !index) return false
  const before = slot(map)
  const tiles = (layer) => ({ type: 'raster', tiles: [tileUrl(index, layer)], tileSize: 256, minzoom: index.minzoom, maxzoom: index.maxzoom, bounds: index.bounds,
    attribution: `<a href="${CUDEM_URL}" target="_blank" rel="noopener">Seafloor depth: ${SEAFLOOR_CREDIT}</a>` })
  if (!map.getSource('seafloor-depth')) map.addSource('seafloor-depth', tiles('depth'))
  if (!map.getSource('seafloor-shade')) map.addSource('seafloor-shade', tiles('shade'))
  if (!map.getSource('seafloor-lines')) map.addSource('seafloor-lines', { type: 'vector', tiles: [tileUrl(index, 'contours')], bounds: index.bounds,
    minzoom: index.contours.minzoom, maxzoom: index.contours.maxzoom })
  const fifty = ['==', ['%', ['get', 'elev'], 50], 0]
  const defs = [
    { id: 'seafloor-depth', type: 'raster', source: 'seafloor-depth', paint: { 'raster-fade-duration': 0, 'raster-opacity': 0.45, 'raster-resampling': 'linear',
      'raster-color-mix': [255 * 6553.6 * K, 255 * 25.6 * K, 255 * 0.1 * K, 0], 'raster-color-range': [0, 400], 'raster-color': DEPTH_RAMP } },
    // Shading eases to nothing by zoom 15 (Josh 2026-11-30): close in it exaggerates fine stripes in NOAA's grid, and the depth lines carry the shape there. The bake also smooths the elevation lightly before shading.
    { id: 'seafloor-shade', type: 'raster', source: 'seafloor-shade', paint: { 'raster-fade-duration': 0, 'raster-resampling': 'linear', 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 12.5, 1, 15, 0],
      'raster-color-mix': [255 * K, 0, 0, 0], 'raster-color-range': [0, 255], 'raster-color': SHADE_RAMP } },
    { id: 'seafloor-cs', type: 'line', source: 'seafloor-lines', 'source-layer': 'cs', minzoom: SEAFLOOR_CONTOURS_FROM, paint: { 'line-color': LINE, 'line-opacity': 0.4, 'line-width': 0.5 } },
    { id: 'seafloor-ct', type: 'line', source: 'seafloor-lines', 'source-layer': 'ct', minzoom: SEAFLOOR_CONTOURS_FROM,
      paint: { 'line-color': LINE, 'line-opacity': ['case', fifty, 0.85, 0.45], 'line-width': ['case', fifty, 1.1, 0.6] } },
    { id: 'seafloor-cs-l', type: 'symbol', source: 'seafloor-lines', 'source-layer': 'cs', minzoom: 14.5, layout: { 'symbol-placement': 'line', 'symbol-spacing': 300, 'text-field': depthText, 'text-size': 10 }, paint: LABEL },
    { id: 'seafloor-ct-l', type: 'symbol', source: 'seafloor-lines', 'source-layer': 'ct', minzoom: SEAFLOOR_CONTOURS_FROM, layout: { 'symbol-placement': 'line', 'text-field': depthText, 'text-size': 11 }, paint: LABEL },
  ]
  for (const def of defs) {
    if (map.getLayer(def.id)) map.moveLayer(def.id, before)
    else map.addLayer(def, before)
  }
  return true
}

export function removeSeafloor(map) {
  if (!map || !map.getStyle()) return
  for (const id of LAYERS) if (map.getLayer(id)) map.removeLayer(id)
  for (const id of SOURCES) if (map.getSource(id)) map.removeSource(id)
}

// ─── Depth under a point, read from the same depth tile the map draws ───────────────────────────────────────────────────
const tileCache = new Map()
function tilePixels(index, z, x, y) {
  const key = `${index.version}/${z}/${x}/${y}`
  if (!tileCache.has(key)) {
    tileCache.set(key, new Promise((resolve) => {
      const img = new Image()
      img.crossOrigin = 'anonymous'
      img.onload = () => {
        const c = document.createElement('canvas'); c.width = c.height = 256
        const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0); resolve(g)
      }
      img.onerror = () => resolve(null)
      img.src = tileUrl(index, 'depth').replace('{z}', z).replace('{x}', x).replace('{y}', y)
    }))
    if (tileCache.size > 80) tileCache.delete(tileCache.keys().next().value)
  }
  return tileCache.get(key)
}

/** Depth in meters (positive, below NAVD88 zero) at a point, or null on land / outside the data. */
export async function seafloorDepthAt(index, lng, lat, zoom) {
  const [w, s, e, n] = index.bounds
  if (lng < w || lng > e || lat < s || lat > n) return null
  const z = Math.max(index.minzoom, Math.min(index.maxzoom, Math.round(zoom))), size = 2 ** z
  const fx = (lng + 180) / 360 * size, rad = lat * Math.PI / 180
  const fy = (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2 * size
  const g = await tilePixels(index, z, Math.floor(fx), Math.floor(fy))
  if (!g) return null
  const d = g.getImageData(Math.floor((fx % 1) * 256), Math.floor((fy % 1) * 256), 1, 1).data
  const depth = (d[0] * 65536 + d[1] * 256 + d[2]) * 0.1
  return d[3] === 0 || depth <= 0 ? null : depth
}
