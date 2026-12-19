/**
 * Headings for photos whose sun could not be placed (q 3), from what a prepared tour already holds: no images fetched.
 *
 * The camera is fixed to the boat, so its heading is the direction of travel plus the angle it is mounted at. That
 * angle is read off the photos that do have a sun heading: the middle value over the measured photos within 10 either
 * side in the same stretch (3 or more), else the stretch's own when 60% of its measured photos agree within 20°.
 * A filled photo gets q 5. Checked on San Juan County's 56 tours by leaving each measured photo out: the middle error
 * is 5° (9° for the bare direction of travel), 23° at the 90th percentile; a kayak yaws more than a boat.
 *
 *   fillHeadings(index) → { filled, left }   (changes index.h and index.q in place)
 */
const R = Math.PI / 180
const bearing = (p, q) => (Math.atan2((q[0] - p[0]) * Math.cos(p[1] * R), q[1] - p[1]) / R + 360) % 360
const meters = (p, q) => Math.hypot((q[0] - p[0]) * 111320 * Math.cos(p[1] * R), (q[1] - p[1]) * 110574)
const diff = (a, b) => ((a - b + 540) % 360) - 180
// The value with the least total angular distance to the others (a median that works across 0°/360°)
const middle = (v) => { let best = null; for (const c of v) { const s = v.reduce((n, x) => n + Math.abs(diff(x, c)), 0); if (!best || s < best.s) best = { c, s } } return best.c }
const thin = (v, max) => (v.length > max ? v.filter((_, k) => k % Math.ceil(v.length / max) === 0) : v)

export function fillHeadings(x, { window = 10 } = {}) {
  const n = x.id.length, P = (i) => [x.lng[i], x.lat[i]]
  // Direction of travel: across the photos at least 8 m apart around this one (a drifting boat has none)
  const travel = new Array(n).fill(null), mount = new Array(n).fill(null)
  for (let i = 0; i < n; i++) {
    let a = i, b = i
    while (a > 0 && x.st[a - 1] === x.st[i] && meters(P(a), P(i)) < 6) a--
    while (b < n - 1 && x.st[b + 1] === x.st[i] && meters(P(b), P(i)) < 6) b++
    if (meters(P(a), P(b)) >= 8) travel[i] = bearing(P(a), P(b))
    if (x.q[i] <= 1 && x.h[i] != null && travel[i] != null) mount[i] = diff(x.h[i], travel[i])
  }
  const byStretch = new Map()
  for (let i = 0; i < n; i++) if (mount[i] != null) { if (!byStretch.has(x.st[i])) byStretch.set(x.st[i], []); byStretch.get(x.st[i]).push(mount[i]) }
  const steady = new Map()
  for (const [st, v] of byStretch) { if (v.length < 8) continue; const m = middle(thin(v, 300)); if (v.filter((o) => Math.abs(diff(o, m)) <= 20).length / v.length >= 0.6) steady.set(st, m) }
  let filled = 0, left = 0
  const h = [...x.h], q = [...x.q]
  for (let i = 0; i < n; i++) {
    if (x.q[i] !== 3) continue
    let off = null
    if (travel[i] != null) {
      const near = []
      for (let j = Math.max(0, i - window); j <= Math.min(n - 1, i + window); j++) if (x.st[j] === x.st[i] && mount[j] != null) near.push(mount[j])
      off = near.length >= 3 ? middle(near) : steady.get(x.st[i]) ?? null
    }
    if (off == null) { left++; continue }
    h[i] = Math.round(((travel[i] + off + 360) % 360) * 10) / 10; q[i] = 5; filled++
  }
  x.h = h; x.q = q
  return { filled, left }
}

/**
 * A few tours carry a clock error: partway through, the camera's date jumps by whole years (one 2026 tour
 * continues as 2029 ten seconds later). When a tour's photos fall in more than one year and the date in the
 * tour's name (…-MM-DD-YY) is one of those years, photos dated 300+ days away from the named year's photos are
 * moved to that year, keeping month, day and time. Returns how many photos were moved.
 */
export function fixYears(x, tour) {
  const g = /-(\d{1,2})-(\d{1,2})-(\d{2}|\d{4})$/.exec(tour || '')
  if (!g) return 0
  const named = Number(g[3]) < 100 ? 2000 + Number(g[3]) : Number(g[3])
  const yr = (sec) => new Date(sec * 1000).getUTCFullYear()
  const own = x.t.filter((sec, i) => x.q[i] !== 4 && yr(sec) === named).sort((a, b) => a - b)
  if (!own.length || own.length === x.t.length) return 0
  const mid = own[own.length >> 1]
  let moved = 0
  x.t = x.t.map((sec) => {
    if (yr(sec) === named || Math.abs(sec - mid) < 300 * 86400) return sec
    const d = new Date(sec * 1000); d.setUTCFullYear(named); moved++
    return Math.round(d.getTime() / 1000)
  })
  return moved
}
