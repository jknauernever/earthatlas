// B.C. lots for /spillrisk (Josh 2026-12-27), one zoom-15 map square at a time, from the province's open lot map
// (ParcelMap BC Parcel Fabric, Open Government Licence - British Columbia: https://catalogue.data.gov.bc.ca/dataset/parcelmap-bc-parcel-fabric).
//
//   GET /api/bc-lots?x=<x>&y=<y>  -> GeoJSON { apn, pid, town, public, units }
//
// A relay only because the province's server does not let browsers read it directly. It also leaves out roads, easements and air space,
// and draws a strata building once with its number of units (the province stacks one shape per unit). The source has no owner names,
// addresses or values. Cached at the CDN for a week.
const WFS = 'https://openmaps.gov.bc.ca/geo/pub/wfs'
const Z = 15, PAGE = 5000
const lon = (x) => (x / 2 ** Z) * 360 - 180
const lat = (y) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** Z))) * 180) / Math.PI
const KEEP = ['Subdivision', 'Bare Land Strata', 'Building Strata', 'Common Ownership', 'Primary', 'Crown Subdivision', 'Return To Crown', 'Part of Primary', 'Park']
const round = (c) => (typeof c[0] === 'number' ? [Math.round(c[0] * 1e6) / 1e6, Math.round(c[1] * 1e6) / 1e6] : c.map(round))
const town = (s) => (s || '').split(',')[0].trim()

export function tidy(features) {
  const out = [], strata = new Map()
  for (const f of features) {
    const p = f.properties
    if (!f.geometry || !KEEP.includes(p.PARCEL_CLASS)) continue
    const g = { type: f.geometry.type, coordinates: round(f.geometry.coordinates) }
    const props = { apn: `bc${p.PARCEL_FABRIC_POLY_ID}`, pid: p.PID_FORMATTED || '', town: town(p.MUNICIPALITY) === 'Unincorporated' || town(p.MUNICIPALITY) === 'Rural' ? '' : town(p.MUNICIPALITY),
      public: !['Private', 'Unclassified', 'Mixed Ownership', 'None', 'Unknown', null].includes(p.OWNER_TYPE) }
    if (p.PARCEL_CLASS === 'Building Strata') {
      const key = `${p.PLAN_NUMBER} ${JSON.stringify(g.coordinates)}`, had = strata.get(key)
      if (had) { had.properties.units++; continue }
      props.units = 1
      const one = { type: 'Feature', geometry: g, properties: props }
      strata.set(key, one); out.push(one)
    } else out.push({ type: 'Feature', geometry: g, properties: props })
  }
  return out
}

export default async function handler(req, res) {
  const { searchParams } = new URL(req.url, 'http://localhost')
  const x = Number(searchParams.get('x')), y = Number(searchParams.get('y'))
  const inBc = Number.isInteger(x) && Number.isInteger(y) && lon(x) > -126.6 && lon(x) < -122.6 && lat(y) > 48.2 && lat(y) < 49.8
  res.setHeader('Content-Type', 'application/json')
  if (!inBc) { res.statusCode = 400; return res.end('{"error":"outside the map"}') }
  try {
    const all = []
    for (;;) {
      const q = new URLSearchParams({ service: 'WFS', version: '2.0.0', request: 'GetFeature', typeNames: 'pub:WHSE_CADASTRE.PMBC_PARCEL_FABRIC_POLY_SVW', srsName: 'EPSG:4326', outputFormat: 'application/json',
        sortBy: 'PARCEL_FABRIC_POLY_ID', count: PAGE, startIndex: all.length, bbox: `${lon(x)},${lat(y + 1)},${lon(x + 1)},${lat(y)},EPSG:4326` })
      const r = await fetch(`${WFS}?${q}`, { signal: AbortSignal.timeout(20000) })
      if (!r.ok) throw new Error(r.status)
      const d = await r.json()
      all.push(...d.features)
      if (!d.features.length || all.length >= d.numberMatched) break
    }
    res.setHeader('Cache-Control', 'public, s-maxage=604800, stale-while-revalidate=2592000')
    res.end(JSON.stringify({ type: 'FeatureCollection', features: tidy(all) }))
  } catch {
    res.statusCode = 502
    res.setHeader('Cache-Control', 'no-store')
    res.end('{"error":"The province’s lot map did not answer."}')
  }
}
