// Scenario files (scripts/spillrisk/bake_scenarios.py). Where the oil goes does not depend on the volume, so each
// scenario is two files: <point>--<window>.json (cells, what is reached) and <point>--<window>--<volume>.json
// (the oil budget and barrels ashore, over all ten runs). Cells are packed per hour and unpacked only when that hour is shown.

// A re-bake goes live by uploading under a new stamp and changing DATA_STAMP.
const DATA_STAMP = '20261227-2'   // upload this stamp BEFORE pushing: the page cannot read older files
export const DATA = import.meta.env.DEV ? '/spillrisk-data/v2/' : `https://fxj3imydg9misw9w.public.blob.vercel-storage.com/spillrisk/${DATA_STAMP}/`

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
/** The files count barrels; the page shows U.S. gallons, because few people know what a barrel is (Josh 2026-12-27). */
export const GALLONS = 42
/** Shades of oil ashore in the ~550 m spot (middle of the ten runs): 500, 5,000, 50,000 and 500,000 gallons, in the files' barrels. */
export const BARREL_STEPS = [500, 5000, 50000, 500000].map((g) => g / GALLONS)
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
const members = new WeakMap()   // per scenario: '~550 m cell' -> the hour each test first put oil on its shore
/** How many tests had oil on shore by hour h in the same ~550 m spot barrelsNear counts, and the earliest hour any did. */
export function testsNear(sc, n, h) {
  const k = Math.round(sc.grid.dlat / sc.coast.dlat), key = (i) => `${Math.floor(sc.coast.cells[2 * i] / k)},${Math.floor(sc.coast.cells[2 * i + 1] / k)}`
  if (!members.has(sc)) {
    const all = new Map()
    sc.coast.first.forEach((hs, i) => {
      const id = key(i), t = all.get(id) || all.set(id, Array(sc.members).fill(Infinity)).get(id)
      hs.forEach((x, j) => { const m = +sc.coast.runs[i][j]; if (x < t[m]) t[m] = x })
    })
    members.set(sc, all)
  }
  const t = members.get(sc).get(key(n))
  return { tests: t.filter((x) => x <= h).length, first: Math.min(...t) }
}
const firsts = new WeakMap()
/** The hour oil first lands on any shore: our best estimate (the middle test), or null when that is never. */
export function firstAshore(sc) {
  if (!firsts.has(sc)) {
    const t = Array(sc.members).fill(Infinity), m = sc.members / 2
    sc.coast.first.forEach((hs, n) => hs.forEach((h, i) => { const k = +sc.coast.runs[n][i]; if (h < t[k]) t[k] = h }))
    t.sort((a, b) => a - b)
    const mid = (t[m - 1] + t[m]) / 2
    firsts.set(sc, Number.isFinite(mid) ? Math.round(mid) : null)
  }
  return firsts.get(sc)
}
/** Miles or acres reached by hour h, over the ten runs: { mid, lo, hi }. by_hour lists only the hours something changes. */
export function amountAt(byHour, h) {
  let r = null
  for (const s of byHour) { if (s[0] > h) break; r = s }
  return r ? { mid: r[1], lo: r[2], hi: r[3] } : { mid: 0, lo: 0, hi: 0 }
}
