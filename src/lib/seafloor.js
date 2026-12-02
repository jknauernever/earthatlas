// Seafloor depth, shared by every map that shows it (on by default on /ships, /shoreline, /shiptraffic, /happywhale,
// /spillrisk, /risks, /permits and /sanjuan-docks). One layer, one look: a depth tint with relief shading, nearly solid
// zoomed out and thinning to about 45% close in so docks, buoys and boats in the photo stay visible (see DEPTH_RAMP), and
// depth lines only at zoom 13 and closer (every 10 m, and every 2 m down to 20 m).
//
// Data comes in up to three stacked tiers, baked by scripts/bake-seafloor/bake.py into PMTiles archives that
// api/seafloor-tiles.js serves, plus an index.json naming them:
//   h  zooms 13-15  NOAA CUDEM 1/9 arc-second (the US waters of the Salish Sea)
//   m  zooms 8-13   Natural Resources Canada's 10 m west coast model (the whole Salish Sea)
//   g  zooms 0-8    GEBCO 2026 (the world)
// Each tier fills every pixel of its own tiles from the best source that has it, and the tier below leaves those tiles
// out, so two tints are never drawn over each other. An index without `tiers` (the first bake, 2026-12-01) is one tier.
//   depth tiles   each pixel holds the depth in tenths of a meter: depth = (R*65536 + G*256 + B) * 0.1, land = 0.
//                 Colored in the browser (Mapbox raster-color), and read directly for the depth under the pointer.
//   shade tiles   R = hillshade brightness 0-255 (180 = flat); B = which source the pixel's depth came from
//                 (SEAFLOOR_SOURCES ids), read for the credit under the pointer.
//   contours      vector tiles: layer `ct` every 10 m, layer `cs` every 2 m down to 20 m; each line has `elev` (negative meters).
// The sources measure depth from different zeros (NAVD88, Canadian chart datum, mean sea level). Nothing is shifted; the
// readout under the pointer names the source and its zero.
//
// Localhost reads a test bake from public/dev-data/seafloor. Production reads the index the seafloor-bake workflow
// publishes to Blob. Without an index the layer reports itself unavailable and no site shows its row.

import { liftShoreClippedAerials } from './localAerials.js'

const PROD_INDEX = 'https://fxj3imydg9misw9w.public.blob.vercel-storage.com/seafloor/index.json'
const INDEX_URL = import.meta.env.DEV ? '/dev-data/seafloor/index.json' : PROD_INDEX
const ORIGIN = typeof window !== 'undefined' ? window.location.origin : ''

export const SEAFLOOR_HUE = '#3f8fb0'
export const SEAFLOOR_CONTOURS_FROM = 13
export const CUDEM_URL = 'https://www.ncei.noaa.gov/metadata/geoportal/rest/metadata/item/gov.noaa.ngdc.mgg.dem:199919/html'
const NRCAN_URL = 'https://open.canada.ca/data/en/dataset/e6e11b99-f0cc-44f7-f5eb-3b995fb1637e'
const OGL_CANADA_URL = 'https://open.canada.ca/en/open-government-licence-canada'
const GEBCO_URL = 'https://www.gebco.net/data-products/gridded-bathymetry-data'

/** The sources by the id the shade tiles carry per pixel. `zero` is what each measures depth from. */
export const SEAFLOOR_SOURCES = {
  1: { short: 'NOAA CUDEM', credit: 'NOAA NCEI CUDEM 1/9 arc-second', href: CUDEM_URL, zero: 'the NAVD88 height zero',
    footer: { name: 'Continuously Updated Digital Elevation Model (CUDEM), 1/9 arc-second bathymetric-topographic tiles', href: CUDEM_URL,
      publisher: 'NOAA National Centers for Environmental Information', licence: 'Not subject to copyright protection within the United States', licenceHref: CUDEM_URL,
      method: 'The US waters of the Salish Sea, zoomed in. EarthAtlas reprojects each tile, keeps heights below zero as depth, and bakes depth tiles, relief shading and depth lines (every 10 m; every 2 m down to 20 m). Depths are below the NAVD88 height zero, not below low tide as on a nautical chart. Not for navigation.' } },
  2: { short: 'Natural Resources Canada', credit: 'Natural Resources Canada west coast model', href: NRCAN_URL, zero: 'Canadian chart datum',
    footer: { name: 'Canada west coast topo-bathymetric digital elevation model, version 2 (10 m)', href: NRCAN_URL,
      publisher: 'Natural Resources Canada, with Fisheries and Oceans Canada and the Canadian Hydrographic Service', licence: 'Open Government Licence - Canada', licenceHref: OGL_CANADA_URL,
      method: 'The Canadian waters of the Salish Sea, and all of it at mid zoom. Contains information licensed under the Open Government Licence - Canada. EarthAtlas bakes the same depth tiles, shading and depth lines from it. Depths are below the Canadian Hydrographic Service chart datum, a low-water level, so they read shallower than the US side at the border. Not for navigation.' } },
  3: { short: 'GEBCO 2026', credit: 'GEBCO 2026 Grid', href: GEBCO_URL, zero: 'mean sea level',
    footer: { name: 'GEBCO_2026 Grid, 15 arc-second global bathymetry', href: GEBCO_URL,
      publisher: 'GEBCO Compilation Group (International Hydrographic Organization and Intergovernmental Oceanographic Commission of UNESCO)', licence: 'Public domain', licenceHref: GEBCO_URL,
      method: 'Everywhere else, and when zoomed out. Cells are about 450 m wide; where no ship has measured the depth, GEBCO fills them with depth predicted from satellite gravity. Depths are below mean sea level. No depth lines are drawn from it. Not for navigation.' } },
}

/** The tiers of an index, bottom first. An index from before the tiers is one tier of CUDEM. */
export function seafloorTiers(index) {
  if (!index) return []
  if (!index.tiers) return [{ id: 'h', version: index.version, depth: 'depth', shade: 'shade', minzoom: index.minzoom, maxzoom: index.maxzoom, bounds: index.bounds, source: 1 }]
  const main = { g: 3, m: 2, h: 1 }
  return ['g', 'm', 'h'].filter((id) => index.tiers[id]).map((id) => ({ id, source: main[id], ...index.tiers[id] }))
}
/** Source ids an index can show, finest first. */
export function seafloorSourceIds(index) {
  const ids = new Set()
  for (const t of seafloorTiers(index)) { ids.add(t.source); if (t.id === 'h' && index.tiers) ids.add(2); if (t.id === 'm') ids.add(3) }
  return [...ids].sort()
}
/** What the row says the layer covers. */
export const seafloorArea = (index) => (index?.tiers?.g ? `World ocean; finest in the ${index.area || 'Salish Sea'}` : index?.area)

/** The "How this is sourced" section every site adds to its SourcesFooter while the layer is available. */
export const seafloorSourcesSection = (index) => ({ heading: 'Seafloor depth', sources: seafloorSourceIds(index).map((id) => SEAFLOOR_SOURCES[id].footer) })

let indexPromise = null
/** The bake's index.json, or null when there is no data here. */
export function loadSeafloorIndex() {
  if (!INDEX_URL) return Promise.resolve(null)
  if (!indexPromise) indexPromise = fetch(INDEX_URL).then((r) => (r.ok ? r.json() : null)).then((j) => (j && (j.files?.depth || j.tiers) ? j : null)).catch(() => null)
  return indexPromise
}
// Absolute, as Mapbox's worker needs for tile templates.
const tileUrl = (version, layer) => `${ORIGIN}/api/seafloor-tiles?l=${layer}&v=${version}&z={z}&x={x}&y={y}`

// Each tier is drawn as up to two sources. A tier stores no tile where the tier above takes over at its top zoom, and the
// endpoint answers those with an empty tile. Left in one source, Mapbox keeps the empty top-zoom tiles it loaded while
// zoomed in and draws them over the tier's own coarser tiles after zooming back out: a tint-less block where you had been
// looking (found on production 2026-12-02). So the top zoom, the only one with such holes, is a source of its own ('x'),
// shown only from the zoom where the tier above also starts; the zooms below it are whole and end there.
const TIER_IDS = ['g', 'gx', 'm', 'mx', 'h']
const LAYERS = [...TIER_IDS.map((t) => `seafloor-depth-${t}`), ...TIER_IDS.map((t) => `seafloor-shade-${t}`), 'seafloor-cs', 'seafloor-ct', 'seafloor-cs-l', 'seafloor-ct-l']
const SOURCES = [...TIER_IDS.map((t) => `seafloor-depth-${t}`), ...TIER_IDS.map((t) => `seafloor-shade-${t}`), 'seafloor-lines']

// Mapbox's raster-color read these tiles at 255/256 of their true value in the one-tile test (measured against the tile
// bytes, mapbox-gl 3.24), so the mix is scaled back. Re-measure after a mapbox-gl upgrade.
const K = 256 / 255
// How solid the tint is follows the depth and the zoom (Josh 2026-12-02). Zoomed out it is nearly solid everywhere (80% in
// the shallows to 92% in deep water), because the photo underneath has glare, cloud and straight joins between images that
// showed through as pale rectangles. From zoom 12 it thins, to 55% of that by zoom 15 (about 45% over the shallows, the
// look approved 2026-11-30), so docks, buoys and boats in the photo still show close in.
const DEPTH_RAMP = ['interpolate', ['linear'], ['raster-value'],
  0, 'rgba(0,0,0,0)', 0.3, 'rgba(63,143,176,0)', 0.6, 'rgba(63,143,176,0.8)', 10, 'rgba(47,122,156,0.85)', 30, 'rgba(34,98,127,0.9)',
  60, 'rgba(26,78,104,0.92)', 120, 'rgba(18,60,82,0.92)', 250, 'rgba(12,44,62,0.92)', 400, 'rgba(7,28,41,0.92)']
const DEPTH_OPACITY = ['interpolate', ['linear'], ['zoom'], 12, 1, 15, 0.55]
const SHADE_RAMP = ['interpolate', ['linear'], ['raster-value'],
  0, 'rgba(4,18,28,0.75)', 180, 'rgba(4,18,28,0)', 181, 'rgba(150,210,235,0)', 255, 'rgba(150,210,235,0.28)']
const LINE = '#9bd3ea'
const LABEL = { 'text-color': '#d6efff', 'text-halo-color': '#0b1220', 'text-halo-width': 1.2 }
const depthText = ['concat', ['to-string', ['abs', ['get', 'elev']]], ' m']

/** Under the style's roads and labels, so it sits over the photos and under everything a site draws. */
const slot = (map) => (map.getStyle()?.layers || []).find((l) => (l.type === 'line' || l.type === 'symbol') && !LAYERS.includes(l.id))?.id

/** The parts a tier is drawn as (see TIER_IDS): { id, tier, tileMin, tileMax, layerMin?, layerMax? }. */
function tierParts(tiers) {
  return tiers.flatMap((tier, i) => {
    const up = tiers[i + 1]
    // 256 px raster tiles: Mapbox rounds, so it draws tile zoom z from map zoom z - 1.5 (seen on screen 2026-12-02: zoom-13
    // tiles of the close-in tier were loaded at map zoom 11.8).
    if (!up || up.minzoom !== tier.maxzoom || tier.maxzoom <= tier.minzoom) return [{ id: tier.id, tier, tileMin: tier.minzoom, tileMax: tier.maxzoom }]
    const top = tier.maxzoom
    return [{ id: tier.id, tier, tileMin: tier.minzoom, tileMax: top - 1, layerMax: top - 1.5 }, { id: `${tier.id}x`, tier, tileMin: top, tileMax: top, layerMin: top - 1.5 }]
  })
}

/** Draw the layer (call on every style.load while it is on). Safe to call again: it re-seats the layers over the photos. */
export function addSeafloor(map, index) {
  if (!map || !index) return false
  const before = slot(map)
  const tiers = seafloorTiers(index)
  const parts = tierParts(tiers)
  const raster = (part, layer) => {
    const tier = part.tier, credit = SEAFLOOR_SOURCES[tier.source]
    return { type: 'raster', tiles: [tileUrl(tier.version, layer)], tileSize: 256, minzoom: part.tileMin, maxzoom: part.tileMax, ...(tier.bounds ? { bounds: tier.bounds } : {}),
      attribution: `<a href="${credit.href}" target="_blank" rel="noopener">Seafloor depth: ${credit.credit}</a>` }
  }
  for (const part of parts) {
    if (!map.getSource(`seafloor-depth-${part.id}`)) map.addSource(`seafloor-depth-${part.id}`, raster(part, part.tier.depth))
    if (!map.getSource(`seafloor-shade-${part.id}`)) map.addSource(`seafloor-shade-${part.id}`, raster(part, part.tier.shade))
  }
  const zooms = (part) => ({ ...(part.layerMin != null ? { minzoom: part.layerMin } : {}), ...(part.layerMax != null ? { maxzoom: part.layerMax } : {}) })
  const lines = index.files?.contours && index.contours
  if (lines && !map.getSource('seafloor-lines')) map.addSource('seafloor-lines', { type: 'vector', tiles: [tileUrl(index.version, 'contours')], bounds: index.contours.bounds || index.bounds,
    minzoom: index.contours.minzoom, maxzoom: index.contours.maxzoom })
  const fifty = ['==', ['%', ['get', 'elev'], 50], 0]
  const defs = [
    ...parts.map((part) => ({ id: `seafloor-depth-${part.id}`, type: 'raster', source: `seafloor-depth-${part.id}`, ...zooms(part), paint: { 'raster-fade-duration': 0, 'raster-opacity': DEPTH_OPACITY, 'raster-resampling': 'linear',
      'raster-color-mix': [255 * 6553.6 * K, 255 * 25.6 * K, 255 * 0.1 * K, 0], 'raster-color-range': [0, 400], 'raster-color': DEPTH_RAMP } })),
    // Shading eases to nothing by zoom 15 (Josh 2026-11-30): close in it exaggerates fine stripes in NOAA's grid, and the depth lines carry the shape there. The bake also smooths the elevation lightly before shading.
    // Only the red channel is read: blue carries the source id.
    ...parts.map((part) => ({ id: `seafloor-shade-${part.id}`, type: 'raster', source: `seafloor-shade-${part.id}`, ...zooms(part), paint: { 'raster-fade-duration': 0, 'raster-resampling': 'linear', 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 12.5, 1, 15, 0],
      'raster-color-mix': [255 * K, 0, 0, 0], 'raster-color-range': [0, 255], 'raster-color': SHADE_RAMP } })),
    ...(lines ? [
      { id: 'seafloor-cs', type: 'line', source: 'seafloor-lines', 'source-layer': 'cs', minzoom: SEAFLOOR_CONTOURS_FROM, paint: { 'line-color': LINE, 'line-opacity': 0.4, 'line-width': 0.5 } },
      { id: 'seafloor-ct', type: 'line', source: 'seafloor-lines', 'source-layer': 'ct', minzoom: SEAFLOOR_CONTOURS_FROM,
        paint: { 'line-color': LINE, 'line-opacity': ['case', fifty, 0.85, 0.45], 'line-width': ['case', fifty, 1.1, 0.6] } },
      { id: 'seafloor-cs-l', type: 'symbol', source: 'seafloor-lines', 'source-layer': 'cs', minzoom: 14.5, layout: { 'symbol-placement': 'line', 'symbol-spacing': 300, 'text-field': depthText, 'text-size': 10 }, paint: LABEL },
      { id: 'seafloor-ct-l', type: 'symbol', source: 'seafloor-lines', 'source-layer': 'ct', minzoom: SEAFLOOR_CONTOURS_FROM, layout: { 'symbol-placement': 'line', 'text-field': depthText, 'text-size': 11 }, paint: LABEL },
    ] : []),
  ]
  for (const def of defs) {
    if (map.getLayer(def.id)) map.moveLayer(def.id, before)
    else map.addLayer(def, before)
  }
  liftShoreClippedAerials(map)   // photos that fade out offshore sit over the tint, under the depth lines
  return true
}

export function removeSeafloor(map) {
  if (!map || !map.getStyle()) return
  for (const id of LAYERS) if (map.getLayer(id)) map.removeLayer(id)
  for (const id of SOURCES) if (map.getSource(id)) map.removeSource(id)
}

// ─── Depth under a point, read from the same tiles the map draws ────────────────────────────────────────────────────────
const tileCache = new Map()
function tilePixels(version, layer, z, x, y) {
  const key = `${layer}/${version}/${z}/${x}/${y}`
  if (!tileCache.has(key)) {
    tileCache.set(key, new Promise((resolve) => {
      const img = new Image()
      img.crossOrigin = 'anonymous'
      img.onload = () => {
        const c = document.createElement('canvas'); c.width = c.height = 256
        const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, 256, 256); resolve(g)
      }
      img.onerror = () => resolve(null)
      img.src = tileUrl(version, layer).replace('{z}', z).replace('{x}', x).replace('{y}', y)
    }))
    if (tileCache.size > 160) tileCache.delete(tileCache.keys().next().value)
  }
  return tileCache.get(key)
}
const tileAt = (lng, lat, z) => {
  const size = 2 ** z, rad = lat * Math.PI / 180
  return [(lng + 180) / 360 * size, (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2 * size]
}
const footprints = new WeakMap()
const inFootprint = (tier, lng, lat) => {
  if (!tier.footprint) return true
  if (!footprints.has(tier)) footprints.set(tier, new Set(tier.footprint))
  const [fx, fy] = tileAt(lng, lat, tier.footprintZoom)
  return footprints.get(tier).has(`${Math.floor(fx)}/${Math.floor(fy)}`)
}
/** The tier that draws a point at a zoom: the finest one whose zooms have started and whose footprint holds the point. */
function tierAt(index, lng, lat, z) {
  const tiers = seafloorTiers(index)
  for (let i = tiers.length - 1; i >= 0; i--) {
    const t = tiers[i]
    if (z < t.minzoom && i > 0) continue
    if (t.bounds && (lng < t.bounds[0] || lng > t.bounds[2] || lat < t.bounds[1] || lat > t.bounds[3])) continue
    if (inFootprint(t, lng, lat)) return t
  }
  return null
}

/** { depth, source } at a point: meters below the source's own zero (positive) and the SEAFLOOR_SOURCES id; null on land / outside the data. */
export async function seafloorDepthAt(index, lng, lat, zoom) {
  const tier = tierAt(index, lng, lat, Math.round(zoom))
  if (!tier) return null
  const z = Math.max(tier.minzoom, Math.min(tier.maxzoom, Math.round(zoom)))
  const [fx, fy] = tileAt(lng, lat, z), x = Math.floor(fx), y = Math.floor(fy)
  const px = Math.floor((fx % 1) * 256), py = Math.floor((fy % 1) * 256)
  const g = await tilePixels(tier.version, tier.depth, z, x, y)
  if (!g) return null
  const d = g.getImageData(px, py, 1, 1).data
  const depth = (d[0] * 65536 + d[1] * 256 + d[2]) * 0.1
  if (d[3] === 0 || depth <= 0) return null
  let source = tier.source
  if (index.sources) {     // bakes with tiers carry the source of every pixel in the shade tile's blue channel
    const s = await tilePixels(tier.version, tier.shade, z, x, y)
    const id = s ? s.getImageData(px, py, 1, 1).data[2] : 0
    if (SEAFLOOR_SOURCES[id]) source = id
  }
  return { depth, source }
}
