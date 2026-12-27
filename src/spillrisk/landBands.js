// Land near shore with oil on it: within 0.7 and within 2.6 miles (Josh 2026-12-27). One small picture per scenario holds the hour each
// ~100 m square of land gets that close in at least half the tests (bake_scenarios.py land_bands); the map colors it for the hour shown.
export const NEAR = '#b8860b'   // brownish mustard, one color at two strengths (Josh 2026-12-27: noxious, not natural)
export const FAR_OPACITY = 0.42, NEAR_OPACITY = 0.88
const SRC = 'sr-bands', LAYERS = [['sr-band-far', [0, 1, 0, 0], FAR_OPACITY], ['sr-band-near', [1, 0, 0, 0], NEAR_OPACITY]]
const seen = new WeakMap()   // map -> the picture it has

export function syncBands(map, { url, bands, h, on }) {
  if (!on || !bands) { for (const [id] of LAYERS) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'none'); return }
  const src = map.getSource(SRC)
  if (!src) {
    map.addSource(SRC, { type: 'image', url, coordinates: bands.corners })
    for (const [id, mix] of LAYERS) map.addLayer({ id, type: 'raster', source: SRC, paint: { 'raster-color-mix': mix, 'raster-color-range': [0, 1], 'raster-color': shade(1), 'raster-resampling': 'nearest', 'raster-fade-duration': 0 } }, 'sr-lots-hit')
  } else if (seen.get(map) !== url) src.updateImage({ url, coordinates: bands.corners })
  seen.set(map, url)
  const v = 1 + Math.floor(h * bands.scale)
  for (const [id, , opacity] of LAYERS) {
    map.setLayoutProperty(id, 'visibility', 'visible'); map.setPaintProperty(id, 'raster-color', shade(v))
    map.setPaintProperty(id, 'raster-opacity', ['interpolate', ['linear'], ['zoom'], 12, opacity, 15, opacity * 0.35])
  }
}
// stored value: 0 = never, else 1 + hour * scale; v is at least 1
const shade = (v) => ['step', ['raster-value'], 'rgba(0,0,0,0)', 0.5 / 255, NEAR, (v + 0.5) / 255, 'rgba(0,0,0,0)']
