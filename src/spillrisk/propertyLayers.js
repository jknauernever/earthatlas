// Lots, buildings and house numbers up close (Josh 2026-12-27: a subtle version of what /risks draws, for context). San Juan County here; the rest of Washington is waLots.js, B.C. is bcLots.js.
// The same tiles /risks uses: Assessor parcels (/api/parcel-tiles) and county building footprints (/api/risks-tiles). House numbers are
// the county's address points (scripts/spillrisk/prep_addresses.py), fetched the first time someone zooms in. Never owner names.
import parcelSources from '../fire/parcelSources.json'
import { TILES_VERSION } from '../risks/risksLayers.js'
import { effectsPreview, mayHaveHome, nearestOil, ON_SHORE } from './propertyEffects.js'
import { WA_PARCELS, watchWaLots } from './waLots.js'
import { BC_PARCELS, watchBcLots } from './bcLots.js'

const LAYERS = ['sr-lots-hit', 'sr-lots', 'sr-bldg', 'sr-house-no', 'sr-walots-hit', 'sr-walots', 'sr-walots-no', 'sr-bclots-hit', 'sr-bclots', 'sr-bldg-more']
export const LOT_HITS = ['sr-lots-hit', 'sr-walots-hit', 'sr-bclots-hit']
let lotsOn = true, loadMore = []
const here = () => window.location.origin
/** Above the red zones, under the oil on shore. */
export function addPropertyLayers(map, before, url) {
  map.addSource('sr-addr', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
  const load = () => {
    if (map.getZoom() < 13) return
    map.off('zoomend', load)
    fetch(url).then((r) => r.json()).then((d) => {
      byLot = new Map(); homes = d.homes || {}
      const features = d.points.map(([x, y, n, s, pin]) => {
        const list = byLot.get(pin) || byLot.set(pin, []).get(pin)
        list.push(`${n} ${d.streets[s]}`)
        return { type: 'Feature', properties: { n }, geometry: { type: 'Point', coordinates: [x, y] } }
      })
      map.getSource('sr-addr')?.setData({ type: 'FeatureCollection', features })
    }).catch(() => { map.on('zoomend', load) })
  }
  map.on('zoomend', load); load()
  map.addSource('sr-lots', { type: 'vector', tiles: [`${here()}/api/parcel-tiles?r=sanjuan-wa&v=${parcelSources['sanjuan-wa'].version}&z={z}&x={x}&y={y}`], minzoom: 13, maxzoom: 16, attribution: 'Parcels: San Juan County Assessor' })
  map.addSource('sr-bldg', { type: 'vector', tiles: [`${here()}/api/risks-tiles?v=${TILES_VERSION}&z={z}&x={x}&y={y}`], minzoom: 6, maxzoom: 14, attribution: 'Buildings: San Juan County' })
  const lots = { source: 'sr-lots', 'source-layer': 'parcels' }
  map.addLayer({ id: 'sr-lots-hit', type: 'fill', ...lots, minzoom: 13, paint: { 'fill-color': '#000', 'fill-opacity': 0 } }, before)
  map.addLayer({ id: 'sr-lots', type: 'line', ...lots, minzoom: 13, paint: { 'line-width': ['interpolate', ['linear'], ['zoom'], 13, 0.4, 17, 1], 'line-opacity': ['interpolate', ['linear'], ['zoom'], 13, 0.12, 15, 0.32] } }, before)
  map.addLayer({ id: 'sr-bldg', type: 'fill', source: 'sr-bldg', 'source-layer': 'buildings', minzoom: 13, paint: { 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 13, 0.35, 15, 0.6] } }, before)
  // outside San Juan County: traced from photos by Microsoft, near shores oil could reach (scripts/spillrisk/build_buildings.py)
  map.addSource('sr-bldg-more', { type: 'vector', tiles: [`${here()}/api/national-tiles?d=salish-buildings&v=2026-02-03&z={z}&x={x}&y={y}`], minzoom: 13, maxzoom: 15, attribution: '<a href="https://github.com/microsoft/GlobalMLBuildingFootprints">Buildings: Microsoft (ODbL)</a>' })
  map.addLayer({ id: 'sr-bldg-more', type: 'fill', source: 'sr-bldg-more', 'source-layer': 'buildings', minzoom: 13, paint: { 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 13, 0.35, 15, 0.6] } }, before)
  map.addLayer({ id: 'sr-house-no', type: 'symbol', source: 'sr-addr', minzoom: 15.5, layout: {
    'text-field': ['get', 'n'], 'text-size': 11, 'text-font': ['DIN Pro Medium', 'Arial Unicode MS Regular'], 'text-padding': 6 }, paint: { 'text-opacity': 0.85, 'text-halo-width': 1.2 } }, before)
  map.addSource('sr-walots', { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, attribution: 'Parcels: Washington State' })
  map.addLayer({ id: 'sr-walots-hit', type: 'fill', source: 'sr-walots', minzoom: 15, paint: { 'fill-color': '#000', 'fill-opacity': 0 } }, before)
  map.addLayer({ id: 'sr-walots', type: 'line', source: 'sr-walots', minzoom: 15, paint: { 'line-width': ['interpolate', ['linear'], ['zoom'], 13, 0.4, 17, 1], 'line-opacity': 0.32 } }, before)
  map.addLayer({ id: 'sr-walots-no', type: 'symbol', source: 'sr-walots', minzoom: 16, filter: ['!=', ['get', 'n'], ''], layout: {
    'text-field': ['get', 'n'], 'text-size': 11, 'text-font': ['DIN Pro Medium', 'Arial Unicode MS Regular'], 'text-padding': 6 }, paint: { 'text-opacity': 0.85, 'text-halo-width': 1.2 } }, before)
  map.addSource('sr-bclots', { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, attribution: 'Lots: Province of British Columbia' })
  map.addLayer({ id: 'sr-bclots-hit', type: 'fill', source: 'sr-bclots', minzoom: 15, paint: { 'fill-color': '#000', 'fill-opacity': 0 } }, before)
  map.addLayer({ id: 'sr-bclots', type: 'line', source: 'sr-bclots', minzoom: 15, paint: { 'line-width': ['interpolate', ['linear'], ['zoom'], 13, 0.4, 17, 1], 'line-opacity': 0.32 } }, before)
  loadMore = [watchWaLots, watchBcLots].map((watch) => watch(map, () => lotsOn))
}
export function syncProperty(map, on, pale) {
  if (!map.getLayer('sr-lots')) return
  if (on !== lotsOn) { lotsOn = on; loadMore.forEach((f) => f()) }
  for (const id of LAYERS) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none')
  const ink = pale ? '#1e293b' : '#ffffff'
  for (const id of ['sr-lots', 'sr-walots', 'sr-bclots']) map.setPaintProperty(id, 'line-color', ink)
  for (const id of ['sr-bldg', 'sr-bldg-more']) map.setPaintProperty(id, 'fill-color', pale ? '#475569' : '#fff4ea')
  for (const id of ['sr-house-no', 'sr-walots-no']) {
    map.setPaintProperty(id, 'text-color', ink)
    map.setPaintProperty(id, 'text-halo-color', pale ? 'rgba(255,255,255,.9)' : 'rgba(10,14,23,.75)')
  }
}
let last = {}, byLot = new Map(), homes = {}   // parcel number -> its addresses; homes: parcel number -> assessed value, dollars
/** the number people can look a lot up by */
export const lotName = (p) => (p.bc ? (p.pid ? `Lot ${p.pid}` : 'Lot with no number') : `Parcel ${p.apn}`)
export const lotInfo = (p) => (p.bc ? { at: [`Lot${p.town ? ` in ${p.town}` : ' in British Columbia'}`], home: false, from: { who: 'Province of British Columbia', href: BC_PARCELS } } : p.wa
  ? { at: p.at ? [p.at] : [], home: p.home, value: p.value, from: { who: 'Washington State parcels', href: WA_PARCELS, link: p.link } }
  : { at: [...new Set(byLot.get(p.apn))], home: p.apn in homes, value: homes[p.apn], from: { who: 'San Juan County', href: 'https://gis.sanjuancountywa.gov/arcgis/rest/services' } })
/** One lot: its address, when oil gets close, and in one line each what past spills did to homes that close. */
export function lotTip(feats, lngLat, sc, esc, styles, here = '') {
  const p = feats.find((f) => LOT_HITS.includes(f.layer.id))?.properties
  if (!p?.apn) return null
  const key = `${sc?.id} ${lngLat.lng.toFixed(4)} ${lngLat.lat.toFixed(4)}`
  if (last.key !== key) last = { key, hit: sc ? nearestOil(sc, lngLat) : null }
  const { hit } = last, where = hit && (hit.miles === ON_SHORE ? 'on this shore' : `on a shore within ${hit.miles} miles`)
  const line = !sc ? '' : !hit ? '<div>No oil landed within 2.6 miles in any test.</div>' : hit.best != null ? `<div><b>Hour ${hit.best}:</b> oil ${where}</div>` : `<div>Oil might not get close. It landed ${where} in ${hit.hits} of ${sc.members} tests.</div>`
  const { at, home, from } = lotInfo(p), lived = mayHaveHome(p, home)
  return `<div class="${styles.tip}"><b>${at.length ? esc(at[0]) + (at.length > 1 ? ` and ${at.length - 1} more` : '') : 'Lot with no address'}</b>${line}${here}
    ${hit ? `<div class="${styles.lotTipHead}">What past spills did to ${lived ? 'homes' : 'people living'} this close</div>${effectsPreview(hit.miles, styles, lived)}` : ''}
    <div class="${styles.dim}">${p.acres ? `${Math.round(p.acres * 100) / 100} acres<br>` : ''}${esc(lotName(p))}, ${from.who}</div>${sc ? `<div><b>Click</b> for ${hit ? 'details and links to the studies' : 'more'}</div>` : ''}</div>`
}
