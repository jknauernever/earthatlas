// The general path tankers take, as one wide outlined lane per route set (Josh 2026-12-27: not an exact line), with arrows at
// both ends and the oil terminals. routes.json comes from scripts/spillrisk/build_routes.py.
import routes from './routes.json'
import site from './plannedSite.json'

export const ROUTE_LAYERS = ['sr-term', 'sr-plan', 'sr-route']
const TERMS = {
  'pacific-link': [
    ['Pacific Link oil terminal (planned)', -123.12471, 49.05256, 'Where Alberta’s plan ends the pipeline, near Roberts Bank. Close, but not exact.'],
    ['Tanker dock (planned)', -123.206475, 49.017999, 'Room for two giant tankers at once. We placed it using the project’s own drawings. The exact spot is not published.'],
  ],
  today: [
    ['Westridge', -122.9499, 49.291, 'Trans Mountain’s oil dock in Burnaby, B.C. Tankers load oil from Alberta here.'],
    ['Cherry Point', -122.758, 48.8606, 'BP’s refinery dock.'],
    ['Ferndale', -122.7194, 48.8261, 'Phillips 66’s refinery dock.'],
    ['Anacortes', -122.574, 48.5089, 'Docks for two refineries: Marathon and HF Sinclair.'],
    ['Tacoma', -122.395, 47.2664, 'U.S. Oil & Refining’s docks.'],
  ],
}
const LINE = { 'pacific-link': 'Planned Pacific Link route', today: 'Today’s tanker routes' }
export const PLANNED = '#ff2bd6'
function warnIcon() {
  const n = 60, c = document.createElement('canvas'); c.width = c.height = n
  const g = c.getContext('2d')
  g.lineJoin = 'round'; g.beginPath(); g.moveTo(30, 8); g.lineTo(54, 50); g.lineTo(6, 50); g.closePath()
  g.lineWidth = 11; g.strokeStyle = '#fff'; g.stroke(); g.lineWidth = 5; g.strokeStyle = PLANNED; g.stroke(); g.fillStyle = PLANNED; g.fill()
  g.fillStyle = '#fff'; g.beginPath(); g.roundRect(27, 20, 6, 16, 3); g.fill(); g.beginPath(); g.arc(30, 43, 3.6, 0, 7); g.fill()
  return g.getImageData(0, 0, n, n)
}
const fc = (features) => ({ type: 'FeatureCollection', features })

/** Under everything else on the page: call before the oil layers are added. */
export function addRouteLayers(map) {
  for (const id of ['sr-route', 'sr-route-line', 'sr-term']) map.addSource(id, { type: 'geojson', data: fc([]) })
  map.addLayer({ id: 'sr-route', type: 'fill', source: 'sr-route', paint: { 'fill-color': '#fff', 'fill-antialias': true } })
}
/** The Canada–U.S. border runs right down the ship route, so its dashes looked like the exact path (Josh 2026-12-27): faded, and named. */
function nameBorder(map) {
  const lines = map.getStyle().layers.filter((l) => l['source-layer'] === 'admin' && /admin-0/.test(l.id) && l.type === 'line')
  if (!lines.length) return
  for (const l of lines) map.setPaintProperty(l.id, 'line-opacity', /bg/.test(l.id) ? 0 : 0.45)
  // two straight stretches of it, only to hang the name on
  if (!map.getSource('sr-border')) map.addSource('sr-border', { type: 'geojson', data: { type: 'MultiLineString', coordinates: [[[-123.115, 48.413], [-123.269, 48.6935]].reverse(), [[-124.68, 48.47], [-124.01, 48.295]]] } })
  map.addLayer({ id: 'sr-border-name', type: 'symbol', source: 'sr-border', minzoom: 7, layout: {
    'symbol-placement': 'line-center', 'text-field': 'Canada–U.S. border', 'text-size': 11, 'text-font': ['DIN Pro Italic', 'Arial Unicode MS Regular'],
    'text-letter-spacing': 0.05, 'text-offset': [0, -0.9], 'text-allow-overlap': true, 'text-ignore-placement': true } })
}
/** On top of the oil, so the words stay readable. */
export function addRouteLabels(map) {
  // The lane's edges, over the oil so the lane still reads through it. An outline, not a filled band: a see-through yellow band over dark
  // water turned the same mustard as the land zones (Josh 2026-12-27). Filled = land near oil; outlined = where ships go.
  // Crisp zoomed out; from zoom 10 the edges widen and blur, so up close it reads as a general path and not a charted lane (Josh 2026-12-27).
  const soften = (...stops) => ['interpolate', ['linear'], ['zoom'], ...stops]
  map.addLayer({ id: 'sr-route-glow', type: 'line', source: 'sr-route', layout: { 'line-join': 'round' }, paint: { 'line-width': soften(10, 11, 12, 30, 14, 70), 'line-blur': soften(10, 9, 12, 26, 14, 62) } })
  map.addLayer({ id: 'sr-route-case', type: 'line', source: 'sr-route', layout: { 'line-join': 'round' }, paint: { 'line-width': 5, 'line-opacity': soften(10, 1, 11.5, 0) } })
  map.addLayer({ id: 'sr-route-edge', type: 'line', source: 'sr-route', layout: { 'line-join': 'round' }, paint: { 'line-width': soften(10, 2.5, 12, 11, 14, 26), 'line-blur': soften(10, 0, 12, 10, 14, 25), 'line-opacity': soften(10, 1, 12, 0.85, 14, 0.6) } })
  nameBorder(map)
  map.addLayer({ id: 'sr-route-name', type: 'symbol', source: 'sr-route-line', layout: {
    'symbol-placement': 'line-center', 'text-max-angle': 60, 'text-offset': [0, 1.9], 'text-allow-overlap': true, 'text-field': ['get', 'name'], 'text-size': ['interpolate', ['linear'], ['zoom'], 7, 11, 10, 14], 'text-font': ['DIN Pro Medium', 'Arial Unicode MS Regular'], 'text-letter-spacing': 0.04 } })
  if (!map.hasImage('sr-warn')) map.addImage('sr-warn', warnIcon(), { pixelRatio: 2 })
  // up close: the planned tank site and dock, from the plan's own drawings (scripts/spillrisk/build_planned_site.py)
  map.addSource('sr-plan', { type: 'geojson', data: fc([]) })
  map.addLayer({ id: 'sr-plan', type: 'fill', source: 'sr-plan', minzoom: 11, paint: { 'fill-color': PLANNED, 'fill-opacity': ['match', ['get', 'kind'], 'site', 0.16, 'ship', 0.3, 'tank', 0.6, 0.55] } })
  map.addLayer({ id: 'sr-plan-line', type: 'line', source: 'sr-plan', minzoom: 11, paint: { 'line-color': PLANNED, 'line-width': ['match', ['get', 'kind'], 'site', 2, 1.5] } })
  map.addLayer({ id: 'sr-plan-name', type: 'symbol', source: 'sr-plan', minzoom: 14, filter: ['==', ['get', 'kind'], 'ship'], layout: { 'text-field': 'Giant tanker', 'text-size': 12, 'text-font': ['DIN Pro Bold', 'Arial Unicode MS Bold'] } })
  // planned: a magenta warning sign, so it stands out as a threat; docks in use today: a plain dot
  map.addLayer({ id: 'sr-term', type: 'circle', source: 'sr-term', paint: { 'circle-radius': ['case', ['get', 'plan'], 13, 5.5], 'circle-color': '#0f172a', 'circle-opacity': ['case', ['get', 'plan'], 0, 1], 'circle-stroke-color': '#fff', 'circle-stroke-width': ['case', ['get', 'plan'], 0, 2.5] } })
  map.addLayer({ id: 'sr-term-warn', type: 'symbol', source: 'sr-term', filter: ['get', 'plan'], layout: { 'icon-image': 'sr-warn', 'icon-allow-overlap': true, 'icon-ignore-placement': true } })
  map.addLayer({ id: 'sr-term-name', type: 'symbol', source: 'sr-term', layout: {
    'text-field': ['get', 'name'], 'text-size': ['case', ['get', 'plan'], 14, 12], 'text-font': ['DIN Pro Bold', 'Arial Unicode MS Bold'], 'text-max-width': 9,
    'text-variable-anchor': ['left', 'right', 'top', 'bottom'], 'text-radial-offset': ['case', ['get', 'plan'], 1.25, 0.9], 'text-justify': 'auto' } })
}
export const ROUTE_COLOR = '#ffe500'
/** lane = the route itself, docks = terminals, docks, their names and the planned site: each turns off alone (Josh 2026-12-27) */
export function syncRoute(map, set, pale, { lane: showLane, docks }) {
  const r = showLane && routes[set], ink = pale ? '#1e293b' : '#ffffff', halo = pale ? 'rgba(255,255,255,.9)' : 'rgba(10,14,23,.85)'
  map.getSource('sr-route').setData(fc(r ? [{ type: 'Feature', properties: { set }, geometry: r.shape }] : []))
  map.getSource('sr-route-line').setData(fc(r ? [{ type: 'Feature', properties: { name: LINE[set] }, geometry: { type: 'LineString', coordinates: r.line } }] : []))
  map.getSource('sr-term').setData(fc((docks && TERMS[set] || []).map(([name, lon, lat, about]) => ({ type: 'Feature', properties: { name, about, plan: set === 'pacific-link' }, geometry: { type: 'Point', coordinates: [lon, lat] } }))))
  map.getSource('sr-plan')?.setData(docks && set === 'pacific-link' ? site : fc([]))
  const lane = pale ? '#f2b800' : ROUTE_COLOR
  map.setPaintProperty('sr-route', 'fill-color', lane)
  map.setPaintProperty('sr-route', 'fill-opacity', pale ? 0.2 : 0.1)
  map.setPaintProperty('sr-route-glow', 'line-color', lane); map.setPaintProperty('sr-route-glow', 'line-opacity', pale ? 0.3 : 0.45)
  map.setPaintProperty('sr-route-case', 'line-color', pale ? 'rgba(30,41,59,.75)' : 'rgba(10,14,23,.6)')
  map.setPaintProperty('sr-route-edge', 'line-color', lane)
  for (const id of ['sr-route-name', 'sr-term-name', 'sr-plan-name', 'sr-border-name'].filter((x) => map.getLayer(x))) { map.setPaintProperty(id, 'text-color', /term|plan/.test(id) && set === 'pacific-link' ? (pale ? '#b8008f' : '#ff7ae6') : ink); map.setPaintProperty(id, 'text-halo-color', halo); map.setPaintProperty(id, 'text-halo-width', 1.5) }
}
export function terminalTip(feats, esc, styles) {
  const t = feats.find((f) => f.layer.id === 'sr-term'), p = feats.filter((f) => f.layer.id === 'sr-plan').sort((a, b) => (a.properties.kind === 'site') - (b.properties.kind === 'site'))[0]
  const [name, about] = t ? [t.properties.name, t.properties.about] : p ? [`${p.properties.name} (planned)`, 'Size and shape are from Alberta’s plan. We estimated the exact spot.'] : []
  return name ? `<div class="${styles.tip}"><b>${esc(name)}</b><div>${esc(about)}</div></div>` : null
}
export function routeTip(feats, styles) {
  const r = feats.find((f) => f.layer.id === 'sr-route')
  return r ? `<div class="${styles.tip}"><b>${LINE[r.properties.set]}</b><div>The general path, not an exact line.</div></div>` : null
}
