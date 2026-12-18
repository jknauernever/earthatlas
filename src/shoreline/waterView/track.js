/**
 * The Immersive Shoreline View on the map page itself (the viewer is WaterView.jsx):
 *   - the photo track as a map layer (a line and a dot per photo; a click opens the view there),
 *   - the photo that shows a given spot best, for the "see it in the immersive view" link on popups.
 * Only prepared photos are here: the ones in the index earthviews.js loads.
 */
import { useEffect, useState } from 'react'
import { fetchScenes, byStretch, toLocal, shoreSegments, behindLand } from './earthviews.js'

let scenesOnce = null
/** Every prepared photo, fetched once: [{ id, lng, lat, ts, stretch, heading, … }]. */
export const loadScenes = () => (scenesOnce ||= fetchScenes().catch((e) => { scenesOnce = null; throw e }))
export function useScenes(enabled = true) {
  const [scenes, setScenes] = useState(null)
  useEffect(() => { if (!enabled) return; let live = true; loadScenes().then((s) => { if (live) setScenes(s) }).catch(() => {}); return () => { live = false } }, [enabled])
  return scenes
}

export const IV_HUE = '#38bdf8'
export const IV_HIT_LAYER = 'iv-pts'
export const IV_STRETCH_LAYER = 'iv-stretch'   // zoomed out: one marker per stretch of photos
const SRC = 'iv-track'
const yearOf = (ts) => new Date(ts).getUTCFullYear()
const dayOf = (ts) => new Date(ts).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' })

/** Draws the track while `on`. A click on a photo's dot is the page's to handle (trackHit), with whatever else is there. */
export function useImmersiveTrack(mapRef, { on, scenes, styleLoads }) {
  useEffect(() => {
    const map = mapRef.current
    if (!map || !on || !scenes) return undefined
    const groups = byStretch(scenes)
    const data = { type: 'FeatureCollection', features: [
      ...groups.map(({ own }) => ({ type: 'Feature', properties: { kind: 'line' }, geometry: { type: 'LineString', coordinates: own.map((x) => [x.lng, x.lat]) } })),
      ...groups.map(({ own }) => { const mid = own[own.length >> 1]
        return { type: 'Feature', properties: { kind: 'stretch', n: own.length, label: `${own.length.toLocaleString('en-US')} photos`, year: yearOf(mid.ts), day: dayOf(mid.ts) }, geometry: { type: 'Point', coordinates: [mid.lng, mid.lat] } } }),
      ...scenes.map((x) => ({ type: 'Feature', properties: { kind: 'pt', id: x.id, year: yearOf(x.ts) }, geometry: { type: 'Point', coordinates: [x.lng, x.lat] } })),
    ] }
    if (!map.getSource(SRC)) map.addSource(SRC, { type: 'geojson', data })
    if (!map.getLayer('iv-line')) {
      map.addLayer({ id: 'iv-line-halo', type: 'line', source: SRC, filter: ['==', ['get', 'kind'], 'line'], paint: { 'line-color': '#0f172a', 'line-width': 5, 'line-opacity': 0.55 } })
      map.addLayer({ id: 'iv-line', type: 'line', source: SRC, filter: ['==', ['get', 'kind'], 'line'], paint: { 'line-color': IV_HUE, 'line-width': 2.5 } })
      map.addLayer({ id: IV_HIT_LAYER, type: 'circle', source: SRC, filter: ['==', ['get', 'kind'], 'pt'], minzoom: 14,
        paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 14, 2, 17, 5], 'circle-color': '#ffffff', 'circle-stroke-color': IV_HUE, 'circle-stroke-width': 1.5 } })
    }
    // A map pin under the pointer wins (docks sit right beside the track): its own card opens instead
    // Zoomed out, a stretch of photos is too short to see: a marker with its name stands for it, and a click zooms to it
    if (!map.getLayer(IV_STRETCH_LAYER)) {
      map.addLayer({ id: IV_STRETCH_LAYER, type: 'circle', source: SRC, filter: ['==', ['get', 'kind'], 'stretch'], maxzoom: 14,
        paint: { 'circle-radius': 7, 'circle-color': IV_HUE, 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2 } })
      map.addLayer({ id: 'iv-stretch-label', type: 'symbol', source: SRC, filter: ['==', ['get', 'kind'], 'stretch'], maxzoom: 14,
        layout: { 'text-field': ['get', 'label'], 'text-size': 12, 'text-offset': [0, 1.2], 'text-anchor': 'top', 'text-allow-overlap': true, 'text-font': ['DIN Pro Medium', 'Arial Unicode MS Regular'] },
        paint: { 'text-color': '#ffffff', 'text-halo-color': '#0f172a', 'text-halo-width': 1.6 } })
    }
    const zoomTo = (e) => { const f = e.features?.[0]; if (f) map.easeTo({ center: f.geometry.coordinates, zoom: 15.5 }) }
    const enter = () => { map.getCanvas().style.cursor = 'pointer' }
    const leave = () => { map.getCanvas().style.cursor = '' }
    map.on('mouseenter', IV_HIT_LAYER, enter); map.on('mouseleave', IV_HIT_LAYER, leave)
    map.on('click', IV_STRETCH_LAYER, zoomTo); map.on('mouseenter', IV_STRETCH_LAYER, enter); map.on('mouseleave', IV_STRETCH_LAYER, leave)
    return () => {
      map.off('mouseenter', IV_HIT_LAYER, enter); map.off('mouseleave', IV_HIT_LAYER, leave)
      map.off('click', IV_STRETCH_LAYER, zoomTo); map.off('mouseenter', IV_STRETCH_LAYER, enter); map.off('mouseleave', IV_STRETCH_LAYER, leave)
      if (!map.getStyle?.()) return
      for (const id of [IV_HIT_LAYER, 'iv-stretch-label', IV_STRETCH_LAYER, 'iv-line', 'iv-line-halo']) if (map.getLayer(id)) map.removeLayer(id)
      if (map.getSource(SRC)) map.removeSource(SRC)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapRef, on, scenes, styleLoads])
}

/** The photo dot a click landed on (the nearest within 8 px) as { id, year }, or null. */
export function trackHit(map, point) {
  if (!map.getLayer(IV_HIT_LAYER)) return null
  let best = null, bd = Infinity
  for (const f of map.queryRenderedFeatures([[point.x - 8, point.y - 8], [point.x + 8, point.y + 8]], { layers: [IV_HIT_LAYER] })) {
    const at = map.project(f.geometry.coordinates), d = Math.hypot(at.x - point.x, at.y - point.y)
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
    const cost = (c) => Math.abs(c.d - 40) + (c.s.sunHeading == null ? 100 : 0)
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
