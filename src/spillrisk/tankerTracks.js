// Real tanker trips, July-December 2025, as thin see-through lines (Josh 2026-12-28). The map does not add up overlapping lines, so this shows where, not how many.
// The file (scripts/spillrisk/build_tanker_tracks.py) loads apart from the page. Shown and hidden with the ship lanes, by the Tanker route button.
const TRACK_COLOR = '#fff09a'   // light yellow (Josh 2026-12-28)
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const FILES = { 'pacific-link': () => import('./tankerTracksPacificLink.json'), today: () => import('./tankerTracks.json') }   // Pacific Link: only the trips along its route
const loading = {}, shown = new WeakMap()
const load = (set) => (loading[set] ||= FILES[set]().then(({ default: d }) => ({
  type: 'FeatureCollection',
  features: d.tracks.map(([m, x, y, ...rest]) => {
    const coordinates = [[x / 1e4, y / 1e4]]
    for (let i = 0; i < rest.length; i += 2) { x += rest[i]; y += rest[i + 1]; coordinates.push([x / 1e4, y / 1e4]) }
    const [year, month] = d.months[m].split('-')
    return { type: 'Feature', properties: { when: `${MONTHS[month - 1]} ${year}` }, geometry: { type: 'LineString', coordinates } }
  }),
})).catch((e) => { delete loading[set]; throw e }))

export function syncTracks(map, on, pale, set = 'today') {
  if (!map.getSource('sr-tracks')) {
    if (!on) return
    map.addSource('sr-tracks', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
    // Under the ship lanes and the oil. Not round joins: with those the map flattens see-through lines into one tint, with specks at the joints.
    map.addLayer({ id: 'sr-tracks', type: 'line', source: 'sr-tracks', layout: { 'line-join': 'bevel' }, paint: { 'line-width': ['interpolate', ['linear'], ['zoom'], 7, 0.6, 12, 1.4] } }, 'sr-lane')
  }
  const src = map.getSource('sr-tracks')
  if (on && shown.get(src) !== set) {
    shown.set(src, set)
    load(set).then((d) => { if (shown.get(src) === set && map.getSource('sr-tracks') === src) src.setData(d) }).catch(() => { if (shown.get(src) === set) shown.delete(src) })   // the next change tries again
  }
  map.setLayoutProperty('sr-tracks', 'visibility', on ? 'visible' : 'none')
  map.setPaintProperty('sr-tracks', 'line-color', pale ? '#9a7b1c' : TRACK_COLOR)
  map.setPaintProperty('sr-tracks', 'line-opacity', ['interpolate', ['linear'], ['zoom'], 7, 0.45, 12, 0.5])
}
export function trackTip(feats, styles) {
  const t = feats.find((f) => f.layer.id === 'sr-tracks')
  return t ? `<div class="${styles.tip}"><b>Real tanker trip</b><div>A tanker went this way in ${t.properties.when}.</div><div style="opacity:.7;font-size:11px;margin-top:3px">Source: NOAA MarineCadastre ship positions</div></div>` : null
}
