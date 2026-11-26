/**
 * The monthly IMO GISIS scrubber list, uploaded on earthatlas.org/ships/intake (Josh 2026-11-26: no recurring job may
 * depend on a Mac). Replaces the launchd watcher (scripts/ships/gisis/monthly/watch-import.sh), which imported a file
 * dropped into ~/EarthAtlas-inbox.
 *
 * A person still downloads the file (the GISIS sign-in has a CAPTCHA). They choose it on the admin page; the page sends it
 * here, where it is checked and imported with the same code `npm run ships:import-gisis` uses (lib/ships/gisis.js).
 *
 * The file is never stored as a file and never leaves our own server and database: IMO exports are not redistributable
 * (IMO Web Accounts policy §3; docs/IMO_GISIS.md), so it must not go through a public place such as a GitHub issue or
 * the public Blob store. What is kept is what the import always kept: the rows as evidence in the ships database.
 *
 * ~7,400 rows take longer than one request may run, so the import is done in steps. The page sends the same file with
 * each step and the offset the last step returned; a step works until its time budget is spent. Every chunk is its own
 * transaction and idempotent, so a step that is cut off or sent twice does no harm.
 *
 * Checks before anything is written (the watcher's, plus a size gate):
 *   - the name is GISIS's own (IMO-YYYYMMDD-HHMMSSxx.csv) and the header is exactly the Reg. 4.2 export's;
 *   - the same file (sha256) as the last import → nothing to do;
 *   - not newer than the last import (GISIS names sort by time) → refused;
 *   - under 80% of the ships the database holds from the last import → refused: the last step retires claims of ships no longer listed, so a
 *     cut-off download must not get that far.
 *   `force` passes the last two.
 */
import { withTx, withRetry } from './db.js'
import { startRun, finishRun, sha256 } from './store.js'
import { parseGisisCsv, checkColumns, REG42_COLUMNS, groupReg42, importReg42Chunk, finishReg42, ensureGisisSources, SCRUBBERS_SOURCE } from './gisis.js'

export const GISIS_FILE = /^IMO-(\d{8})-(\d{6,10})\.csv$/
const HEADER = REG42_COLUMNS.map((c) => `"${c}"`).join(',')
const VIA = 'upload'

/** Refusals a person can act on (shown on the page as they are). */
export class GisisRefused extends Error { constructor(m) { super(m); this.refused = true } }

/** File name + text → what the import needs. Throws GisisRefused when it is not a genuine Reg. 4.2 export. Pure. */
export function readGisisUpload(name, text) {
  const m = GISIS_FILE.exec(String(name || ''))
  if (!m) throw new GisisRefused('That is not a GISIS file name (expected IMO-YYYYMMDD-HHMMSS….csv, as GISIS names its download).')
  const first = String(text).replace(/^﻿/, '').split('\n', 1)[0].replace(/\r$/, '')
  if (first !== HEADER) throw new GisisRefused('That is not the MARPOL Annex VI Regulation 4.2 "Download all data" file (its first line differs).')
  const rows = parseGisisCsv(text)
  checkColumns(rows, REG42_COLUMNS)
  if (!rows.length) throw new GisisRefused('The file has no rows.')
  const groups = groupReg42(rows)
  return { file: name, size: Buffer.byteLength(text), sha256: sha256(Buffer.from(text)), rows: rows.length, groups,
    version: `${name} (GISIS export ${m[1].slice(0, 4)}-${m[1].slice(4, 6)}-${m[1].slice(6)} UTC)` }
}

const add = (tot, r) => {
  tot.recordsCreated += r.recordsCreated; tot.claimsCreated += r.claimsCreated; tot.superseded += r.superseded
  for (const [k, v] of Object.entries(r.resolved)) tot.resolved[k] = (tot.resolved[k] || 0) + v
}

/**
 * One step of the import. First step: offset 0 and no runId. Later steps: the offset and runId the last step returned.
 * → { already: true, file } | { done: false, runId, next, total } | { done: true, runId, file, rows, previous, stats }
 */
export async function gisisUploadStep(pool, S, { name, text, offset = 0, runId = null, force = false, budgetMs = 60_000, chunk = 100, by = null }) {
  const f = readGisisUpload(name, text)
  const t0 = Date.now()
  let tot = { recordsCreated: 0, claimsCreated: 0, superseded: 0, resolved: {} }
  let previous = null

  if (!runId) {
    if (offset !== 0) throw new Error('a first step starts at offset 0')
    await withTx(pool, (c) => ensureGisisSources(c, S))
    const { rows: [last] } = await pool.query(
      `SELECT params FROM ${S}.import_runs WHERE source_id = $1 AND status = 'succeeded' ORDER BY id DESC LIMIT 1`, [SCRUBBERS_SOURCE.id])
    if (last) {
      previous = { file: last.params.file || null, rows: last.params.rows ?? null }
      if (last.params.sha256 === f.sha256) return { already: true, file: f.file }
      if (!force && previous.file && GISIS_FILE.test(previous.file) && !(f.file > previous.file)) {
        throw new GisisRefused(`${f.file} is not newer than the file already imported (${previous.file}).`)
      }
    }
    // Size gate, against what the database holds (imports made before this page did not record their row count).
    const { rows: [{ n: held }] } = await pool.query(
      `SELECT count(DISTINCT se.id)::int AS n FROM ${S}.source_entities se JOIN ${S}.assertions a ON a.source_entity_id = se.id
        WHERE se.source_id = $1 AND a.status = 'active'`, [SCRUBBERS_SOURCE.id])
    if (!force && held > 0 && f.groups.length < held * 0.8) {
      throw new GisisRefused(`${f.file} lists ${f.groups.length} ships; EarthAtlas holds ${held} from the last import. That looks like a cut-off download, so nothing was changed. Download it again.`)
    }
    // An upload that was abandoned part-way stays 'running' for ever otherwise.
    await pool.query(`UPDATE ${S}.import_runs SET status = 'failed', finished_at = now(), error = 'superseded by a new upload'
                       WHERE source_id = $1 AND status = 'running' AND params->>'via' = $2`, [SCRUBBERS_SOURCE.id, VIA])
    runId = await startRun(pool, S, SCRUBBERS_SOURCE.id, { file: f.file, sha256: f.sha256, size: f.size, rows: f.rows, groups: f.groups.length, via: VIA, by, previous })
  } else {
    const { rows: [run] } = await pool.query(`SELECT status, params, stats FROM ${S}.import_runs WHERE id = $1 AND source_id = $2`, [runId, SCRUBBERS_SOURCE.id])
    if (!run || run.params.via !== VIA) throw new Error('no such upload')
    if (run.params.sha256 !== f.sha256) throw new GisisRefused('This is not the file the import started with. Start again.')
    if (run.status !== 'running') throw new GisisRefused(run.status === 'succeeded' ? 'This import already finished.' : 'This import was stopped. Start again.')
    if (run.stats?.recordsCreated != null) tot = { ...tot, ...run.stats, resolved: { ...(run.stats.resolved || {}) } }
    previous = run.params.previous || null
  }

  try {
    // Always at least one chunk, so a slow start can never make a step that does nothing.
    for (let first = true; offset < f.groups.length && (first || Date.now() - t0 < budgetMs); first = false) {
      const slice = f.groups.slice(offset, offset + chunk)
      add(tot, await withRetry(() => withTx(pool, (c) => importReg42Chunk(c, S, slice, { runId, datasetVersion: f.version, file: f.file }))))
      offset += slice.length
      await pool.query(`UPDATE ${S}.import_runs SET stats = $2 WHERE id = $1`, [runId, { ...tot, groupsDone: offset }])
    }
    if (offset < f.groups.length) return { done: false, runId, next: offset, total: f.groups.length }
    const fin = await withTx(pool, (c) => finishReg42(c, S, f.groups.map((g) => g.key)))
    const stats = { ...tot, groupsDone: f.groups.length, goneFromExport: fin.superseded }
    await finishRun(pool, S, runId, { status: 'succeeded', stats, datasetVersion: f.version })
    return { done: true, runId, file: f.file, rows: f.rows, previous, stats }
  } catch (e) {
    await finishRun(pool, S, runId, { status: 'failed', stats: tot, error: String(e.message || e).slice(0, 500) }).catch(() => {})
    throw e
  }
}

/** The last finished upload or import, for the page: { file, rows, at } or null. */
export async function lastGisisImport(q, S) {
  const [r] = await q(`SELECT params, finished_at FROM ${S}.import_runs WHERE source_id = $1 AND status = 'succeeded' ORDER BY id DESC LIMIT 1`, [SCRUBBERS_SOURCE.id])
  return r ? { file: r.params.file || null, rows: r.params.rows ?? null, at: r.finished_at } : null
}
