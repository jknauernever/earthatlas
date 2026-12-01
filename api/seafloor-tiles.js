// Seafloor depth tiles for the shared seafloor layer (src/lib/seafloor.js; bake: scripts/bake-seafloor/bake.py).
//
//   /api/seafloor-tiles?l=depth|shade|mdepth|mshade|gdepth|gshade|contours&v=<bake stamp>&z=<z>&x=<x>&y=<y>
//
// One PMTiles archive per layer per bake: depth and shade are PNG value tiles the browser colors with Mapbox
// `raster-color` (plain = the close-in tier, m = the regional tier, g = the world tier; see bake.py); contours are vector
// tiles (layers `ct` and `cs`). Same shape as api/spun-tiles.js (range-read the
// archive, hand back the stored tile). The stamp is in the file name, so a re-bake never overwrites a live archive under
// the CDN's cache, and tiles cache hard.
//
// Local dev range-reads public/dev-data/seafloor; production reads Blob `seafloor/`.

import { openSync, readSync, existsSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import zlib from 'node:zlib'
import { PMTiles, FetchSource } from 'pmtiles'

const BLOB_PUBLIC_BASE =
  process.env.BLOB_PUBLIC_BASE || 'https://fxj3imydg9misw9w.public.blob.vercel-storage.com'

const LAYERS = new Set(['depth', 'shade', 'mdepth', 'mshade', 'gdepth', 'gshade', 'contours'])
const STAMP = /^\d{8}(-sample)?$/
// Land, open water outside the data and the tiles a tier leaves to the tier above are never stored; they must still decode.
const EMPTY_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNgAAIAAAUAAen63NgAAAAASUVORK5CYII=', 'base64')
const FILE = (l, v) => `seafloor-${l}-${v}.pmtiles`
const localPath = (l, v) => resolve(process.cwd(), `public/dev-data/seafloor/${FILE(l, v)}`)
const blobUrl = (l, v) => `${BLOB_PUBLIC_BASE}/seafloor/${FILE(l, v)}`

class LocalFileSource {
  constructor(path) { this.fd = openSync(path, 'r'); this.path = path }
  getKey() { return this.path }
  async getBytes(offset, length) {
    const buf = Buffer.alloc(length) // not allocUnsafe: a short read must fail to decode, not draw garbage
    const n = readSync(this.fd, buf, 0, length, offset)
    return { data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + n) }
  }
}

const cache = new Map()
function archive(l, v) {
  const id = `${l}/${v}`, local = localPath(l, v)
  let got = cache.get(id)
  if (existsSync(local)) {
    const mtime = statSync(local).mtimeMs
    if (!got || got.key !== local || got.mtime !== mtime) {
      got = { key: local, mtime, p: new PMTiles(new LocalFileSource(local)) }
      cache.set(id, got)
    }
    return got.p
  }
  const url = blobUrl(l, v)
  if (!got || got.key !== url) {
    got = { key: url, p: new PMTiles(new FetchSource(url)) }
    cache.set(id, got)
    if (cache.size > 12) cache.delete(cache.keys().next().value)
  }
  return got.p
}

export default async function handler(req, res) {
  const { searchParams } = new URL(req.url, 'http://localhost')
  const l = searchParams.get('l'), v = searchParams.get('v') || ''
  if (!LAYERS.has(l) || !STAMP.test(v)) { res.statusCode = 400; return res.end('bad layer or bake stamp') }
  const z = Number(searchParams.get('z'))
  const x = Number(searchParams.get('x'))
  const y = Number(searchParams.get('y'))
  if (![z, x, y].every(Number.isInteger) || z < 0 || z > 24) {
    res.statusCode = 400
    return res.end('bad tile coords')
  }

  let tile
  try {
    tile = await archive(l, v).getZxy(z, x, y)
  } catch {
    cache.delete(`${l}/${v}`)
    res.statusCode = 502
    res.setHeader('Cache-Control', 'no-store')
    return res.end('tile read failed')
  }

  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=604800')
  if (l !== 'contours') {
    res.statusCode = 200
    res.setHeader('Content-Type', 'image/png')
    return res.end(tile ? Buffer.from(tile.data) : EMPTY_PNG)
  }
  if (!tile) { res.statusCode = 204; return res.end() }
  const buf = Buffer.from(tile.data)
  res.statusCode = 200
  res.setHeader('Vary', 'Accept-Encoding')   // see api/parcel-tiles.js: keep gzip and identity variants apart at the CDN
  res.setHeader('Content-Type', 'application/x-protobuf')
  res.setHeader('Content-Encoding', 'gzip')
  res.end(buf[0] === 0x1f && buf[1] === 0x8b ? buf : zlib.gzipSync(buf))
}
