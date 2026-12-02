// Which pixels of a map tile lie on land or within a set distance of it, read from the live seafloor depth tiles
// (scripts/bake-seafloor: depth 0 = land, and a tile that is all land is not stored).
//
// Used by api/aerial-tiles.js to keep San Juan County's aerial photos to the land and a strip of water beside it
// (Josh 2026-12-02: the photos' open water, lighter than Mapbox's, showed as rectangles under the seafloor tint).
//
// The mask is read at zoom 13 at most (about 13 m a pixel here), from the regional tier (`mdepth`, zooms 8-13) and, where
// that tier leaves a zoom-13 tile to the close-in tier, from `depth`. Closer zooms stretch it, smoothly: the distance to
// land is what is stretched, not the yes/no answer.

import sharp from 'sharp'
import { seafloorArchive, SEAFLOOR_INDEX_URL } from './seafloorArchive.js'

const MASK_MAXZOOM = 13, MASK_MINZOOM = 8
const EARTH = 40075016.686

let index = null, indexAt = 0
async function liveIndex() {
  if (index && Date.now() - indexAt < 600_000) return index
  const r = await fetch(SEAFLOOR_INDEX_URL, { signal: AbortSignal.timeout(5000) })
  if (!r.ok) throw new Error(`seafloor index ${r.status}`)
  index = await r.json(); indexAt = Date.now()
  return index
}

/** One 256 px mask tile: 1 = land. A tile neither tier stores is all land. */
async function landTile(tiers, z, x, y) {
  const n = 2 ** z
  if (y < 0 || y >= n) return null
  x = ((x % n) + n) % n
  const tries = z === MASK_MAXZOOM ? [['depth', tiers.h], ['mdepth', tiers.m]] : [['mdepth', tiers.m]]
  for (const [layer, tier] of tries) {
    if (!tier || z < tier.minzoom || z > tier.maxzoom) continue
    const t = await seafloorArchive(layer, tier.version).getZxy(z, x, y)
    if (!t) continue
    const { data, info } = await sharp(Buffer.from(t.data)).removeAlpha().resize(256, 256, { kernel: 'nearest' }).raw().toBuffer({ resolveWithObject: true })
    const land = new Uint8Array(256 * 256)
    for (let p = 0; p < land.length; p++) land[p] = (data[p * info.channels] | data[p * info.channels + 1] | data[p * info.channels + 2]) === 0 ? 1 : 0
    return land
  }
  return null
}

/**
 * For tile z/x/y (256 px): a Uint8Array of opacity, 255 on land and out to `solidMeters` from it, easing to 0 at `meters`
 * (a feathered edge, Josh 2026-12-02: a hard cut drew a line in the water).
 * Throws when the depth tiles cannot be read; the caller decides what to serve then.
 */
export async function nearLandMask(z, x, y, meters, solidMeters = meters / 3) {
  const tiers = (await liveIndex()).tiers
  if (!tiers?.m) throw new Error('seafloor index has no regional tier')
  const mz = Math.max(MASK_MINZOOM, Math.min(MASK_MAXZOOM, z))
  const k = 2 ** (z - mz)                       // output pixels per mask pixel (>= 1; z below MASK_MINZOOM is not asked for)
  const lat = Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / 2 ** z))) * 180 / Math.PI
  // The distance in mask pixels; never under 1.5, so that zoomed out (where it is less than a pixel) the shore itself is not nibbled.
  const R = Math.max(1.5, meters / (EARTH * Math.cos(lat * Math.PI / 180) / (256 * 2 ** mz)))
  const R0 = Math.min(R - 1, R * solidMeters / meters)   // the fade is at least one mask pixel wide
  const pad = Math.ceil(R) + 2
  // The tile's window in the mask zoom's global pixels, grown by the distance on every side.
  const gx = (x * 256) / k, gy = (y * 256) / k, span = 256 / k
  const x0 = Math.floor(gx) - pad, y0 = Math.floor(gy) - pad
  const w = Math.ceil(gx + span) + pad - x0, h = Math.ceil(gy + span) + pad - y0
  const land = new Uint8Array(w * h)
  const jobs = []
  for (let ty = Math.floor(y0 / 256); ty <= Math.floor((y0 + h - 1) / 256); ty++) {
    for (let tx = Math.floor(x0 / 256); tx <= Math.floor((x0 + w - 1) / 256); tx++) {
      jobs.push(landTile(tiers, mz, tx, ty).then((t) => {
        for (let j = 0; j < 256; j++) {
          const yy = ty * 256 + j - y0
          if (yy < 0 || yy >= h) continue
          for (let i = 0; i < 256; i++) {
            const xx = tx * 256 + i - x0
            if (xx >= 0 && xx < w) land[yy * w + xx] = t ? t[j * 256 + i] : 1
          }
        }
      }))
    }
  }
  await Promise.all(jobs)

  // Distance to the nearest land pixel, in mask pixels, capped just past R.
  const offs = []
  for (let j = -pad; j <= pad; j++) for (let i = -pad; i <= pad; i++) { const d = Math.hypot(i, j); if (d <= pad) offs.push([d, i, j]) }
  offs.sort((a, b) => a[0] - b[0])
  const dist = new Float32Array(w * h)
  for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
    let d = pad + 1
    for (const [od, i, j] of offs) {
      const ax = xx + i, ay = yy + j
      if (ax >= 0 && ay >= 0 && ax < w && ay < h && land[ay * w + ax]) { d = od; break }
    }
    dist[yy * w + xx] = d
  }

  const at = (xx, yy) => dist[Math.max(0, Math.min(h - 1, yy)) * w + Math.max(0, Math.min(w - 1, xx))]
  const keep = new Uint8Array(256 * 256)
  for (let py = 0; py < 256; py++) for (let px = 0; px < 256; px++) {
    // The output pixel's centre in mask pixel-centre coordinates, then a bilinear read of the distance.
    const fx = gx + (px + 0.5) / k - 0.5 - x0, fy = gy + (py + 0.5) / k - 0.5 - y0
    const ix = Math.floor(fx), iy = Math.floor(fy), ax = fx - ix, ay = fy - iy
    const d = at(ix, iy) * (1 - ax) * (1 - ay) + at(ix + 1, iy) * ax * (1 - ay) + at(ix, iy + 1) * (1 - ax) * ay + at(ix + 1, iy + 1) * ax * ay
    const t = Math.max(0, Math.min(1, (R - d) / (R - R0)))
    keep[py * 256 + px] = Math.round(255 * t * t * (3 - 2 * t))   // smoothstep: no visible start or end to the fade
  }
  return keep
}
