// "Pick a place you love" (Josh 2026-12-26): when oil could land near one spot, in how many of the ten tests, and how much.
// Only shore counts (oil ashore, ~140 m squares); floating oil offshore does not. Everything comes from the scenario files.
import { barrelsNear, eachCell } from './scenarioData.js'
import styles from './SpillriskApp.module.css'

const MI_LAT = 69.05
// the water the tests cover (the coastline file, scripts/spillrisk/run_spill.py --land)
const COVERS = (p) => p.lat > 47 && p.lat < 49.6 && p.lng > -126.2 && p.lng < -122.05

/** Per-run arrival at any shore within p.miles, and the barrels at its hardest-hit ~550 m spot by the last hour. */
export function placeStats(sc, p) {
  const { dlat, dlon, cells, first, runs } = sc.coast, kx = MI_LAT * Math.cos((p.lat * Math.PI) / 180), last = sc.hours.length - 1
  const arrive = Array(sc.members).fill(Infinity)
  let top = null
  for (let n = 0; n < first.length; n++) {
    const dy = ((cells[2 * n] + 0.5) * dlat - p.lat) * MI_LAT, dx = ((cells[2 * n + 1] + 0.5) * dlon - p.lng) * kx
    if (dx * dx + dy * dy > p.miles * p.miles) continue
    first[n].forEach((h, i) => { const r = +runs[n][i]; if (h < arrive[r]) arrive[r] = h })
    const b = barrelsNear(sc, n, last)
    if (b && (!top || b.b > top.b || (b.b === top.b && b.hi > top.hi))) top = b
  }
  arrive.sort((a, b) => a - b)
  const hits = arrive.filter(Number.isFinite).length, m = sc.members / 2
  const mid = (arrive[m - 1] + arrive[m]) / 2   // the middle of the ten, as everywhere else on the page
  return { arrive, hits, soonest: hits ? arrive[0] : null, best: Number.isFinite(mid) ? Math.round(mid) : null, top, covered: COVERS(p) }
}
/** Floating oil within p.miles of a spot: first = the earliest hour any test has it there (null = never), at[h] = the most tests with it in
 * one ~550 m square at that hour. The files do not say which tests, so there is no middle of the ten here, and at[h] is a "at least". */
export function floatStats(sc, p) {
  const { dlat, dlon } = sc.grid, kx = MI_LAT * Math.cos((p.lat * Math.PI) / 180), at = new Uint8Array(sc.hours.length), near = new Uint8Array(sc.cells.length / 2)
  for (let i = 0; i < near.length; i++) {
    const dy = ((sc.cells[2 * i] + 0.5) * dlat - p.lat) * MI_LAT, dx = ((sc.cells[2 * i + 1] + 0.5) * dlon - p.lng) * kx
    if (dx * dx + dy * dy <= p.miles * p.miles) near[i] = 1
  }
  if (near.includes(1)) for (let h = 0; h < at.length; h++) eachCell(sc, h, (i, k) => { if (near[i] && k > at[h]) at[h] = k })
  const first = at.findIndex((k) => k > 0)
  return { first: first < 0 ? null : first, at }
}
/** A searched place: half its size decides how far around it we look. */
export function placeFrom(r) {
  let miles = 0.5
  if (r.bbox?.length === 4) {
    const [w, s, e, n] = r.bbox, half = Math.max((n - s) * MI_LAT, (e - w) * MI_LAT * Math.cos((r.lat * Math.PI) / 180)) / 2
    miles = half > 3 ? 5 : half > 0.8 ? 2 : 0.5
  }
  return { lat: r.lat, lng: r.lng, name: r.name, miles }
}
const EMPTY = { type: 'FeatureCollection', features: [] }
export function circle(p) {
  if (!p) return EMPTY
  const ky = p.miles / MI_LAT, kx = ky / Math.cos((p.lat * Math.PI) / 180)
  return { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: Array.from({ length: 73 }, (_, i) => { const a = (i / 72) * 2 * Math.PI; return [p.lng + kx * Math.sin(a), p.lat + ky * Math.cos(a)] }) } }
}

/** Height of the bars along the bottom, for popups to stay above. */
export function clearOfBars(map) {
  const m = map.getContainer().getBoundingClientRect()
  const tops = [...document.querySelectorAll(`.${styles.timebarPos}, [data-bottom-strip]`)].map((el) => el.getBoundingClientRect()).filter((r) => r.height).map((r) => r.top)
  return tops.length ? m.bottom - Math.min(...tops) : 0
}
