/**
 * The finer regional grid some /inmotion layers switch to once zoomed in (`ground` in src/systems/layerDefs.js):
 * wildfire smoke becomes NOAA HRRR-Smoke's near-surface smoke over the US (3 km), ocean acidity becomes UW
 * LiveOcean's Salish Sea forecast (about 500 m). /inmotion swaps its one overlay to that grid past `minZoom`.
 *
 * Here the regional grid is colored once with the layer's own ground ramp and handed to the websites' map as a
 * picture pinned to the grid's box, from `minZoom` up. So it is part of every tile the map paints from that zoom
 * and of the curved screen's whole views. The global wash steps aside wherever the regional grid has data
 * (layerPlayer.setYield), as /inmotion never shows both.
 *
 * It shows the newest regional field, so it is on only while the time bar is at the newest data.
 */
const D2R = Math.PI / 180
const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * D2R) / 2))
const latOf = (y) => (2 * Math.atan(Math.exp(y)) - Math.PI / 2) / D2R
const MAX_W = 2048, MAX_H = 4096

/** Color a regional field into a canvas whose rows are evenly spaced on the map (web mercator), with its corners. */
function bake(field, lut, min, max) {
  const m = field.meta, n = lut.length / 4
  const west = ((m.lon0 + 540) % 360) - 180, east = west + (m.nLon - 1) * m.dLon
  const latA = m.lat0, latB = m.lat0 + (m.nLat - 1) * m.dLat
  const south = Math.max(-85, Math.min(latA, latB)), north = Math.min(85, Math.max(latA, latB))
  const y0 = mercY(north), y1 = mercY(south)
  const W = Math.min(MAX_W, m.nLon)
  const H = Math.max(2, Math.min(MAX_H, Math.round((W * (y0 - y1)) / ((east - west) * D2R))))
  const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H
  const ctx = canvas.getContext('2d'), img = ctx.createImageData(W, H), px = img.data
  for (let y = 0; y < H; y++) {
    const lat = latOf(y0 + ((y + 0.5) / H) * (y1 - y0))
    for (let x = 0; x < W; x++) {
      const s = field.sampleScalar(west + ((x + 0.5) / W) * (east - west), lat)
      if (!s) continue
      const k = Math.max(0, Math.min(n - 1, Math.round(((s.value - min) / (max - min)) * (n - 1)))) * 4, o = (y * W + x) * 4
      px[o] = lut[k]; px[o + 1] = lut[k + 1]; px[o + 2] = lut[k + 2]; px[o + 3] = lut[k + 3]
    }
  }
  ctx.putImageData(img, 0, 0)
  return { canvas, west, east, south, north, coordinates: [[west, north], [east, north], [east, south], [west, south]] }
}

export function createGroundLayers({ earth, mapbox, player, zoomNow = () => 0 }) {
  const entries = new Map()       // layer id → { id, g, baked, spec, on, shown }
  let gone = false
  const imageId = (id) => `ground-${id}`
  const atLive = () => !player.controller || player.controller.atLive
  function sync(e) {
    const show = e.on && atLive()
    if (show === e.shown) return
    e.shown = show
    mapbox.showImage(imageId(e.id), show)
    player.setYield(e.id, show ? e.spec : null)
    earth.setPainters(earth.painters)                       // tiles already painted lack (or still have) it
  }
  return {
    /** Switch a layer's regional grid on or off with the layer itself. Resolves when it is on the map. */
    async setLayer(layer, on) {
      const g = layer.def.ground
      if (!g) return
      let e = entries.get(layer.id)
      if (!e && on) {
        const [{ loadGridField }, { buildLut }] = await Promise.all([import('../../systems/windField.js'), import('../../systems/scalarOverlay.js')])
        const field = await loadGridField(g.dataset, g.expectKind)
        if (gone) return
        const stops = g.stops || layer.def.stops, legend = g.legend || layer.def.legend
        const baked = bake(field, buildLut(stops, legend.min, legend.max), legend.min, legend.max)
        const spec = { minzoom: g.minZoom ?? 5, west: baked.west, east: baked.east, south: baked.south, north: baked.north, sees: (lat, lng) => !!field.sampleScalar(lng, lat) }
        await mapbox.addImage(imageId(layer.id), baked.canvas, baked.coordinates, { minzoom: spec.minzoom, opacity: g.scalar?.opacity ?? layer.def.scalar?.opacity ?? 0.8 })
        if (gone) return
        entries.set(layer.id, e = { id: layer.id, g, baked, spec, field, on: false, shown: false })
      }
      if (!e) return
      e.on = on
      sync(e)
    },
    /** The regional grid's value at a point, where it is what is drawn there: { sample, meta } or null. */
    sample(id, lon, lat) {
      const e = entries.get(id)
      if (!e?.shown || zoomNow() < e.spec.minzoom) return null
      const sample = e.field.sampleScalar(lon, lat)
      return sample ? { sample, meta: e.field.meta } : null
    },
    /** What is on, for the credits: [{ name, text, url }]. */
    credits: () => [...entries.values()].filter((e) => e.shown).map((e) => ({ name: e.g.name, text: e.g.sourceName, url: e.g.sourceUrl })),
    /** Once a frame: the regional grid is the newest field, so it leaves while the time bar is in the past. */
    pump() { for (const e of entries.values()) sync(e) },
    dispose() { gone = true; entries.clear() },
  }
}
