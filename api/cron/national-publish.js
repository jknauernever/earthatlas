/**
 * Make an uploaded national dataset version live (.github/workflows/phmsa-update.yml). The files were uploaded with
 * one-file tokens (api/cron/spills-upload-token.js); this checks they are all there, refuses a version that lost data,
 * writes the version's entry, rebuilds national/catalog.json (production reads it first, so no deploy) and deletes all but
 * the three newest versions. The same steps scripts/national/publish.mjs takes with the Blob write token; the shared
 * rules are lib/national/publish.js.
 *
 *   POST { dataset, version, meta }          → { ok, files, deleted: [versions] }     (meta = the build's dataset.json)
 *   POST { …, dry: true }                      checks everything, writes and deletes nothing
 *   409 { ok: false, error }                   refused; nothing changed
 */
import { put, list, del } from '@vercel/blob'
import { NATIONAL_BASE, CI_DATASETS, VERSION, refusal, buildCatalog, versionsToPrune } from '../../lib/national/publish.js'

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
    const { dataset, version, meta, dry = false } = JSON.parse(Buffer.concat(chunks).toString() || '{}')
    if (!Object.hasOwn(CI_DATASETS, dataset || '') || !VERSION.test(version || '')) return send(400, { ok: false, error: `bad dataset or version: ${dataset} ${version}` })

    const all = await listAll('national/')
    const prefix = `national/${dataset}/${version}/`
    const mine = all.filter((b) => b.pathname.startsWith(prefix) && CI_DATASETS[dataset].file.test(b.pathname.slice(prefix.length)))
    // Every version's own entry, read from the listing. The catalog itself is not read back: Blob's edge can serve an
    // overwritten file's old copy for a minute. All must be readable, or a dataset would drop out of the catalog.
    const entries = await Promise.all(all.filter((b) => b.pathname.endsWith('/_entry.json') && b.pathname !== `${prefix}_entry.json`).map(async (b) => {
      const r = await fetch(b.url)
      if (!r.ok) throw new Error(`${b.pathname}: HTTP ${r.status}`)
      return r.json()
    }))
    const live = entries.filter((e) => e.id === dataset).sort((a, b) => (a.version < b.version ? 1 : -1))[0] || null
    const why = refusal({ dataset, version, meta, files: mine.map((b) => b.pathname.slice(prefix.length)), live })
    if (why) return send(409, { ok: false, error: why })
    if (dry) return send(200, { ok: true, dry: true, files: mine.length, live: live?.version || null })

    const entry = { ...meta, id: dataset, version, published: new Date().toISOString(), base: `${NATIONAL_BASE}/${prefix}`,
      files: Object.fromEntries(mine.map((b) => [b.pathname.slice(prefix.length), b.url])) }
    await put(`${prefix}_entry.json`, JSON.stringify(entry), { access: 'public', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json', cacheControlMaxAge: 31536000 })
    await put('national/catalog.json', JSON.stringify(buildCatalog([...entries, entry]), null, 1), { access: 'public', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json', cacheControlMaxAge: 60 })

    // Only this dataset's own old versions are ever deleted.
    const own = all.filter((b) => b.pathname.startsWith(`national/${dataset}/`) && b.pathname.split('/').length > 3)
    const old = versionsToPrune([...own.map((b) => b.pathname.split('/')[2]), version])
    for (const v of old) await del(own.filter((b) => b.pathname.split('/')[2] === v).map((b) => b.url))
    return send(200, { ok: true, files: mine.length, deleted: old })
  } catch (e) {
    console.error('national-publish', e)
    return send(500, { ok: false, error: String(e?.message || e).slice(0, 500) })
  }
}
