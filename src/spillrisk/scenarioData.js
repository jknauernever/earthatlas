// Scenario files (scripts/spillrisk/bake_scenarios.py). Where the oil goes does not depend on the volume, so each
// scenario is two files: <point>--<window>.json (cells, what is reached) and <point>--<window>--<volume>.json
// (the oil budget and barrels ashore, over all ten runs). Cells are packed per hour and unpacked only when that hour is shown.

/** Units: miles of shore; acres for kelp and herring; square miles for the very large areas (orca habitat, marine protected areas: Josh
 * 2026-12-27). The baked amounts of 'sqmi' layers are acres (plainIndex() renames the unit), so num() divides. */
const SQMI = 640
export const unitWord = (unit) => ({ acres: 'acres', sqmi: 'sq miles' }[unit] || 'miles')
export const num = (x, unit) => {
  const v = unit === 'sqmi' ? x / SQMI : x
  return unit === 'acres' || v >= 10 ? Math.round(v).toLocaleString('en-US') : v < 0.05 ? (v > 0 ? '<0.1' : '0') : v.toFixed(1)
}
/** The highest run as text when the best estimate shows as nothing but some run did reach it, else null: a bare 0 would hide that. */
export const couldBe = (a, unit) => { const none = (x) => ['0', '<0.1'].includes(num(x, unit)); return none(a.mid) && !none(a.hi) ? num(a.hi, unit) : null }

/** Calls each(i, k) for every cell with floating oil at hour h: i = place in sc.cells, k = how many of the runs had it there. */
export function eachCell(sc, h, each) {
  const { g, k } = sc.hours[h]
  let i = -1, skip = 0, n = 0
  for (let p = 0; p < g.length; p++) {
    const c = g.charCodeAt(p)
    if (c === 126) { skip += 90; continue }          // '~'
    i += skip + c - 35 - (c > 92 ? 1 : 0) + 1        // one character per gap, '\' left out
    skip = 0
    each(i, k.charCodeAt(n++) - 47)                  // '0' = 1 run … '9' = 10 runs
  }
}

const square = (sc, i) => {
  const { dlat, dlon } = sc.grid
  return box(sc.cells[2 * i] * dlat, sc.cells[2 * i + 1] * dlon, dlat, dlon)
}
function box(y0, x0, dlat, dlon) {
  return { type: 'Polygon', coordinates: [[[x0, y0], [x0 + dlon, y0], [x0 + dlon, y0 + dlat], [x0, y0 + dlat], [x0, y0]]] }
}
/** Floating oil of one hour as squares, with k = runs (of n) that had it there. Squares fewer than `least` runs reached are left out. */
export function cellsGeojson(sc, h, least = 1) {
  const features = []
  eachCell(sc, h, (i, k) => { if (k >= least) features.push({ type: 'Feature', properties: { k, n: sc.members }, geometry: square(sc, i) }) })
  return { type: 'FeatureCollection', features }
}
/** Shades of oil ashore: barrels in the ~550 m spot (middle of the ten runs), each step ten times the last. */
export const BARREL_STEPS = [10, 100, 1000, 10000]
/** Where oil comes ashore, for the whole scenario, in squares four times finer (~140 m). Cumulative: once oiled, a shore stays
 * oiled. f1 = the hour any run first put oil ashore there; t0…t3 = the hour its spot's barrels pass each step; top = the most
 * barrels it ends with (drawn last, so small heavy spots are not covered). The map only compares these with the hour shown. */
export function coastGeojson(sc) {
  const { dlat, dlon, cells, first } = sc.coast
  return { type: 'FeatureCollection', features: first.map((f, n) => {
    const a = sc.coast_bbl.by_hour[spotOf(sc, n)] || [], t = BARREL_STEPS.map(() => NEVER)
    let top = 0
    for (let p = 0; p < a.length; p += 4) {
      top = a[p + 1]
      BARREL_STEPS.forEach((min, i) => { if (t[i] === NEVER && top >= min) t[i] = a[p] })
    }
    return { type: 'Feature', properties: { n, f1: f[0], top, t0: t[0], t1: t[1], t2: t[2], t3: t[3] }, geometry: box(cells[2 * n] * dlat, cells[2 * n + 1] * dlon, dlat, dlon) }
  }) }
}
const NEVER = 9999
/** Every cell where at least `least` runs have floating oil at the same hour, in the whole scenario, with fh = the first such hour (the map filters on it). */
export function reachedGeojson(sc, least = 1) {
  const first = new Int16Array(sc.cells.length / 2).fill(-1)
  for (let h = 0; h < sc.hours.length; h++) eachCell(sc, h, (i, k) => { if (k >= least && first[i] < 0) first[i] = h })
  const features = []
  first.forEach((fh, i) => { if (fh >= 0) features.push({ type: 'Feature', properties: { fh }, geometry: square(sc, i) }) })
  return { type: 'FeatureCollection', features }
}
/** Barrels ashore by hour h in the ~550 m spot around fine coast cell n, cumulative (the most each run has had ashore there so
 * far): b = the middle of the ten runs, lo and hi = the lowest and highest. Never add spots up: the model floats oil off one
 * shore onto another. */
export function barrelsNear(sc, n, h) {
  const a = sc.coast_bbl.by_hour[spotOf(sc, n)] || []   // [hour, middle, lowest, highest, …], only the hours something changes
  let r = null
  for (let p = 0; p < a.length && a[p] <= h; p += 4) r = { b: a[p + 1], lo: a[p + 2], hi: a[p + 3] }
  return r
}
const spots = new WeakMap()   // per scenario: '~550 m cell' -> its place in coast_bbl
function spotOf(sc, n) {
  const { cells } = sc.coast_bbl
  if (!spots.has(cells)) spots.set(cells, new Map(sc.coast_bbl.by_hour.map((_, i) => [`${cells[2 * i]},${cells[2 * i + 1]}`, i])))
  const k = Math.round(sc.grid.dlat / sc.coast.dlat)
  return spots.get(cells).get(`${Math.floor(sc.coast.cells[2 * n] / k)},${Math.floor(sc.coast.cells[2 * n + 1] / k)}`)
}
/** Miles or acres reached by hour h, over the ten runs: { mid, lo, hi }. by_hour lists only the hours something changes. */
export function amountAt(byHour, h) {
  let r = null
  for (const s of byHour) { if (s[0] > h) break; r = s }
  return r ? { mid: r[1], lo: r[2], hi: r[3] } : { mid: 0, lo: 0, hi: 0 }
}
