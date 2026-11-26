/**
 * Store Metro Vancouver air-permit documents that changed in place, for the weekly check
 * (.github/workflows/ships-mv-weekly.yml; Josh 2026-11-26: no recurring job may depend on a Mac. Until then the check ran
 * from launchd on Josh's Mac and called `prod.sh import-bc-permits` itself).
 *
 * The runner (macOS, for the same OCR the documents were first read with) re-reads the changed document, writes the
 * check's whole document cache as one bundle on Blob with a one-file upload token (api/cron/ships-upload-token.js) and
 * calls here: no database credentials in GitHub. This stores the bundle's documents with importMvPermits, the code
 * `npm run ships:import-bc-permits` uses: a changed file becomes a new evidence version, an unchanged one creates
 * nothing, nothing is deleted. Only documents lib/ships/data/salish-facilities.json names, on metrovancouver.org, are read
 * from the bundle (lib/ships/mvRefresh.js).
 *
 *   POST { pathname }             → { ok, permits, documents, recordsCreated, problems: [...] }
 *   POST { pathname, dry: true }  → { ok, dry, documents }   reads and checks the bundle, writes nothing
 *
 * The other BC sources (EMA register, NRCED, EAO) are not touched: they change only when a person re-runs the import.
 */
import { shipsPool, DEFAULT_SCHEMA as S } from '../../lib/ships/db.js'
import { readMvBundle, applyMvDocs, MV_BUNDLE } from '../../lib/ships/mvRefresh.js'
import data from '../../lib/ships/data/salish-facilities.json' with { type: 'json' }

export const maxDuration = 300
const BLOB_BASE = process.env.BLOB_PUBLIC_BASE || 'https://fxj3imydg9misw9w.public.blob.vercel-storage.com'

export default async function handler(req, res) {
  const secret = process.env.CRON_SECRET
  const auth = req.headers['authorization'] || req.headers['Authorization']
  if (!secret || auth !== `Bearer ${secret}`) { res.statusCode = 401; return res.end('Unauthorized') }
  if (req.method !== 'POST') { res.statusCode = 405; return res.end('POST only') }
  const send = (code, body) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)) }
  let pool = null
  try {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const { pathname, dry = false } = JSON.parse(Buffer.concat(chunks).toString() || '{}')
    // Never "current": that name is only written after a successful store, so it cannot be what is being stored.
    if (!MV_BUNDLE.test(pathname || '') || /\/current\.json\.gz$/.test(pathname)) return send(400, { ok: false, error: `path not allowed: ${pathname}` })
    const r = await fetch(`${BLOB_BASE}/${pathname}`)
    if (!r.ok) return send(502, { ok: false, error: `bundle ${pathname}: HTTP ${r.status}` })
    const docs = readMvBundle(Buffer.from(await r.arrayBuffer()), data)
    if (dry) return send(200, { ok: true, dry: true, documents: docs.size })
    pool = shipsPool()
    const out = await applyMvDocs(pool, S, data, docs)
    return send(200, { ok: true, ...out })
  } catch (e) {
    console.error('ships-mv-permits', e)
    return send(500, { ok: false, error: String(e?.message || e).slice(0, 500) })
  } finally {
    if (pool) await pool.end().catch(() => {})
  }
}
