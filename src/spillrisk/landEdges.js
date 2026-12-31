// The inland edge of the two "land near the oil" zones, drawn as bold dots (Josh 2026-12-27). An edge counts as inland when there is
// land on both sides, so the shore itself never gets one. Traced from the zones' picture (landBands.js) for the hour shown.
import maskUrl from './landMask.png'   // 1 = land; prep_land_mask.py, and its grid:
const STEP = 0.00135, WEST = -126.5, my = (lat) => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) * 180 / Math.PI, TOP = my(49.7)
const NEVER = 999, SHORTEST = 12   // squares: smaller loops are specks

async function pixels(url) {
  const r = await fetch(url)
  if (!r.ok) throw new Error(r.status)
  const im = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none' })
  const c = new OffscreenCanvas(im.width, im.height).getContext('2d', { willReadFrequently: true })
  c.drawImage(im, 0, 0)
  return c.getImageData(0, 0, im.width, im.height)
}
let mask = null
const loadMask = () => (mask ||= pixels(maskUrl).catch((e) => { mask = null; throw e }))

/** Is this open water: no land in the ~100 m square under it or the ones touching it? Off the picture counts as land. */
export async function onWater({ lat, lng }) {
  const land = await loadMask(), x = Math.floor((lng - WEST) / STEP), y = Math.floor((TOP - my(lat)) / STEP)
  for (let Y = y - 1; Y <= y + 1; Y++) for (let X = x - 1; X <= x + 1; X++) {
    if (X < 0 || Y < 0 || X >= land.width || Y >= land.height || land.data[4 * (Y * land.width + X)] > 0) return false
  }
  return true
}

/** Every side between two land squares that a zone reaches at different hours: [near, far], each { a, b, lo, hi }. */
export async function loadEdges(url, corners) {
  const [pic, land] = await Promise.all([pixels(url), loadMask()])
  const x0 = Math.round((corners[0][0] - WEST) / STEP) - 1, y0 = Math.round((TOP - my(corners[0][1])) / STEP) - 1   // one square wider all round
  const w = pic.width + 2, ht = pic.height + 2, N = w + 1
  const onLand = (x, y) => { const X = x + x0, Y = y + y0; return X >= 0 && Y >= 0 && X < land.width && Y < land.height && land.data[4 * (Y * land.width + X)] > 0 }
  const zones = [0, 1].map((ch) => {
    const v = new Uint16Array(w * ht)   // 0 = water, else the picture's hour, or NEVER
    for (let y = 0; y < ht; y++) for (let x = 0; x < w; x++) {
      const inside = x > 0 && y > 0 && x < w - 1 && y < ht - 1
      v[y * w + x] = (inside && pic.data[4 * ((y - 1) * pic.width + x - 1) + ch]) || (onLand(x, y) ? NEVER : 0)
    }
    const a = [], b = [], lo = [], hi = []
    const side = (p, q, m, n) => { if (p && q && p !== q) { a.push(m); b.push(n); lo.push(Math.min(p, q)); hi.push(Math.max(p, q)) } }
    for (let y = 0; y < ht; y++) for (let x = 0; x < w; x++) {
      const p = v[y * w + x]
      if (x + 1 < w) side(p, v[y * w + x + 1], y * N + x + 1, (y + 1) * N + x + 1)
      if (y + 1 < ht) side(p, v[(y + 1) * w + x], (y + 1) * N + x, (y + 1) * N + x + 1)
    }
    return { a: Int32Array.from(a), b: Int32Array.from(b), lo: Uint16Array.from(lo), hi: Uint16Array.from(hi) }
  })
  return { zones, N, x0, y0, head: new Int32Array(N * (ht + 1)) }
}

/** The dotted lines when the picture's hour is v: sides joined end to end, then smoothed so they do not look like stairs. */
export function edgeLines({ zones, N, x0, y0, head }, v) {
  const at = (x, y) => [+(WEST + (x + x0) * STEP).toFixed(5), +(Math.atan(Math.exp((TOP - (y + y0) * STEP) * Math.PI / 180)) * 360 / Math.PI - 90).toFixed(5)]
  const features = []
  zones.forEach(({ a, b, lo, hi }, zone) => {
    const live = []
    for (let i = 0; i < a.length; i++) if (lo[i] <= v && hi[i] > v) live.push(i)
    const next = new Int32Array(2 * live.length), used = new Uint8Array(live.length), deg = new Map()
    live.forEach((e, k) => [a[e], b[e]].forEach((n, s) => { next[2 * k + s] = head[n]; head[n] = 2 * k + s + 1; deg.set(n, (deg.get(n) || 0) + 1) }))
    const walk = (start) => {
      const path = [start]
      for (let n = start; ;) {
        let j = head[n]
        while (j && used[(j - 1) >> 1]) j = next[j - 1]
        if (!j) return path
        const k = (j - 1) >> 1
        used[k] = 1; n = (j - 1) & 1 ? a[live[k]] : b[live[k]]; path.push(n)
      }
    }
    const add = (path) => {
      const L = path.length, loop = path[0] === path[L - 1], R = 4, line = []
      if (L < 3 || (loop && L <= SHORTEST)) return
      for (let i = 0; i < L; i += 2) {
        const r = loop ? Math.min(R, (L - 1) >> 2) : Math.min(R, i, L - 1 - i)
        let x = 0, y = 0
        for (let d = -r; d <= r; d++) { const n = path[loop ? (i + d + L - 1) % (L - 1) : i + d]; x += n % N; y += Math.floor(n / N) }
        line.push(at(x / (2 * r + 1), y / (2 * r + 1)))
      }
      if (loop) line.push(line[0])
      else line.push(at(path[L - 1] % N, Math.floor(path[L - 1] / N)))
      features.push({ type: 'Feature', properties: { near: zone === 0 }, geometry: { type: 'LineString', coordinates: line } })
    }
    for (const [n, d] of deg) if (d & 1) add(walk(n))   // open lines first, from where they meet the shore
    for (const n of deg.keys()) for (let p = walk(n); p.length > 1; p = walk(n)) add(p)
    for (const n of deg.keys()) head[n] = 0
  })
  return { type: 'FeatureCollection', features }
}
