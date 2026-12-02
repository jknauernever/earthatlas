/**
 * Local aerial photo tiles that need cleaning before the map can lay them over Mapbox satellite (Josh 2026-10-10).
 *
 *   GET /api/aerial-tiles?src=sjc&z={z}&x={x}&y={y}  → 256 px WebP with transparency
 *   GET /api/aerial-tiles?src=sjc&yr=2013&z=…           → an earlier year (Josh 2026-10-16: the /ships year picker)
 *
 * Also clears the photos' open water: only land and the water beside it stay, fading out from 100 ft to 300 ft offshore (see `offshoreMeters` below).
 *
 * San Juan County's 2025 aerials (src/lib/localAerials.js) paint a flat blue-grey (#3f6073) wherever the photos end, and
 * the county server ignores transparent=true, so on /ships its coverage box showed as a big light-blue rectangle over the
 * water. This fetches the county's lossless PNG for the tile, turns that fill colour transparent where it forms solid areas
 * (clearSolidFill: so only the photos remain, with their natural edges, and water of the same colour inside them stays) and caches the result at the CDN for 30 days, so each tile is processed once.
 * Some earlier years paint near-white (#fdfdfd) instead, or both (1932); white is only cleared where it touches the tile's
 * edge (flood fill), so white roofs and surf inside the photos stay.
 * Node runtime (sharp).
 */
import sharp from 'sharp'
import { nearLandMask } from '../lib/seafloorLand.js'

let emptyWebp = null
const emptyTile = async () => (emptyWebp ??= await sharp({ create: { width: 256, height: 256, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).webp({ lossless: true }).toBuffer())

// The county's published years (Basemaps/Aerials_<year>); fills sampled 2026-10-16 over Haro Strait for every year.
const SJC_YEARS = [1932, 1990, 1998, 2004, 2006, 2008, 2013, 2016, 2019, 2022, 2023, 2025]
const SOURCES = {
  sjc: {
    url: (yr) => `https://gis.sanjuancountywa.gov/arcgis/rest/services/Basemaps/Aerials_${yr}/MapServer/export`,
    years: SJC_YEARS, defaultYear: 2025,
    fill: [63, 96, 115],      // the county mosaic's own background colour (sampled; exact in its PNG output)
    tol: 2,                   // PNG is lossless: the fill is exact, so a near-zero tolerance never eats photo pixels
    edgeFill: [253, 253, 253], // earlier years' white background: cleared only where connected to the tile edge
    bounds: [-123.25, 48.4, -122.7, 48.81],
    // Keep the photos to the land and this much water beside it (Josh 2026-12-02: 300 ft, so docks, marinas and moorings
    // stay; whole to a third of that, then fading); farther out Mapbox's imagery shows. The photos' open water is lighter than Mapbox's and showed as rectangles
    // under the seafloor tint. Land comes from the seafloor depth tiles (lib/seafloorLand.js).
    offshoreMeters: 91.44,
  },
}

/** Flood-fill transparency from the tile's edge through pixels of exactly `rgb` (and through already-cleared pixels). */
function clearEdgeFill(data, w, h, [r, g, b]) {
  const is = (p) => data[p * 4 + 3] === 0 || (data[p * 4] === r && data[p * 4 + 1] === g && data[p * 4 + 2] === b)
  const seen = new Uint8Array(w * h)
  const stack = []
  for (let i = 0; i < w; i++) stack.push(i, (h - 1) * w + i)
  for (let j = 0; j < h; j++) stack.push(j * w, j * w + w - 1)
  while (stack.length) {
    const p = stack.pop()
    if (seen[p] || !is(p)) continue
    seen[p] = 1
    data[p * 4 + 3] = 0
    const px = p % w, py = (p - px) / w
    if (px > 0) stack.push(p - 1)
    if (px < w - 1) stack.push(p + 1)
    if (py > 0) stack.push(p - w)
    if (py < h - 1) stack.push(p + w)
  }
}

/**
 * Clear the fill: every pixel within `tol` of `rgb` that lies in or beside a solid block of it ((2r+1)² pixels that all
 * match). The county's fill is one flat colour over large areas; real water in the photos only touches that colour in
 * scattered pixels and small patches, which stay (2026-10-17: clearing every matching pixel punched speckled holes in the
 * water, e.g. around Reef Island, through which Mapbox's darker imagery showed). The tile edge never breaks a block.
 */
function clearSolidFill(data, w, h, [fr, fg, fb], tol, r = 2) {
  const m = new Uint8Array(w * h)
  for (let p = 0; p < w * h; p++) {
    m[p] = Math.abs(data[p * 4] - fr) <= tol && Math.abs(data[p * 4 + 1] - fg) <= tol && Math.abs(data[p * 4 + 2] - fb) <= tol ? 1 : 0
  }
  const core = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!m[y * w + x]) continue
    let all = 1
    for (let j = -r; j <= r && all; j++) for (let i = -r; i <= r; i++) {
      const xx = x + i, yy = y + j
      if (xx >= 0 && yy >= 0 && xx < w && yy < h && !m[yy * w + xx]) { all = 0; break }
    }
    core[y * w + x] = all
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!m[y * w + x]) continue
    let near = 0
    for (let j = -r; j <= r && !near; j++) for (let i = -r; i <= r; i++) {
      const xx = x + i, yy = y + j
      if (xx >= 0 && yy >= 0 && xx < w && yy < h && core[yy * w + xx]) { near = 1; break }
    }
    if (near) data[(y * w + x) * 4 + 3] = 0
  }
}

const HALF = 20037508.342789244
function tileBbox(z, x, y) {
  const size = (2 * HALF) / 2 ** z
  return [x * size - HALF, HALF - (y + 1) * size, (x + 1) * size - HALF, HALF - y * size]
}

export default async function handler(req, res) {
  const q = new URL(req.url, 'http://x').searchParams
  const src = SOURCES[q.get('src')]
  const [z, x, y] = ['z', 'x', 'y'].map((k) => Number(q.get(k)))
  const yr = q.has('yr') ? Number(q.get('yr')) : src?.defaultYear
  if (!src || ![z, x, y].every(Number.isInteger) || z < 0 || z > 22 || !src.years.includes(yr)) { res.statusCode = 400; return res.end('bad request') }
  const bbox = tileBbox(z, x, y)
  const params = new URLSearchParams({ bbox: bbox.join(','), bboxSR: '3857', imageSR: '3857', size: '256,256', format: 'png24', transparent: 'false', f: 'image' })
  let png
  // The map cancels tiles it no longer needs (panning, zooming past); stop asking the county for those too.
  const gone = new AbortController()
  res.on('close', () => { if (!res.writableFinished) gone.abort() })
  try {
    // The county server renders each tile on request and now and then fails or stalls under a burst of map requests;
    // the map never asks for a failed tile again (it stays a hole), so a quick failure is tried up to 3 times. A stall
    // (8 s timeout) is not retried: on 2026-10-19 one visitor at zoom 17 sent ~650 tiles in 5 minutes, the county server
    // stalled, and retrying each stalled tile 3 times only added load (205 tiles failed in 12 seconds).
    for (let attempt = 1; ; attempt++) {
      try {
        const r = await fetch(`${src.url(yr)}?${params}`, { signal: AbortSignal.any([AbortSignal.timeout(8000), gone.signal]) })
        if (!r.ok) throw new Error(`upstream ${r.status}`)
        png = Buffer.from(await r.arrayBuffer())
        break
      } catch (e) {
        if (attempt >= 3 || e?.name === 'TimeoutError' || gone.signal.aborted) throw e
        await new Promise((ok) => setTimeout(ok, 300 * attempt))
      }
    }
  } catch (e) {
    if (gone.signal.aborted) return   // the map cancelled this tile: nobody is waiting for an answer
    console.error('[aerial-tiles]', q.get('src'), yr, z, x, y, e?.message)
    res.statusCode = 502; res.setHeader('Cache-Control', 'no-store'); return res.end('upstream failed')
  }
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const [fr, fg, fb] = src.fill
  clearSolidFill(data, info.width, info.height, [fr, fg, fb], src.tol)
  if (src.edgeFill && yr !== src.defaultYear) clearEdgeFill(data, info.width, info.height, src.edgeFill)
  // Open water goes transparent. If the depth tiles cannot be read the tile is served whole, and only briefly cached.
  let clipped = true
  if (src.offshoreMeters) {
    try {
      const keep = await nearLandMask(z, x, y, src.offshoreMeters)
      for (let p = 0; p < keep.length; p++) if (keep[p] < data[p * 4 + 3]) data[p * 4 + 3] = keep[p]
    } catch (e) {
      clipped = false
      console.error('[aerial-tiles] land mask', z, x, y, e?.message)
    }
  }
  let kept = 0
  for (let i = 3; i < data.length; i += 4) if (data[i]) kept++
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Cache-Control', clipped ? 'public, max-age=86400, s-maxage=2592000, stale-while-revalidate=604800' : 'public, max-age=60, s-maxage=300')
  // Nothing but fill: a fully transparent tile, so Mapbox shows its own imagery. (Not 204: Mapbox tries to decode the
  // empty body as an image and logs "could not be decoded" for every such tile.)
  if (!kept) { res.statusCode = 200; res.setHeader('Content-Type', 'image/webp'); return res.end(await emptyTile()) }
  const out = await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).webp({ quality: 82, alphaQuality: 100 }).toBuffer()
  res.statusCode = 200
  res.setHeader('Content-Type', 'image/webp')
  return res.end(out)
}
