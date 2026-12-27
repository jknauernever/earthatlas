// Lots outside San Juan County (Josh 2026-12-27), so people elsewhere in Washington can click their own home. Read live from the state's
// parcel service for the part of the map on screen, zoom 15 and closer: nothing is stored here. Same look and card as propertyLayers.js.
// The state's copy has no owner names. Homes follow the "On land" count: use codes 11 to 19 with a building on them.
export const WA_PARCELS = 'https://geo.wa.gov/datasets/wa-geoservices::current-parcels'
const URL_ = 'https://services.arcgis.com/jsIt88o09Q0r1j8h/arcgis/rest/services/Current_Parcels/FeatureServer/0/query'
const Z = 15, MAX_CELLS = 24, PAGE = 2000
const lon = (x) => (x / 2 ** Z) * 360 - 180
const lat = (y) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** Z))) * 180) / Math.PI
const col = (l) => Math.floor(((l + 180) / 360) * 2 ** Z)
const row = (l) => Math.floor(((1 - Math.asinh(Math.tan((l * Math.PI) / 180)) / Math.PI) / 2) * 2 ** Z)
const SMALL = /^(N|S|E|W|NE|NW|SE|SW|\d+(ST|ND|RD|TH)|[A-Z]?\d+[A-Z]?)$/
const nice = (s) => (s || '').trim().split(/\s+/).map((w) => (SMALL.test(w) ? (/^\d+(ST|ND|RD|TH)$/.test(w) ? w.toLowerCase() : w) : w.charAt(0) + w.slice(1).toLowerCase())).join(' ')

const lots = new Map()     // parcel number -> feature
/** What the map draws and the card reads, from one row of the state's service. */
export function lotOf(f) {
  const p = f.properties, value = (p.VALUE_LAND || 0) + (p.VALUE_BLDG || 0), at = nice(p.SITUS_ADDRESS), city = nice(p.SITUS_CITY_NM)
  const real = /^0*[1-9][\d-]*\s+\S/.test(at)   // some rows have only a street, or 0 for the number
  return { type: 'Feature', geometry: f.geometry, properties: { apn: p.PARCEL_ID_NR, wa: true, at: real ? `${at}${city ? `, ${city}` : ''}` : '', n: real ? at.split(' ')[0] : '',
    home: p.LANDUSE_CD >= 11 && p.LANDUSE_CD <= 19 && p.VALUE_BLDG > 0, value, link: /^https:\/\/[^\s"'<>]+$/.test(p.DATA_LINK || '') ? p.DATA_LINK : '' } }
}
async function cell(x, y) {
  for (let at = 0; ; at += PAGE) {
    const q = new URLSearchParams({ where: "FIPS_NR<>'055'", geometry: [lon(x), lat(y + 1), lon(x + 1), lat(y)].join(','), geometryType: 'esriGeometryEnvelope', inSR: 4326, outSR: 4326,
      outFields: 'PARCEL_ID_NR,SITUS_ADDRESS,SITUS_CITY_NM,LANDUSE_CD,VALUE_LAND,VALUE_BLDG,DATA_LINK', geometryPrecision: 6, maxAllowableOffset: 0.000005, orderByFields: 'OBJECTID', resultOffset: at, resultRecordCount: PAGE, f: 'geojson' })
    const r = await fetch(`${URL_}?${q}`)
    const d = r.ok ? await r.json() : null
    if (!d?.features) throw new Error('parcels')
    for (const f of d.features) if (f.geometry && f.properties.PARCEL_ID_NR && !lots.has(f.properties.PARCEL_ID_NR)) lots.set(f.properties.PARCEL_ID_NR, lotOf(f))
    if (!d.properties?.exceededTransferLimit) return
  }
}
/** Loads the zoom-15 squares on screen after each move; the same for Washington and B.C. (bcLots.js). isOn() is the "Show lots" checkbox. */
export function watchCells(map, isOn, { source, lots: have, load: get, skip }) {
  const asked = new Map()
  const load = async () => {
    if (map.getZoom() < Z || !isOn()) return
    const b = map.getBounds(), want = []
    for (let x = col(b.getWest()); x <= col(b.getEast()); x++) for (let y = row(b.getNorth()); y <= row(b.getSouth()); y++) if (!asked.has(`${x},${y}`) && !skip(lon(x), lat(y + 1), lon(x + 1), lat(y))) want.push([x, y])
    if (!want.length || want.length > MAX_CELLS) return
    await Promise.all(want.map(([x, y]) => { asked.set(`${x},${y}`, true); return get(x, y).catch(() => asked.delete(`${x},${y}`)) }))   // a failed square is asked for again on the next move
    map.getSource(source)?.setData({ type: 'FeatureCollection', features: [...have.values()] })
  }
  map.on('moveend', load); load()
  return load
}
export const watchWaLots = (map, isOn) => watchCells(map, isOn, { source: 'sr-walots', lots, load: cell, skip: (w, so, e, n) => so > 49.01 || n < 46.9 || w > -121.9 })
