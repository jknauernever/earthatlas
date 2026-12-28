// Habitat near one spot, or inside the map view, counted the way the page's totals are: per ~550 m square, over the ten tests
// (scripts/spillrisk/bake_nearby.py). The files are read only when something here is first needed.
import { DATA } from './scenarioData.js'

const NEVER = 9999, B36 = (s) => (s === '..' ? NEVER : parseInt(s, 36))
const key = (y, x) => y * 100000 + x + 50000
const get = (f) => fetch(`${DATA}${f}.json`).then((r) => { if (!r.ok) throw new Error(r.status); return r.json() })
const cache = new Map()
const once = (f, make) => { if (!cache.has(f)) cache.set(f, make().catch((e) => { cache.delete(f); throw e })); return cache.get(f) }

const loadSquares = (file = 'nearby') => once(file, () => get(file).then((d) => {
  const layers = new Map(d.layers.map((l) => {
    let y = 0, x = 0
    const n = l.v.length, keys = new Array(n), lat = new Float64Array(n), lng = new Float64Array(n)
    for (let i = 0; i < n; i++) { y += l.y[i]; x += l.x[i]; keys[i] = key(y, x); lat[i] = (y + 0.5) * d.dlat; lng[i] = (x + 0.5) * d.dlon }
    const big = /orca|protected-water/.test(l.id)
    return [l.id, { ...l, unit: big ? 'sqmi' : l.unit, keys, lat, lng }]
  }))
  return layers
}))
/** { layers, water, shore }: the squares, and per square the hour each test first had oil there (floating or ashore; ashore only) */
export const loadNear = (sc) => once(`${sc.id}--water`, () => Promise.all([loadSquares(), get(`${sc.id}--water`)]).then(([layers, w]) => {
  const water = new Map(w.first.map((s, i) => [key(w.cells[2 * i], w.cells[2 * i + 1]), Array.from({ length: sc.members }, (_, m) => B36(s.slice(2 * m, 2 * m + 2)))]))
  const shore = new Map(), k = Math.round(sc.grid.dlat / sc.coast.dlat)
  sc.coast.first.forEach((hs, i) => {
    const c = key(Math.floor(sc.coast.cells[2 * i] / k), Math.floor(sc.coast.cells[2 * i + 1] / k))
    let a = shore.get(c); if (!a) shore.set(c, a = Array(sc.members).fill(NEVER))
    hs.forEach((h, j) => { const m = +sc.coast.runs[i][j]; if (h < a[m]) a[m] = h })
  })
  return { layers, water, shore }
}))
/** What stands on land, per square, and the hour each test first had oil on shore within 0.7 (bands[0]) and 2.6 miles (bands[1]) */
export const loadLand = (sc) => once(`${sc.id}--land`, () => Promise.all([loadSquares('land'), get(`${sc.id}--land`)]).then(([layers, d]) => ({ layers,
  bands: [d.near, d.far].map((b) => new Map(b.map((s, i) => [key(d.cells[2 * i], d.cells[2 * i + 1]), Array.from({ length: sc.members }, (_, m) => B36(s.slice(2 * m, 2 * m + 2)))]))) })))
/** What San Juan County and Friends' shoreline survey say about each lot */
export const loadLots = () => once('lots-sjc', () => get('lots-sjc'))

/** Layers together, counting only squares inside(lat, lng), each reached at the hours firstOf(layer) gives: { unit, total, by_hour } like the page's own rows. */
function count(layers, sc, inside, firstOf) {
  const H = sc.hours.length, n = sc.members, add = Array.from({ length: n }, () => new Float64Array(H))
  let total = 0
  for (const l of layers) {
    const first = firstOf(l)
    for (let i = 0; i < l.v.length; i++) {
      if (!inside(l.lat[i], l.lng[i])) continue
      const v = l.v[i] / 100, f = first.get(l.keys[i])
      total += v
      if (f) for (let m = 0; m < n; m++) if (f[m] < H) add[m][f[m]] += v
    }
  }
  const by = [], run = new Float64Array(n), mid = n / 2
  for (let h = 0; h < H; h++) {
    let any = false
    for (let m = 0; m < n; m++) if (add[m][h]) { run[m] += add[m][h]; any = true }
    if (any) { const s = [...run].sort((a, b) => a - b); by.push([h, (s[mid - 1] + s[mid]) / 2, s[0], s[n - 1]].map((x, j) => (j ? Math.round(x * 100) / 100 : x))) }
  }
  return { unit: layers[0]?.unit, total, by_hour: by, tests: run.filter((x) => x > 0).length }   // tests: how many of them ever got oil on any of it
}
const pick = (d, ids) => ids.map((id) => d.layers.get(id)).filter(Boolean)
export const tally = (near, sc, ids, inside) => count(pick(near, ids), sc, inside, (l) => (l.how === 'water' ? near.water : near.shore))
/** The same for what is on land: by_hour = [hour, best estimate, lowest, highest within 0.7 miles, the same within 2.6] */
export function tallyLand(land, sc, ids, inside) {
  const [a, b] = land.bands.map((first) => count(pick(land, ids), sc, inside, () => first)), hours = [...new Set([...a.by_hour, ...b.by_hour].map((x) => x[0]))].sort((x, y) => x - y)
  const at = (r, h) => (r.by_hour.filter((x) => x[0] <= h).at(-1) || [0, 0, 0, 0]).slice(1)
  return { unit: a.unit, total: a.total, by_hour: hours.map((h) => [h, ...at(a, h), ...at(b, h)]) }
}
const MI = 69.05
export const within = (p, miles) => { const kx = MI * Math.cos((p.lat * Math.PI) / 180); return (lat, lng) => ((lat - p.lat) * MI) ** 2 + ((lng - p.lng) * kx) ** 2 <= miles * miles }
