// Opening a habitat lights up its shapes on the map (Josh 2026-12-27). The shapes are the ones the counts use: scripts/spillrisk/build_habitat_shapes.py.
// Whatever is open calls useLit(theme id): the right-hand box, or a row in the place card. The latest one opened wins.
import { useEffect, useSyncExternalStore } from 'react'

export const LIT = '#5dffd2', LIT_PALE = '#00705c'   // mint: no other layer uses it, and it reads on rust, crimson and mustard
const SRC = 'sr-habitat', VERSION = '2026-12-28.1', LAYERS = ['fill', 'hatch', 'case', 'line', 'dot'].map((k) => `${SRC}-${k}`)
export const LIT_HITS = LAYERS.filter((l) => /fill|line|dot/.test(l))
const BIG = ['homes', 'value', 'roads']   // large, so in a tile file of their own
const FEW = ['water', 'sea-water', 'fire', 'ferry']
/** What is on land, by the panel's row id (sjc, wa-, bc- or map-). B.C. homes are known by neighborhood only, so there is nothing to draw. */
export const landLit = (id) => (/^bc-homes/.test(id) ? null : id.replace(/^(wa|bc|map)-/, ''))
export const isLand = (id) => id === 'parks' || BIG.includes(id) || FEW.includes(id)
let open = []
const subs = new Set(), tell = () => subs.forEach((f) => f())
const current = () => open.at(-1)?.id || null

export function useLit(id, name) {
  useEffect(() => {
    if (!id) return
    const mine = { id, name }
    open = [...open, mine]; tell()
    return () => { open = open.filter((x) => x !== mine); tell() }
  }, [id, name])
}
const litName = () => open.at(-1)?.name || ''
export const useLitNow = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f) }, current)

/** Slanted stripes: a flat tint over open water (orca habitat covers nearly all of it) just looks like water (Josh 2026-12-27) */
function stripes(map, color) {
  const id = `${SRC}-${color}`, n = 24
  if (!map.hasImage(id)) {
    const x = Object.assign(document.createElement('canvas'), { width: n, height: n }).getContext('2d')
    x.strokeStyle = color; x.lineWidth = 4
    for (const d of [-n, 0, n]) { x.beginPath(); x.moveTo(d - 4, n + 4); x.lineTo(d + n + 4, -4); x.stroke() }
    map.addImage(id, x.getImageData(0, 0, n, n), { pixelRatio: 2 })
  }
  return id
}
/** Draw this habitat's shapes (null = none). Safe to call after every style change. */
export function syncLit(map, id, pale) {
  const on = map.getLayer(LAYERS[0])
  if (on && map.getLayer(LAYERS[0]).sourceLayer !== id) LAYERS.forEach((l) => map.removeLayer(l))
  if (!id) return
  const data = BIG.includes(id) ? 'salish-land' : 'salish-habitats', src = `${SRC}-${data}`
  if (!map.getSource(src)) map.addSource(src, { type: 'vector', tiles: [`${window.location.origin}/api/national-tiles?d=${data}&v=${VERSION}&z={z}&x={x}&y={y}`], minzoom: 5, maxzoom: 13 })
  if (!map.getLayer(LAYERS[0])) {
    const of = { source: src, 'source-layer': id }, few = FEW.includes(id), poly = ['==', ['geometry-type'], 'Polygon'], notDot = ['!=', ['geometry-type'], 'Point'], w = (k) => ['interpolate', ['linear'], ['zoom'], 7, 1.8 * k, 10, 2.6 * k, 14, 3.4 * k]
    map.addLayer({ id: LAYERS[0], type: 'fill', ...of, filter: poly, paint: { 'fill-opacity': 0.16, 'fill-antialias': false } }, 'sr-place')
    map.addLayer({ id: LAYERS[1], type: 'fill', ...of, filter: poly, paint: { 'fill-opacity': 0.55, 'fill-antialias': false } }, 'sr-place')
    map.addLayer({ id: LAYERS[2], type: 'line', ...of, filter: notDot, layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-width': w(2), 'line-opacity': 0.6 } }, 'sr-place')
    map.addLayer({ id: LAYERS[3], type: 'line', ...of, filter: notDot, layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-width': w(id === 'roads' ? 0.45 : 1) } }, 'sr-place')
    map.addLayer({ id: LAYERS[4], type: 'circle', ...of, filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 7, few ? 3 : 0.8, 10, few ? 5.5 : 1.6, 13, few ? 8 : 4, 16, few ? 11 : 7], 'circle-stroke-width': few ? 1.5 : ['interpolate', ['linear'], ['zoom'], 10, 0, 13, 1] } }, 'sr-place')
  }
  const c = pale ? LIT_PALE : LIT
  document.documentElement.style.setProperty('--sr-lit', c)   // the keys in the panels follow the map
  map.setPaintProperty(LAYERS[0], 'fill-color', c); map.setPaintProperty(LAYERS[3], 'line-color', c); map.setPaintProperty(LAYERS[4], 'circle-color', c)
  map.setPaintProperty(LAYERS[1], 'fill-pattern', stripes(map, c))
  const edge = pale ? '#ffffff' : '#04211b'
  map.setPaintProperty(LAYERS[2], 'line-color', edge); map.setPaintProperty(LAYERS[4], 'circle-stroke-color', edge)
}
/** What the pointer is on: the habitat's name, or the station's or dock's own */
export const litAt = (feats) => { const f = feats.find((x) => x.layer.id.startsWith(SRC)); return f ? [litName(), f.properties.n].filter(Boolean) : null }
