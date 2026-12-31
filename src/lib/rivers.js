// Rivers and streams with their names, shared by every EarthAtlas map (components/basemap/useRivers.js turns it on).
//
// Tiles: the national dataset `rivers` (docs/NATIONAL_DATA.md, scripts/national/rivers/build.py). Zoomed out they hold
// NHDPlus V2's main rivers; from zoom 11 the USGS 3DHP map with every creek. The archive never holds both at one zoom.
//
// Drawn under place names. When /inmotion's Flooding is on, its water, warnings and gauges stay on top of the lines.

import { nationalDataset, nationalTilesUrl } from './national/catalog.js'

const P = 'ea-river', SRC = `${P}s`
export const RIVER_LAYERS = [`${P}-edge`, `${P}-line`, `${P}-name`]
export const RIVER_COLOR = '#69b1ec'
export const RIVER_SOURCES = [
  { name: 'USGS 3DHP', url: 'https://www.usgs.gov/3d-hydrography-program/access-3dhp-data-products' },
  { name: 'NHDPlus V2 (USGS and EPA)', url: 'https://www.epa.gov/waterdata/nhdplus-national-hydrography-dataset-plus' },
]
/** The dataset's catalog entry, or null where it isn't published: then no map offers the layer. */
export const loadRivers = () => nationalDataset('rivers')

const order = ['get', 'o']
// Width by stream order (1 = a creek nothing flows into), growing with zoom.
const w = (small, step) => ['+', small, ['*', step, ['-', order, 1]]]
const width = (extra) => ['interpolate', ['linear'], ['zoom'], 4, ['+', extra, ['*', 0.13, order]], 8, ['+', extra, w(0.3, 0.28)], 11, ['+', extra, w(0.6, 0.38)], 15, ['+', extra, w(1.3, 0.75)]]

/** Where the lines go: under Flooding's drawings when it is on the map, else under the first place name. */
function slot(map) {
  const layers = map.getStyle()?.layers || []
  return (layers.find((l) => l.id === 'ea-flood-warn') || layers.find((l) => l.type === 'symbol' && !l.id.startsWith(P)))?.id
}

export function addRivers(map, entry) {
  if (!map?.getStyle() || !entry) return
  if (!map.getSource(SRC)) map.addSource(SRC, { type: 'vector', tiles: [nationalTilesUrl('rivers', entry.version)], minzoom: entry.minzoom, maxzoom: entry.maxzoom })
  const under = slot(map), layout = { 'line-cap': 'round', 'line-join': 'round' }
  const add = (def, before) => { if (!map.getLayer(def.id)) map.addLayer({ source: SRC, ...def }, before) }
  add({ id: RIVER_LAYERS[0], type: 'line', 'source-layer': 'r', layout, paint: { 'line-color': '#04182c', 'line-opacity': 0.7, 'line-width': width(1.6) } }, under)
  add({ id: RIVER_LAYERS[1], type: 'line', 'source-layer': 'r', layout, paint: { 'line-color': RIVER_COLOR, 'line-opacity': ['interpolate', ['linear'], order, 1, 0.6, 4, 0.8], 'line-width': width(0) } }, under)
  add({ id: RIVER_LAYERS[2], type: 'symbol', 'source-layer': 'names', minzoom: 6,
    layout: { 'symbol-placement': 'line', 'symbol-spacing': 320, 'symbol-sort-key': ['-', 0, order], 'text-field': ['get', 'n'], 'text-font': ['DIN Pro Italic', 'Arial Unicode MS Regular'],
      'text-size': ['interpolate', ['linear'], ['zoom'], 6, ['+', 9, ['*', 0.4, order]], 13, ['+', 11, ['*', 0.6, order]]], 'text-letter-spacing': 0.04, 'text-max-angle': 40, 'text-padding': 4 },
    paint: { 'text-color': '#bcdcf5', 'text-halo-color': '#06233f', 'text-halo-width': 1.4 } })
}
export function removeRivers(map) {
  if (!map?.getStyle()) return
  for (const id of RIVER_LAYERS) if (map.getLayer(id)) map.removeLayer(id)
  if (map.getSource(SRC)) map.removeSource(SRC)
}
/** Put the lines back in place when another layer was added over them, or Flooding came or went. */
export function seatRivers(map) {
  if (!map?.getStyle() || !map.getLayer(RIVER_LAYERS[1])) return
  const before = slot(map), ids = map.getStyle().layers.map((l) => l.id)
  if (ids[ids.indexOf(before) - 1] === RIVER_LAYERS[1]) return
  for (const id of RIVER_LAYERS.slice(0, 2)) map.moveLayer(id, before)
}

/** The river or stream under a screen point: { name, order }, the largest when several meet; null when there is none. */
export function riverAt(map, x, y, r = 5) {
  if (!map?.getLayer?.(RIVER_LAYERS[1])) return null
  const hits = map.queryRenderedFeatures([[x - r, y - r], [x + r, y + r]], { layers: [RIVER_LAYERS[1]] })
  if (!hits.length) return null
  const top = hits.reduce((a, b) => ((b.properties.o - a.properties.o || (b.properties.n ? 1 : 0) - (a.properties.n ? 1 : 0)) > 0 ? b : a)).properties
  return { name: top.n || null, order: top.o }
}
export const riverTitle = (hit) => hit.name || 'Stream with no name on the USGS map'
