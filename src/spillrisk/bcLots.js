// B.C. lots (Josh 2026-12-27), read live from the province's open lot map through /api/bc-lots. Lot lines only: the province does not
// share values, and the open map has no addresses and does not say if there is a home, so the card says so too.
import { watchCells } from './waLots.js'
export const BC_PARCELS = 'https://catalogue.data.gov.bc.ca/dataset/parcelmap-bc-parcel-fabric'
const lots = new Map()
async function cell(x, y) {
  const r = await fetch(`/api/bc-lots?x=${x}&y=${y}`)
  const d = r.ok ? await r.json() : null
  if (!d?.features) throw new Error('lots')
  for (const f of d.features) if (!lots.has(f.properties.apn)) lots.set(f.properties.apn, { ...f, properties: { ...f.properties, bc: true } })
}
/** true where a square is surely in Washington: the border runs down Haro Strait, then along 49 N */
const inUs = (w, s, e, n) => n < 48.2 || s > 49.8 || w > -122.6 || (n < 49 && w > (s >= 48.7 ? -122.96 : -123.16))
export const watchBcLots = (map, isOn) => watchCells(map, isOn, { source: 'sr-bclots', lots, load: cell, skip: inUs })
