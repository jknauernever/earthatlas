/**
 * Metro Vancouver air-permit documents, stored from the weekly check without a Mac (Josh 2026-11-26).
 *
 * The check (.github/workflows/ships-mv-weekly.yml, scripts/ships/mv-weekly.mjs) keeps its cache of the documents our
 * data names as ONE bundle on Blob: { written_at, docs: { url: { url, retrieved_at, bytes, sha256, content_type, text, ocr? } } },
 * gzipped. They are Metro Vancouver's own public documents. When a document changed in place, the check re-reads it
 * (text, or OCR for a scan), writes a new bundle and calls api/cron/ships-mv-permits.js, which stores it with the same
 * code `npm run ships:import-bc-permits` uses (importMvPermits): a changed file becomes a new evidence version, an
 * unchanged one creates nothing. Nothing is ever deleted.
 */
import { gunzipSync, gzipSync } from 'node:zlib'
import { withTx } from './db.js'
import { startRun, finishRun } from './store.js'
import { FACILITIES_LIST_SOURCE } from './facilities.js'
import { importMvPermits } from './metroVancouver.js'

export const MV_BUNDLE = /^ships\/bake-inputs\/mv-docs\/(current|\d{4}-\d{2}-\d{2}-[0-9a-z]{1,20})\.json\.gz$/

/** Every Metro Vancouver document address the facility data names (permit, application, notice, extra documents). */
export function mvNamedUrls(data) {
  const urls = new Set()
  for (const f of (data.facilities || []).filter((x) => x.country === 'CA' && x.bc?.mv?.jurisdiction === 'in')) {
    for (const p of f.bc.mv.permits || []) {
      for (const u of [p.doc_url, p.application_url, p.notice_url, ...(p.extra_docs || []).map((x) => x.url)].filter(Boolean)) urls.add(u)
    }
  }
  return urls
}

export const packMvBundle = (docs) => gzipSync(JSON.stringify({ written_at: new Date().toISOString(), docs: Object.fromEntries(docs) }))

/**
 * Bundle bytes → Map(url → document), keeping only documents our data names. Throws when it is not a bundle, or a
 * document is not Metro Vancouver's or is malformed: nothing from outside our own list can be stored through this.
 */
export function readMvBundle(buf, data) {
  const doc = JSON.parse(gunzipSync(buf).toString('utf8'))
  if (!doc || typeof doc.docs !== 'object' || Array.isArray(doc.docs)) throw new Error('bundle: no docs')
  const named = mvNamedUrls(data)
  const docs = new Map()
  for (const [url, d] of Object.entries(doc.docs)) {
    if (!named.has(url)) continue
    let host = ''
    try { host = new URL(url).hostname } catch { /* checked below */ }
    if (!/(^|\.)metrovancouver\.org$/.test(host)) throw new Error(`bundle: not a Metro Vancouver address: ${url}`)
    if (!d || d.url !== url || typeof d.text !== 'string' || !/^[0-9a-f]{64}$/.test(d.sha256 || '') || !(d.bytes > 0)
      || typeof d.content_type !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(d.retrieved_at || '')) throw new Error(`bundle: malformed document ${url}`)
    docs.set(url, d)
  }
  if (!docs.size) throw new Error('bundle: none of our documents in it')
  return docs
}

/** Store the documents (one import run, one transaction). → importMvPermits' stats + runId. */
export async function applyMvDocs(pool, S, data, docs, { by = 'ships-mv-weekly' } = {}) {
  const runId = await withTx(pool, (c) => startRun(c, S, FACILITIES_LIST_SOURCE.id, { version: data.version, mv_only: true, by, documents: docs.size }))
  try {
    const r = await withTx(pool, (c) => importMvPermits(c, S, data, docs, { runId }))
    await finishRun(pool, S, runId, { status: 'succeeded', stats: { ...r, problems: r.problems.length }, datasetVersion: data.version })
    return { runId, ...r }
  } catch (e) {
    await finishRun(pool, S, runId, { status: 'failed', stats: {}, error: String(e.message || e).slice(0, 500) }).catch(() => {})
    throw e
  }
}
