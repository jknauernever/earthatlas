/**
 * Waterfront parcels for the water-view prototype: one marker point per parcel, on its boundary in the middle of the
 * stretch that runs along the shoreline. Parcel shapes come from the map's own parcel tiles (source sl-parcels,
 * fid + PIN only), so only parcels the map has loaded are found; street addresses come from the property report's
 * detail shards (propertyPopup.js fetchParcelDetail → the county's address points).
 */
import { toLocal } from './earthviews.js'

const STEP = 3        // meters between boundary samples
const REACH = 12      // a boundary point this close to Friends' shoreline line counts as waterfront
const distToSeg = (p, a, b) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)
}

/** shoreLines: [[lng,lat]…] lines. Returns Map fid → { fid, pin, lng, lat, inland } for parcels with waterfront, skipping `known` fids. */
export function waterfrontParcels(map, ref, shoreLines, known) {
  const out = new Map()
  if (!map.getSource('sl-parcels') || !shoreLines.length) return out
  const segs = []
  for (const line of shoreLines) { const l = line.map(([x, y]) => toLocal(ref, x, y)); for (let i = 1; i < l.length; i++) segs.push([l[i - 1], l[i]]) }
  const near = (p) => segs.some(([a, b]) => Math.abs(p[0] - a[0]) < 400 && Math.abs(p[1] - a[1]) < 400 && distToSeg(p, a, b) <= REACH)
  const byFid = new Map()
  for (const f of map.querySourceFeatures('sl-parcels', { sourceLayer: 'parcels' })) {
    const fid = f.properties.fid
    if (fid == null || known.has(fid)) continue
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : []
    const e = byFid.get(fid) || { pin: f.properties.PIN, rings: [] }
    for (const poly of polys) for (const ring of poly) e.rings.push(ring)
    byFid.set(fid, e)
  }
  for (const [fid, { pin, rings }] of byFid) {
    const front = []
    for (const ring of rings) {
      const l = ring.map(([x, y]) => toLocal(ref, x, y))
      if (!l.some((p) => Math.hypot(p[0], p[1]) < 1500)) continue
      for (let i = 1; i < l.length; i++) {
        const a = l[i - 1], b = l[i], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / STEP))
        for (let k = 0; k < n; k++) { const p = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]; if (near(p)) front.push(p) }
      }
    }
    if (front.length < 3) continue
    const mx = front.reduce((s, p) => s + p[0], 0) / front.length, my = front.reduce((s, p) => s + p[1], 0) / front.length
    const mid = front.reduce((best, p) => (Math.hypot(p[0] - mx, p[1] - my) < Math.hypot(best[0] - mx, best[1] - my) ? p : best))
    // Which way is inland at this waterfront: square to the shoreline at the marker, on the side the parcel's middle is
    // on. A strip lot lying along the shore has its middle almost on the line, so its side is not trusted (sure: false)
    // and is taken from its nearest trusted neighbor below.
    let seg = null, sd = Infinity
    for (const [a, b] of segs) { if (Math.abs(mid[0] - a[0]) > 400 || Math.abs(mid[1] - a[1]) > 400) continue; const d = distToSeg(mid, a, b); if (d < sd) { sd = d; seg = [a, b] } }
    const tx = seg[1][0] - seg[0][0], ty = seg[1][1] - seg[0][1], tl = Math.hypot(tx, ty) || 1, nx = -ty / tl, ny = tx / tl
    const all = rings.flatMap((ring) => ring.map(([x, y]) => toLocal(ref, x, y)))
    const side = (all.reduce((s, p) => s + p[0], 0) / all.length - mid[0]) * nx + (all.reduce((s, p) => s + p[1], 0) / all.length - mid[1]) * ny, sg = side < 0 ? -1 : 1
    out.set(fid, { fid, pin, lng: ref.lng + mid[0] / (111320 * Math.cos(ref.lat * Math.PI / 180)), lat: ref.lat + mid[1] / 110574, inland: [nx * sg, ny * sg], sure: Math.abs(side) >= 6 })
  }
  const trusted = [...out.values(), ...known.values()].filter((p) => p.sure)
  for (const p of out.values()) {
    if (p.sure) continue
    let best = null, bd = 80
    for (const q of trusted) { const [e, n] = toLocal(p, q.lng, q.lat), d = Math.hypot(e, n); if (d < bd) { bd = d; best = q } }
    if (best && p.inland[0] * best.inland[0] + p.inland[1] * best.inland[1] < 0) p.inland = [-p.inland[0], -p.inland[1]]
  }
  return out
}
