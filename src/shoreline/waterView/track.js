/**
 * The Immersive Shoreline View on the map page itself (the viewer is WaterView.jsx):
 *   - the photo track as a map layer (a line and a dot per photo; a click opens the view there),
 *   - the photo that shows a given spot best, for the "see it in the immersive view" link on popups.
 * Only published tours are here (earthviews.js: the manifest, and the tours near the view).
 */
import { useEffect, useState } from 'react'
import { raiseCollectionLayers } from '../../collections/collections.js'
import { loadManifest, loadOverview, loadTours, toursIn, toLocal, shoreSegments, behindLand } from './earthviews.js'

const LOAD_FROM_ZOOM = 12   // photos are loaded for the tours in view from here in (their dots show from 14)
/**
 * The Immersive Shoreline View's data for a map page: the published tours (manifest), their tracks for the map
 * (overview), and the photos of the tours in view once zoomed in (scenes; null until some are loaded).
 * `view` is the page's camera state ({ lat, lng, zoom }); it only signals that the map moved.
 */
export function useImmersive(enabled, mapRef, view) {
  const [manifest, setManifest] = useState(null)
  const [overview, setOverview] = useState(null)
  const [scenes, setScenes] = useState(null)
  useEffect(() => {
    if (!enabled) return undefined
    let live = true
    loadManifest().then((m) => { if (live && m.tours.length) setManifest(m) }).catch(() => {})
    loadOverview().then((o) => { if (live) setOverview(o) }).catch(() => {})
    return () => { live = false }
  }, [enabled])
  const key = view ? `${view.lat.toFixed(3)},${view.lng.toFixed(3)},${view.zoom.toFixed(1)}` : ''
  useEffect(() => {
    const map = mapRef.current
    if (!manifest || !map || map.getZoom() < LOAD_FROM_ZOOM) return undefined
    let live = true
    const b = map.getBounds()
    const nos = toursIn(manifest, [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]).map((t) => t.no)
    if (nos.length) loadTours(nos).then((list) => { if (live && list.length) setScenes(list) })
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manifest, key])
  return { manifest, overview, scenes }
}

export const IV_HUE = '#38bdf8'
export const IV_HIT_LAYER = 'iv-pts'
export const IV_STRETCH_LAYER = 'iv-tour'   // zoomed out: one marker per tour
const SRC = 'iv-track', SRC_PTS = 'iv-photos'

/**
 * Draws the layer while `on`: every published tour's track, a marker per tour when zoomed out (a click zooms to it),
 * and a dot per photo once zoomed in. A click on a photo's dot is the page's to handle (trackHit), with whatever else
 * is there.
 */
export function useImmersiveTrack(mapRef, { on, overview, scenes, styleLoads }) {
  useEffect(() => {
    const map = mapRef.current
    if (!map || !on || !overview) return undefined
    const data = { type: 'FeatureCollection', features: [
      ...overview.features.map((f) => ({ ...f, properties: { ...f.properties, kind: 'line' } })),
      ...overview.features.map((f) => {
        const line = f.geometry.coordinates.reduce((a, c) => (c.length > a.length ? c : a), []), n = f.properties.n
        return { type: 'Feature', properties: { kind: 'tour', label: `${n.toLocaleString('en-US')} photos`, day: `in ${f.properties.year}`, year: f.properties.year }, geometry: { type: 'Point', coordinates: line[line.length >> 1] } }
      }).filter((f) => f.geometry.coordinates),
    ] }
    if (!map.getSource(SRC)) map.addSource(SRC, { type: 'geojson', data })
    if (!map.getSource(SRC_PTS)) map.addSource(SRC_PTS, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
    if (!map.getLayer('iv-line')) {
      map.addLayer({ id: 'iv-line-halo', type: 'line', source: SRC, filter: ['==', ['get', 'kind'], 'line'], paint: { 'line-color': '#0f172a', 'line-width': ['interpolate', ['linear'], ['zoom'], 7, 2.5, 12, 5], 'line-opacity': 0.55 } })
      map.addLayer({ id: 'iv-line', type: 'line', source: SRC, filter: ['==', ['get', 'kind'], 'line'], paint: { 'line-color': IV_HUE, 'line-width': ['interpolate', ['linear'], ['zoom'], 7, 1.2, 12, 2.5] } })
      map.addLayer({ id: IV_HIT_LAYER, type: 'circle', source: SRC_PTS, minzoom: 14,
        paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 14, 2, 17, 5], 'circle-color': '#ffffff', 'circle-stroke-color': IV_HUE, 'circle-stroke-width': 1.5 } })
      // Zoomed out, a tour's track is too short to see: a marker stands for it, and a click zooms to it
      map.addLayer({ id: IV_STRETCH_LAYER, type: 'circle', source: SRC, filter: ['==', ['get', 'kind'], 'tour'], maxzoom: 11,
        paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 3, 11, 6], 'circle-color': IV_HUE, 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.5 } })
    }
    raiseCollectionLayers(map)   // collection pins stay on top of the layers just added
    const zoomTo = (e) => { const f = e.features?.[0]; if (f) map.easeTo({ center: f.geometry.coordinates, zoom: 14.5 }) }
    const enter = () => { map.getCanvas().style.cursor = 'pointer' }
    const leave = () => { map.getCanvas().style.cursor = '' }
    map.on('mouseenter', IV_HIT_LAYER, enter); map.on('mouseleave', IV_HIT_LAYER, leave)
    map.on('click', IV_STRETCH_LAYER, zoomTo); map.on('mouseenter', IV_STRETCH_LAYER, enter); map.on('mouseleave', IV_STRETCH_LAYER, leave)
    return () => {
      map.off('mouseenter', IV_HIT_LAYER, enter); map.off('mouseleave', IV_HIT_LAYER, leave)
      map.off('click', IV_STRETCH_LAYER, zoomTo); map.off('mouseenter', IV_STRETCH_LAYER, enter); map.off('mouseleave', IV_STRETCH_LAYER, leave)
      if (!map.getStyle?.()) return
      for (const id of [IV_HIT_LAYER, IV_STRETCH_LAYER, 'iv-line', 'iv-line-halo']) if (map.getLayer(id)) map.removeLayer(id)
      for (const id of [SRC, SRC_PTS]) if (map.getSource(id)) map.removeSource(id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapRef, on, overview, styleLoads])
  // The photo dots: the tours loaded for the view. Where two years cover the same shore the newer is drawn on top.
  useEffect(() => {
    const map = mapRef.current, src = on && map?.getSource?.(SRC_PTS)
    if (!src) return
    src.setData({ type: 'FeatureCollection', features: [...(scenes || [])].sort((a, b) => a.year - b.year).map((x) => ({ type: 'Feature', properties: { id: x.id, year: x.year }, geometry: { type: 'Point', coordinates: [x.lng, x.lat] } })) })
  }, [mapRef, on, overview, scenes, styleLoads])
}

/** The photo dot a click landed on (the nearest within 8 px) as { id, year }, or null. */
export function trackHit(map, point) {
  if (!map.getLayer(IV_HIT_LAYER)) return null
  let best = null, bd = Infinity
  for (const f of map.queryRenderedFeatures([[point.x - 8, point.y - 8], [point.x + 8, point.y + 8]], { layers: [IV_HIT_LAYER] })) {
    // The nearest dot; of two years at about the same spot, the newer
    const at = map.project(f.geometry.coordinates), d = Math.hypot(at.x - point.x, at.y - point.y) - (f.properties.year - 2000) * 0.2
    if (d < bd) { bd = d; best = { id: f.properties.id, year: f.properties.year } }
  }
  return best
}

const REACH = 300   // meters: a photo farther than this from a spot is not offered for it
/**
 * The photo that shows a spot best: the nearest one, within REACH, whose line of sight to the spot runs over water.
 * A spot on land (a click inside a lot, a pin above the beach) is first moved to the nearest point of the shoreline
 * within 150 m when it cannot be seen itself. shoreLines: Friends' shoreline geology lines, [[lng,lat]…] each.
 * Returns { scene, lng, lat } (where the view should face) or null when no photo shows it.
 */
export function bestScene(scenes, shoreLines, lng, lat) {
  if (!scenes?.length) return null
  const tryAt = (x, y) => {
    // Best is a photo standing back about 40 m (the item fills the view without the camera sitting on top of it),
    // and one whose heading was measured from the sun rather than taken from the boat's track
    // (c.s.sunHeading), and of two years the newer
    const newest = scenes.reduce((y, s) => Math.max(y, s.year), 0)
    const cost = (c) => Math.abs(c.d - 40) + (c.s.sunHeading == null ? 100 : 0) + (newest - c.s.year) * 15
    const dLat = REACH / 110574, dLng = REACH / (111320 * Math.cos(y * Math.PI / 180))
    const near = scenes.filter((s) => Math.abs(s.lat - y) <= dLat && Math.abs(s.lng - x) <= dLng).map((s) => ({ s, d: Math.hypot(...toLocal(s, x, y)) })).filter((c) => c.d <= REACH).sort((a, b) => cost(a) - cost(b))
    for (const { s, d } of near.slice(0, 12)) {
      const [e, n] = toLocal(s, x, y)
      if (!behindLand(shoreSegments(shoreLines, s, d + 60), e, n)) return { scene: s, lng: x, lat: y }
    }
    return null
  }
  const direct = tryAt(lng, lat)
  if (direct) return direct
  const here = { lng, lat }
  let best = null, bd = 150
  for (const line of shoreLines) for (const [x, y] of line) { const d = Math.hypot(...toLocal(here, x, y)); if (d < bd) { bd = d; best = [x, y] } }
  return best ? tryAt(best[0], best[1]) : null
}

/** The link's markup for a popup card; the page's click handler reads data-iv ("sceneId|lng|lat"). */
export function ivLinkHtml(best) {
  if (!best) return ''
  return `<div><a class="fp-btn" href="#" data-iv="${best.scene.id}|${best.lng.toFixed(6)}|${best.lat.toFixed(6)}">See it in Immersive Shoreline View (${yearOf(best.scene.ts)} photo)</a></div>`
}
/** Puts the link under a card's title (and subtitle); cards without that markup get it unchanged. */
export const withIvLink = (html, link) => (link ? html.replace(/(<div class="fp-title">[\s\S]*?<\/div>\s*(?:<div class="fp-sub">[\s\S]*?<\/div>)?)/, `$1${link}`) : html)
