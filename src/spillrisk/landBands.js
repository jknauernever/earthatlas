// Land near shore with oil on it: within 0.7 and within 2.6 miles (Josh 2026-12-27). One small picture per scenario holds the hour each
// ~100 m square of land gets that close in at least half the tests (bake_scenarios.py land_bands); the map colors it for the hour shown.
import { edgeLines, loadEdges } from './landEdges.js'

export const NEAR = '#b8860b'   // brownish mustard, one color at two strengths (Josh 2026-12-27: noxious, not natural)
export const FAR_OPACITY = 0.42, NEAR_OPACITY = 0.88
const SRC = 'sr-bands', LAYERS = [['sr-band-far', [0, 1, 0, 0], FAR_OPACITY], ['sr-band-near', [1, 0, 0, 0], NEAR_OPACITY]]
const seen = new WeakMap()   // map -> the picture it has
// Bold dots along each zone's inland edge: larger for the near zone. Dark underneath so they read on forest and on pale maps.
export const EDGE = '#ffab00', FAR_EDGE = '#f5d6a0'   // the far one paler, as its fill is (Josh 2026-12-27)
const EDGES = 'sr-band-edge', edged = new WeakMap()   // map -> { url, edges, v, src }
const byZone = (near, far) => ['case', ['get', 'near'], near, far]
const EMPTY = { type: 'FeatureCollection', features: [] }

function syncEdges(map, url, bands, v, pale) {
  if (!map.getSource(EDGES)) {
    map.addSource(EDGES, { type: 'geojson', data: EMPTY, tolerance: 0.2 })
    for (const id of ['case', 'dots']) map.addLayer({ id: `${EDGES}-${id}`, type: 'line', source: EDGES, layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-dasharray': id === 'case' ? [0, 1.2] : [0, 1.8] } }, 'sr-lots-hit')
  }
  const src = map.getSource(EDGES)
  let st = edged.get(map)
  if (st?.url !== url) {
    edged.set(map, st = { url }); src.setData(EMPTY)
    loadEdges(url, bands.corners).then((edges) => { st.edges = edges; if (edged.get(map) === st) st.draw?.() }).catch(() => { if (edged.get(map) === st) edged.delete(map) })
  }
  st.draw = () => {
    const s = map.getSource(EDGES)
    if (!s || !st.edges || (st.src === s && st.v === v)) return
    st.src = s; st.v = v; s.setData(edgeLines(st.edges, v))
  }
  st.draw()
  const w = (k) => ['interpolate', ['linear'], ['zoom'], 7, byZone(1.3 * k, 1.1 * k), 10, byZone(2.4 * k, 2 * k), 14, byZone(4 * k, 3.4 * k)]
  map.setPaintProperty(`${EDGES}-case`, 'line-width', w(1.5)); map.setPaintProperty(`${EDGES}-dots`, 'line-width', w(1))
  map.setPaintProperty(`${EDGES}-case`, 'line-color', pale ? '#ffffff' : '#1c1200'); map.setPaintProperty(`${EDGES}-dots`, 'line-color', pale ? byZone('#6b4300', '#a8782a') : byZone(EDGE, FAR_EDGE))
}

export function syncBands(map, { url, bands, h, on, pale, dim }) {
  const edgeIds = [`${EDGES}-case`, `${EDGES}-dots`]
  for (const id of edgeIds) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on && bands ? 'visible' : 'none')
  if (!on || !bands) { for (const [id] of LAYERS) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'none'); return }
  const src = map.getSource(SRC)
  if (!src) {
    map.addSource(SRC, { type: 'image', url, coordinates: bands.corners })
    for (const [id, mix] of LAYERS) map.addLayer({ id, type: 'raster', source: SRC, paint: { 'raster-color-mix': mix, 'raster-color-range': [0, 1], 'raster-color': shade(1), 'raster-resampling': 'nearest', 'raster-fade-duration': 0 } }, 'sr-lots-hit')
  } else if (seen.get(map) !== url) src.updateImage({ url, coordinates: bands.corners })
  seen.set(map, url)
  // A 15-day spill has more hours than the picture has steps, so some steps hold two hours. A step lights once both have passed: never early,
  // at most an hour late (Josh 2026-12-28: land was lit at 0 hours). Before the first step nothing shows.
  const v = Math.floor((h + 1) * bands.scale + 1e-9)
  if (v < 1) { for (const id of [...edgeIds, ...LAYERS.map(([l]) => l)]) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'none'); return }
  for (const [id, , full] of LAYERS) {
    const opacity = full * (dim ? 0.35 : 1)   // a habitat is open: its shapes come first
    map.setLayoutProperty(id, 'visibility', 'visible'); map.setPaintProperty(id, 'raster-color', shade(v))
    map.setPaintProperty(id, 'raster-opacity', ['interpolate', ['linear'], ['zoom'], 12, opacity, 15, opacity * 0.35])
  }
  syncEdges(map, url, bands, v, pale)
  for (const id of edgeIds) map.setPaintProperty(id, 'line-opacity', dim ? 0.4 : 1)
}
// stored value: 0 = never, else 1 + hour * scale; v is at least 1
const shade = (v) => ['step', ['raster-value'], 'rgba(0,0,0,0)', 0.5 / 255, NEAR, (v + 0.5) / 255, 'rgba(0,0,0,0)']
