/**
 * Make an uploaded /spills bake live (.github/workflows/spills-weekly.yml; Josh 2026-11-26). The bake's files were
 * uploaded with one-file tokens (api/cron/spills-upload-token.js); this checks they are all there, checks the bake did
 * not lose data, repoints spills/manifest.json (production reads it first: src/spills/spillsShared.js, so no deploy),
 * and deletes all but the four newest bakes. The same steps scripts/bake-spills/upload.mjs takes on a machine that holds
 * the Blob write token; the shared rules are lib/spills/publish.js.
 *
 *   POST { stamp, summary, pipe?: bool, gas?: bool }            → { ok, manifest, files, deleted: [stamps] }
 *   POST { …, dry: true }  checks everything, writes and deletes nothing
 *   409 { ok: false, gate: true, error } when a count fell by more than 5% against the live bake (nothing changed)
 */
import { put, list, del } from '@vercel/blob'
import { STAMP, mainNames, detailDirNames, DETAIL_FILE, lostData, buildManifest, stampsToPrune, SPILLS_BASE } from '../../lib/spills/publish.js'

export const maxDuration = 300

async function listAll(prefix) {
  const out = []
  let cursor
  do {
    const page = await list({ prefix, cursor, limit: 1000 })
    out.push(...page.blobs)
    cursor = page.cursor
  } while (cursor)
  return out
}

export default async function handler(req, res) {
  const secret = process.env.CRON_SECRET
  const auth = req.headers['authorization'] || req.headers['Authorization']
  if (!secret || auth !== `Bearer ${secret}`) { res.statusCode = 401; return res.end('Unauthorized') }
  if (req.method !== 'POST') { res.statusCode = 405; return res.end('POST only') }
  const send = (code, body) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)) }
  try {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const { stamp, summary, pipe = false, gas = false, dry = false } = JSON.parse(Buffer.concat(chunks).toString() || '{}')
    if (!STAMP.test(stamp || '')) return send(400, { ok: false, error: `bad stamp: ${stamp}` })
    if (!summary || !(Number(summary.incidents) > 0) || !(Number(summary.usIncidents) > 0)) return send(400, { ok: false, error: 'summary missing its counts' })

    // Everything the bake should have uploaded is on Blob.
    const have = new Set((await listAll(`spills/${stamp}/`)).map((b) => b.pathname.slice(`spills/${stamp}/`.length)))
    const names = mainNames(stamp)
    const main = { lm: names.lm, esi: names.esi, protected: names.protected, regions: names.regions, ...(pipe ? { pipe: names.pipe } : {}), ...(gas ? { gas: names.gas } : {}) }
    const missing = Object.values(main).filter((f) => !have.has(f))
    const dirs = detailDirNames(stamp)
    const needDirs = [dirs[2], dirs[3], ...(pipe ? [dirs[0]] : []), ...(gas ? [dirs[1]] : [])]
    for (const d of needDirs) if (![...have].some((f) => f.startsWith(`${d}/`) && DETAIL_FILE.test(f.slice(d.length + 1)))) missing.push(`${d}/`)
    if (missing.length) return send(400, { ok: false, error: `not uploaded: ${missing.join(', ')}` })

    const prev = await fetch(`${SPILLS_BASE}/spills/manifest.json?v=${Date.now()}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
    if (prev?.stamp && STAMP.test(prev.stamp) && !(stamp > prev.stamp)) return send(400, { ok: false, error: `${stamp} is not newer than the live bake ${prev.stamp}` })
    const lost = lostData(prev?.summary, summary)
    if (lost) return send(409, { ok: false, gate: true, error: lost })

    const manifest = buildManifest({ stamp, summary, main })
    if (dry) return send(200, { ok: true, dry: true, manifest, files: have.size })
    await put('spills/manifest.json', JSON.stringify(manifest), { access: 'public', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json', cacheControlMaxAge: 60 })

    // Keep the four newest bakes (a browser that loaded an older manifest can still finish). Only dated bake folders are
    // ever deleted: spills/manifest.json and spills/bake-inputs/ are not bakes.
    const all = await listAll('spills/')
    const byStamp = new Map()
    for (const b of all) { const s = b.pathname.split('/')[1]; if (STAMP.test(s) && b.pathname.split('/').length > 2) (byStamp.get(s) || byStamp.set(s, []).get(s)).push(b.url) }
    const old = stampsToPrune([...byStamp.keys()], 4).filter((s) => s !== stamp)
    for (const s of old) await del(byStamp.get(s))
    return send(200, { ok: true, manifest, files: have.size, deleted: old })
  } catch (e) {
    console.error('spills-publish', e)
    return send(500, { ok: false, error: String(e?.message || e).slice(0, 500) })
  }
}
