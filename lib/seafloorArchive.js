// The seafloor bake's PMTiles archives (scripts/bake-seafloor), opened for range reads. Shared by api/seafloor-tiles.js
// (serves the tiles) and lib/seafloorLand.js (reads them as a land mask).
// Local dev range-reads public/dev-data/seafloor when the archive is there; otherwise, and in production, Blob `seafloor/`.

import { openSync, readSync, existsSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { PMTiles, FetchSource } from 'pmtiles'

const BLOB_PUBLIC_BASE =
  process.env.BLOB_PUBLIC_BASE || 'https://fxj3imydg9misw9w.public.blob.vercel-storage.com'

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
export function seafloorArchive(l, v) {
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
seafloorArchive.forget = (l, v) => cache.delete(`${l}/${v}`)

export const SEAFLOOR_INDEX_URL = `${BLOB_PUBLIC_BASE}/seafloor/index.json`
