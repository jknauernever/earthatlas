/**
 * The Salish land grids the recorder's month tracks use (scripts/ships/bake-ais/land_mask.py, region ais-v1 =
 * salish-v6-osm), as bitmaps for line work in Node: api/ship-tracks.js op=recent cleans the recorder's day packs
 * (which skip the land rules) the same way build_tracks.py cleans its months.
 *
 *   data/salish-land/inland-500m.bin.gz   cells more than 500 m inside land (rule 1b: such positions are not drawn)
 *   data/salish-land/land-0m.bin.gz       every land cell (rule 1c: a straight line with 300 m+ over land is split)
 *
 * Grid: CELL 0.0005° from the box's south-west corner, cell = row * NX + col (row from the south); bits packed
 * big-endian (numpy.packbits). Rebuilt from the bake's cache/land/salish-v6-osm-*.parquet only if those change.
 */
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'data', 'salish-land')
export const LAND_BOX = { w: -126.2, s: 47.0, e: -122.05, n: 49.6 }
const CELL = 0.0005
const NX = Math.round((LAND_BOX.e - LAND_BOX.w) / CELL)
const NY = Math.round((LAND_BOX.n - LAND_BOX.s) / CELL)
const LINE_STEP_M = 100      // build_tracks.py LINE_STEP_M
const LINE_LAND_MIN_M = 300  // build_tracks.py LINE_LAND_MIN_M

let grids = null
function load() {
  if (!grids) grids = { inland: gunzipSync(readFileSync(path.join(DIR, 'inland-500m.bin.gz'))), land: gunzipSync(readFileSync(path.join(DIR, 'land-0m.bin.gz'))) }
  return grids
}
function bit(buf, lon, lat) {
  if (lon < LAND_BOX.w || lon >= LAND_BOX.e || lat < LAND_BOX.s || lat >= LAND_BOX.n) return false
  const i = Math.floor((lat - LAND_BOX.s) / CELL) * NX + Math.floor((lon - LAND_BOX.w) / CELL)
  return i >= 0 && i < NX * NY && ((buf[i >> 3] >> (7 - (i & 7))) & 1) === 1
}
const metres = (ax, ay, bx, by) => Math.hypot((bx - ax) * 111320 * Math.cos(((ay + by) / 2) * Math.PI / 180), (by - ay) * 111320)

/** A line's vertices (c: [[lon,lat]…], ts: per-vertex times) split into the runs a ship could have sailed:
 *  vertices deep inland dropped, and a run cut where a straight segment crosses LINE_LAND_MIN_M or more of land. */
export function waterRuns(c, ts) {
  const { inland, land } = load()
  const runs = []
  let run = null
  for (let k = 0; k < c.length; k++) {
    const [x, y] = c[k]
    if (bit(inland, x, y)) { if (run?.c.length >= 2) runs.push(run); run = null; continue }
    if (run) {
      const [px, py] = run.c[run.c.length - 1]
      const d = metres(px, py, x, y)
      if (d >= LINE_LAND_MIN_M) {
        const steps = Math.ceil(d / LINE_STEP_M)
        let over = 0
        for (let s = 1; s < steps; s++) if (bit(land, px + ((x - px) * s) / steps, py + ((y - py) * s) / steps)) over++
        if (over * LINE_STEP_M >= LINE_LAND_MIN_M) { if (run.c.length >= 2) runs.push(run); run = null }
      }
    }
    if (!run) run = { c: [], ts: [] }
    run.c.push(c[k]); run.ts.push(ts[k])
  }
  if (run?.c.length >= 2) runs.push(run)
  return runs
}
