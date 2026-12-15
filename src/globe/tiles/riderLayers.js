/**
 * The observed overlays that ride with some /inmotion layers, with no button of their own:
 *
 *   Wildfire smoke   NOAA HMS analyst smoke plumes (src/systems/smokePlumesOverlay.js): today's outlines, three
 *                    densities, shown only at the newest data and not over the ground-level view.
 *   Methane          Carbon Mapper observed sources and UNEP MARS detected sources (methanePlumesOverlay.js).
 *   Carbon dioxide   Carbon Mapper observed sources.
 *   Storms           each storm's cone, tracks, watches and wind field (stormsOverlay.js).
 *
 * /inmotion paints these on flat canvases over its map. Here the websites' map draws them itself (shapes and
 * circles from the same data, in the same colors), so they are part of every tile it paints for the globe, the
 * inside view, the dome and the curved screen. Sizes and the age grading are /inmotion's: a source's disc grows
 * with the log of its rate; seen within 45 days it is full strength, within a year dimmer, older faint.
 *
 * Not carried over: the sonar pings, the full reticle past zoom 3.6, clicking a source for its card.
 */
const FRESH_MS = 45 * 8.64e7, YEAR_MS = 365 * 8.64e7
const HMS = {
  light: { fill: 'rgba(150,142,128,0.07)', stroke: 'rgba(170,160,142,0.28)', minzoom: 4.5 },
  medium: { fill: 'rgba(150,138,118,0.12)', stroke: 'rgba(175,160,135,0.38)', minzoom: 2.6 },
  heavy: { fill: 'rgba(152,132,104,0.20)', stroke: 'rgba(185,165,132,0.5)', minzoom: 2.6 },
}
const GAS = [   // /inmotion's GAS_SOURCE_DEFS (SystemsApp.jsx)
  { id: 'methane', key: 'methaneplumes', dataset: 'methane-plumes', expectKind: 'ch4-sources', color: '163,230,53', text: 'Carbon Mapper', url: 'https://carbonmapper.org/' },
  { id: 'methane', key: 'methanemars', dataset: 'mars-sources', expectKind: 'mars-sources', color: '34,211,238', text: 'UNEP MARS', url: 'https://methanedata.unep.org/' },
  { id: 'co2', key: 'co2plumes', dataset: 'co2-plumes', expectKind: 'co2-sources', color: '163,230,53', text: 'Carbon Mapper', url: 'https://carbonmapper.org/' },
]
export const RIDER_PARENTS = new Set(['smoke', 'storms', ...GAS.map((g) => g.id)])

async function smokePlumes(layer) {
  const fc = await fetch('/api/hms-smoke').then((r) => { if (!r.ok) throw new Error(`hms ${r.status}`); return r.json() })
  const top = layer.def.ground?.minZoom                      // the outlines describe smoke seen from above: not over the ground view
  return [{
    key: 'smokeplumes', liveOnly: true, count: (fc.features || []).length, name: 'Smoke seen by analysts', text: 'NOAA HMS', url: 'https://www.ospo.noaa.gov/products/land/hms.html',
    data: fc,
    layers: Object.entries(HMS).flatMap(([density, st]) => [
      { type: 'fill', minzoom: st.minzoom, ...(top ? { maxzoom: top } : {}), filter: ['==', ['get', 'density'], density], paint: { 'fill-color': st.fill } },
      { type: 'line', minzoom: st.minzoom, ...(top ? { maxzoom: top } : {}), filter: ['==', ['get', 'density'], density], paint: { 'line-color': st.stroke, 'line-width': 1 } },
    ]),
  }]
}

async function gasSources(layer) {
  const { loadSystemsJson } = await import('../../systems/windField.js')
  const out = []
  for (const g of GAS.filter((x) => x.id === layer.id)) {
    let j
    try { j = await loadSystemsJson(g.dataset, g.expectKind) } catch { continue }        // an enhancement: the modeled layer stands alone
    const now = Date.now()
    const rows = [...(j.sources || [])].sort((a, b) => (a[4] || 0) - (b[4] || 0))        // newest last, so it draws on top
    out.push({
      key: g.key, liveOnly: false, count: rows.length, name: layer.id === 'co2' ? 'Observed CO₂ sources' : g.key === 'methanemars' ? 'Detected methane sources' : 'Observed methane sources', text: g.text, url: g.url,
      data: { type: 'FeatureCollection', features: rows.filter((r) => Number.isFinite(r[0]) && Number.isFinite(r[1])).map((r) => {
        const age = now - (r[4] || 0)
        return { type: 'Feature', geometry: { type: 'Point', coordinates: [r[1], r[0]] },
          properties: { r: 3 + 2.5 * Math.log10(Math.max(1, (r[2] ?? 0) / 30)), a: age < FRESH_MS ? 0.95 : age < YEAR_MS ? 0.65 : 0.35 } }
      }) },
      layers: [{ type: 'circle', paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, ['*', 0.45, ['get', 'r']], 3.6, ['get', 'r'], 6, ['get', 'r'], 12, ['*', 2, ['get', 'r']]],
        'circle-color': `rgb(${g.color})`, 'circle-opacity': ['get', 'a'],
        'circle-stroke-color': 'rgb(15,25,10)', 'circle-stroke-width': 1, 'circle-stroke-opacity': ['*', 0.9, ['get', 'a']] } }],
    })
  }
  return out
}

/**
 * A storm's shapes, as /inmotion's StormsOverlay draws them under the storm's disc: the forecast cone (soft fill,
 * dashed edge), coastal watches and warnings, the past track colored by the stage it was in, the dashed forecast
 * track, and the measured wind-field shells. They are today's advisory, so they show at the newest data only.
 */
async function stormShapes(layer) {
  const [{ events }, so] = await Promise.all([layer.def.load(), import('../../systems/stormsOverlay.js')])
  const feats = []
  const line = (coords, props) => { if (coords?.length > 1) feats.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: coords }, properties: props }) }
  for (const s of events) {
    const color = so.stageColor(s.type, s.cat ?? 0)
    for (const ring of s.cone || []) if (ring?.length > 2) feats.push({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring] }, properties: { part: 'cone', c: color } })
    for (const w of s.watches || []) for (const l of w.lines || []) line(l, { part: 'watch', c: w.code === 'TWR' || w.code === 'HWR' ? 'rgb(255,70,70)' : 'rgb(255,170,40)' })
    for (const seg of s.past_track || []) for (const l of seg.lines || []) line(l, { part: 'past', c: so.stageColor(seg.type, seg.cat || 0), w: 1.4 + (seg.cat || 0) * 0.55 })
    for (const l of s.forecast_track || []) line(l, { part: 'ahead', c: color })
    for (const sh of s.wind_field || []) for (const ring of sh.rings || []) if (ring?.length > 2) feats.push({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring] }, properties: { part: 'shell', c: so.windColor(sh.kt) } })
  }
  const is = (part) => ['==', ['get', 'part'], part]
  return [{
    key: 'stormshapes', liveOnly: true, count: feats.length, name: null,
    data: { type: 'FeatureCollection', features: feats },
    layers: [
      { type: 'fill', filter: is('cone'), paint: { 'fill-color': ['get', 'c'], 'fill-opacity': 0.12 } },
      { type: 'line', filter: is('cone'), paint: { 'line-color': ['get', 'c'], 'line-opacity': 0.45, 'line-width': 1, 'line-dasharray': [4, 4] } },
      { type: 'fill', filter: is('shell'), paint: { 'fill-color': ['get', 'c'], 'fill-opacity': 0.14 } },
      { type: 'line', filter: is('shell'), paint: { 'line-color': ['get', 'c'], 'line-opacity': 0.7, 'line-width': 1.2 } },
      { type: 'line', filter: is('watch'), layout: { 'line-cap': 'round' }, paint: { 'line-color': ['get', 'c'], 'line-opacity': 0.95, 'line-width': 3 } },
      { type: 'line', filter: is('past'), layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'c'], 'line-opacity': 0.9, 'line-width': ['get', 'w'] } },
      { type: 'line', filter: is('ahead'), paint: { 'line-color': ['get', 'c'], 'line-opacity': 0.7, 'line-width': 1.8, 'line-dasharray': [3.9, 3.3] } },
    ],
  }]
}

export function createRiderLayers({ earth, mapbox, player }) {
  const entries = new Map()       // parent layer id → { riders, on }
  let gone = false
  const atLive = () => !player.controller || player.controller.atLive
  function sync(e) {
    let changed = false
    for (const r of e.riders) {
      const show = e.on && (!r.liveOnly || atLive())
      if (show === r.shown) continue
      r.shown = show; changed = true
      mapbox.showGeo(r.key, show)
    }
    if (changed) earth.setPainters(earth.painters)
  }
  return {
    async setLayer(layer, on) {
      if (!RIDER_PARENTS.has(layer.id)) return
      let e = entries.get(layer.id)
      if (!e && on) {
        const riders = await (layer.id === 'smoke' ? smokePlumes(layer) : layer.id === 'storms' ? stormShapes(layer) : gasSources(layer))
        if (gone) return
        for (const r of riders) await mapbox.addGeo(r.key, r.data, r.layers)
        if (gone) return
        entries.set(layer.id, e = { riders, on: false })
      }
      if (!e) return
      e.on = on
      sync(e)
    },
    count: (key) => { for (const e of entries.values()) for (const r of e.riders) if (r.key === key) return r.shown ? r.count : 0; return 0 },
    credits: () => [...entries.values()].flatMap((e) => e.riders.filter((r) => r.shown && r.count && r.name).map((r) => ({ name: r.name, text: r.text, url: r.url }))),
    pump() { for (const e of entries.values()) sync(e) },
    dispose() { gone = true; entries.clear() },
  }
}
