/**
 * Weekly refresh of ships.fcc_ship_lookup, the FCC ship-licence name lookup the web intake page (earthatlas.org/ships/intake)
 * uses. Started by .github/workflows/ships-fcc-weekly.yml (Josh 2026-11-26: no recurring job may depend on a Mac; this
 * replaces the launchd job scripts/ships/fcc-weekly.sh).
 *
 * Same split as the other data workflows: GitHub Actions downloads the FCC file (44 MB zipped, ~400 MB unzipped: too big
 * to unpack in a function) and reads it into lookup rows with no database credentials; it stages them on Blob with a
 * one-file upload token (api/cron/ships-upload-token.js) and calls here, where the database write happens.
 *
 *   POST ?status=1            → { ok, loaded }   the FCC "File Creation Date" of the file last loaded whole ('' if none)
 *   POST { pathname }         → { ok, unchanged } | { ok, before, written, deleted, after }
 *                               409 { ok: false, gate: true, error } when the file has under 90% of the table's rows
 *   POST { pathname, dry: true } reads and checks the staged file, writes nothing → { ok, dry, stamp, rows }
 *
 * The load itself (one transaction, only rows that differ, never an empty table) is lib/ships/fccLookup.js, the same code
 * `prod.sh fcc-lookup` runs by hand.
 *
 * In place of the Mac job's pg_dump of the table: the staged files are the backups. The table is nothing but one FCC
 * file's rows, so re-applying an earlier staged file ({ pathname, force: true }) puts it back. The newest 8 are kept.
 *
 * Node runtime: @neondatabase/serverless Pool (a transaction with a temp table) and @vercel/blob.
 */
import { gunzipSync } from 'node:zlib'
import { list as blobList, del as blobDel } from '@vercel/blob'
import { shipsPool, DEFAULT_SCHEMA as S } from '../../lib/ships/db.js'
import { applyFccLookup, loadedFccStamp } from '../../lib/ships/fccLookup.js'

export const maxDuration = 300

const BLOB_BASE = process.env.BLOB_PUBLIC_BASE || 'https://fxj3imydg9misw9w.public.blob.vercel-storage.com'
export const STAGE_PREFIX = 'ships/bake-inputs/fcc-lookup/'
// One file per workflow run (date + run id), never overwritten, so a read right after the upload cannot see an old copy.
export const STAGE_FILE = /^ships\/bake-inputs\/fcc-lookup\/\d{4}-\d{2}-\d{2}-[0-9a-z]{1,20}\.json\.gz$/
const KEEP = 8

/** Parse and check a staged file's bytes. Throws on anything that is not a list of lookup rows. */
export function readStaged(buf) {
  const doc = JSON.parse(gunzipSync(buf).toString('utf8'))
  const { stamp, names, rows } = doc || {}
  if (typeof stamp !== 'string' || !stamp || !Array.isArray(rows)) throw new Error('staged file: no stamp or rows')
  if (names != null && !(Array.isArray(names) && names.length && names.every((n) => typeof n === 'string' && n))) throw new Error('staged file: bad names')
  if (!names && rows.length < 1000) throw new Error(`staged file: only ${rows.length} rows in a whole file`)
  if (rows.length > 1_000_000) throw new Error(`staged file: ${rows.length} rows`)
  for (const r of rows) {
    if (!r || typeof r.usi !== 'string' || !r.usi || !/^\d{9}$/.test(r.mmsi || '') || typeof r.ship_name !== 'string' || !r.ship_name || typeof r.name_norm !== 'string') {
      throw new Error(`staged file: bad row ${JSON.stringify(r).slice(0, 120)}`)
    }
    if (names && !names.includes(r.name_norm)) throw new Error(`staged file: row ${r.usi} is not one of the named boats`)
  }
  return { stamp, only: names ? new Set(names) : null, list: rows }
}

async function prune() {
  const { blobs } = await blobList({ prefix: STAGE_PREFIX, limit: 1000 })
  const old = blobs.filter((b) => STAGE_FILE.test(b.pathname)).sort((a, b) => new Date(b.uploadedAt) - new Date(a.uploadedAt)).slice(KEEP)
  if (old.length) await blobDel(old.map((b) => b.url))
  return old.length
}

export default async function handler(req, res) {
  const secret = process.env.CRON_SECRET
  const auth = req.headers['authorization'] || req.headers['Authorization']
  if (!secret || auth !== `Bearer ${secret}`) { res.statusCode = 401; return res.end('Unauthorized') }
  if (req.method !== 'POST') { res.statusCode = 405; return res.end('POST only') }
  const send = (code, body) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)) }
  const pool = shipsPool()
  try {
    if (new URL(req.url, 'http://x').searchParams.get('status') === '1') return send(200, { ok: true, loaded: await loadedFccStamp(pool, S) })
    const chunks = []
    for await (const c of req) chunks.push(c)
    const { pathname, force = false, dry = false } = JSON.parse(Buffer.concat(chunks).toString() || '{}')
    if (!STAGE_FILE.test(pathname || '')) return send(400, { ok: false, error: `path not allowed: ${pathname}` })
    const r = await fetch(`${BLOB_BASE}/${pathname}`)
    if (!r.ok) return send(502, { ok: false, error: `staged file ${pathname}: HTTP ${r.status}` })
    const { stamp, only, list } = readStaged(Buffer.from(await r.arrayBuffer()))
    if (dry) return send(200, { ok: true, dry: true, stamp, rows: list.length, names: only ? [...only] : null })
    const t0 = Date.now()
    const out = await applyFccLookup(pool, S, { stamp, list, only, force: force === true })
    const pruned = await prune().catch((e) => { console.error('ships-fcc-lookup prune', e); return 0 })
    return send(200, { ok: true, stamp, ...out, pruned, seconds: Math.round((Date.now() - t0) / 1000) })
  } catch (e) {
    if (e.code === 'GATE') return send(409, { ok: false, gate: true, error: e.message })
    console.error('ships-fcc-lookup', e)
    return send(500, { ok: false, error: String(e?.message || e).slice(0, 500) })
  } finally {
    await pool.end().catch(() => {})
  }
}
