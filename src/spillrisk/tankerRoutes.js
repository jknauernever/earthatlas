// Where tankers go, and the oil terminals. Both route sets are the official ship lanes, in and out, with dotted lines where there is no
// lane (Lovel 2026-12-28; lanes.json, from scripts/spillrisk/build_lanes.py).
import lanes from './lanes.json'
import site from './plannedSite.json'

export const ROUTE_LAYERS = ['sr-term', 'sr-plan', 'sr-lane', 'sr-lane-guess']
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
// an arrowhead pointing up; the map turns each one to the lane's direction
function arrowIcon(both) {
  const n = 40, c = document.createElement('canvas'); c.width = c.height = n
  const g = c.getContext('2d')
  g.lineJoin = 'round'; g.beginPath()
  const pts = both ? [[20, 3], [30, 15], [23, 15], [23, 25], [30, 25], [20, 37], [10, 25], [17, 25], [17, 15], [10, 15]] : [[20, 6], [32, 32], [20, 25], [8, 32]]
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath()
  g.lineWidth = both ? 4 : 6; g.strokeStyle = 'rgba(10,14,23,.75)'; g.stroke(); g.fillStyle = ROUTE_COLOR; g.fill()
  return g.getImageData(0, 0, n, n)
}
const fc = (features) => ({ type: 'FeatureCollection', features })

/** Under everything else on the page: call before the oil layers are added. */
export function addRouteLayers(map) {
  for (const id of ['sr-route-line', 'sr-term', 'sr-lane', 'sr-lane-arrow']) map.addSource(id, { type: 'geojson', data: fc([]) })
  map.addLayer({ id: 'sr-lane', type: 'fill', source: 'sr-lane', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#fff' } })
}
/** The Canada–U.S. border runs right down the ship route, so its dashes looked like the exact path (Josh 2026-12-27): faded, and named. */
function nameBorder(map) {
  const lines = map.getStyle().layers.filter((l) => l['source-layer'] === 'admin' && /admin-0/.test(l.id) && l.type === 'line')
  if (!lines.length) return
  for (const l of lines) map.setPaintProperty(l.id, 'line-opacity', /bg/.test(l.id) ? 0 : 0.45)
  // the name rides the map's own border line, so it sits on the real border at every zoom (Josh 2026-12-28)
  const line = lines.find((l) => l.id === 'admin-0-boundary') || lines.find((l) => !/bg|disputed/.test(l.id)) || lines[0]
  map.addLayer({ id: 'sr-border-name', type: 'symbol', source: line.source, 'source-layer': 'admin', minzoom: 7, ...(line.filter ? { filter: line.filter } : {}), layout: {
    'symbol-placement': 'line', 'symbol-spacing': ['interpolate', ['linear'], ['zoom'], 7, 160, 9, 300, 11, 420], 'text-field': 'Canada–U.S. border', 'text-size': 11, 'text-font': ['DIN Pro Italic', 'Arial Unicode MS Regular'],
    'text-letter-spacing': 0.05, 'text-offset': [0, -0.8], 'text-max-angle': 30, 'text-padding': 20 } })
}
/** On top of the oil, so the words stay readable. */
export function addRouteLabels(map) {
  // Over the oil, so the lanes still read through it, and outlined, not filled: a see-through yellow band over dark water turned the same
  // mustard as the land zones (Josh 2026-12-27). Crisp at every zoom, because these are charted.
  const isLane = ['match', ['get', 'kind'], ['in', 'out', 'both'], true, false], width = (a, b) => ['interpolate', ['linear'], ['zoom'], 7, a, 11, b]
  map.addLayer({ id: 'sr-lane-case', type: 'line', source: 'sr-lane', filter: isLane, layout: { 'line-join': 'round' }, paint: { 'line-width': width(2.6, 5) } })
  map.addLayer({ id: 'sr-lane-edge', type: 'line', source: 'sr-lane', filter: isLane, layout: { 'line-join': 'round' }, paint: { 'line-width': width(1.3, 2.5) } })
  map.addLayer({ id: 'sr-lane-guess', type: 'line', source: 'sr-lane', filter: ['==', ['get', 'kind'], 'guess'], layout: { 'line-cap': 'round' }, paint: { 'line-width': width(1.5, 3), 'line-dasharray': [0.2, 2.2] } })
  for (const b of [false, true]) { const id = b ? 'sr-arrow-both' : 'sr-arrow'; if (!map.hasImage(id)) map.addImage(id, arrowIcon(b), { pixelRatio: 2 }) }
  map.addLayer({ id: 'sr-lane-arrow', type: 'symbol', source: 'sr-lane-arrow', layout: { 'icon-image': ['match', ['get', 'way'], 'both', 'sr-arrow-both', 'sr-arrow'], 'icon-rotate': ['get', 'rot'], 'icon-rotation-alignment': 'map', 'icon-size': width(0.5, 1), 'icon-padding': 5, 'symbol-sort-key': ['get', 'n'] } })
  nameBorder(map)
  map.addLayer({ id: 'sr-route-name', type: 'symbol', source: 'sr-route-line', layout: {
    'symbol-placement': 'line-center', 'text-max-angle': 60, 'text-offset': [0, 1.9], 'text-padding': 60, 'text-field': ['get', 'name'], 'text-size': ['interpolate', ['linear'], ['zoom'], 7, 11, 10, 14], 'text-font': ['DIN Pro Medium', 'Arial Unicode MS Regular'], 'text-letter-spacing': 0.04 } })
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
  const r = showLane && lanes[set], ink = pale ? '#1e293b' : '#ffffff', halo = pale ? 'rgba(255,255,255,.9)' : 'rgba(10,14,23,.85)'
  map.getSource('sr-lane').setData(r ? r.shapes : fc([]))
  map.getSource('sr-lane-arrow').setData(r ? r.arrows : fc([]))
  map.getSource('sr-route-line').setData(fc(r ? [{ type: 'Feature', properties: { name: LINE[set] }, geometry: { type: 'LineString', coordinates: lanes.line } }] : []))
  map.getSource('sr-term').setData(fc((docks && TERMS[set] || []).map(([name, lon, lat, about]) => ({ type: 'Feature', properties: { name, about, plan: set === 'pacific-link' }, geometry: { type: 'Point', coordinates: [lon, lat] } }))))
  map.getSource('sr-plan')?.setData(docks && set === 'pacific-link' ? site : fc([]))
  const lane = pale ? '#f2b800' : ROUTE_COLOR
  map.setPaintProperty('sr-lane', 'fill-color', lane)
  map.setPaintProperty('sr-lane', 'fill-opacity', ['match', ['get', 'kind'], ['in', 'out', 'both'], pale ? 0.3 : 0.16, 0])
  map.setPaintProperty('sr-lane-case', 'line-color', pale ? 'rgba(30,41,59,.75)' : 'rgba(10,14,23,.6)')
  for (const id of ['sr-lane-edge', 'sr-lane-guess']) map.setPaintProperty(id, 'line-color', id !== 'sr-lane-edge' && pale ? '#8a6a00' : lane)
  for (const id of ['sr-route-name', 'sr-term-name', 'sr-plan-name', 'sr-border-name'].filter((x) => map.getLayer(x))) { map.setPaintProperty(id, 'text-color', /term|plan/.test(id) && set === 'pacific-link' ? (pale ? '#b8008f' : '#ff7ae6') : ink); map.setPaintProperty(id, 'text-halo-color', halo); map.setPaintProperty(id, 'text-halo-width', 1.5) }
}
export function terminalTip(feats, esc, styles) {
  const t = feats.find((f) => f.layer.id === 'sr-term'), p = feats.filter((f) => f.layer.id === 'sr-plan').sort((a, b) => (a.properties.kind === 'site') - (b.properties.kind === 'site'))[0]
  const [name, about] = t ? [t.properties.name, t.properties.about] : p ? [`${p.properties.name} (planned)`, 'Size and shape are from Alberta’s plan. We estimated the exact spot.'] : []
  return name ? `<div class="${styles.tip}"><b>${esc(name)}</b><div>${esc(about)}</div></div>` : null
}
const LANE_TIP = {
  in: ['Ship lane: coming in', 'Official one-way lane. Ships head in from the ocean here.'],
  out: ['Ship lane: going out', 'Official one-way lane. Ships head out to the ocean here.'],
  both: ['Ship lane: both ways', 'Ships going in and out share this lane.'],
  guess: ['Likely path', 'No marked lane here, but safety rules and ship traffic control still apply.'],
  apart: ['Space between lanes', 'Keeps ships going in apart from ships going out.'],
}
// the rule that applies there (sources: LANE_RULE_SOURCE)
const RULE_TIP = {
  turn: ['Turn Point', 'No marked lane here. Ships must stay at least 0.3 nautical miles off the point, and big ships try to go through one at a time.', 'U.S. Coast Guard ship traffic manual, 2024'],
  left: ['Caution zone', 'No marked lane here. Ships meet, turn or cross, and must keep the center of the zone on their left.', 'U.S. rule, 33 CFR 165.1303'],
  rosario: ['Ship lane: both ways', 'Ships going in and out share this lane. A big tanker may not meet or pass another large ship in Rosario Strait.', 'U.S. Coast Guard ship traffic manual, 2024'],
}
export function routeTip(feats, styles) {
  const p = feats.find((f) => f.layer.id.startsWith('sr-lane'))?.properties
  const [name, about, source] = p ? RULE_TIP[p.rule] || LANE_TIP[p.kind] || [] : []
  return name ? `<div class="${styles.tip}"><b>${name}</b><div>${about}${p.kind !== 'guess' ? '' : p.real ? ' This line is the middle of real tanker trips in 2025.' : ' The exact path is our estimate.'}</div>${source ? `<div style="opacity:.7;font-size:11px;margin-top:3px">Source: ${source}</div>` : ''}</div>` : null
}
