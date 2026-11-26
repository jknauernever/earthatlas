/**
 * The monthly IMO scrubber list upload (lib/ships/gisisUpload.js), database tests. DEV database in SHIPS_DATABASE_URL,
 * throwaway schema (ships_t_<random>) dropped afterwards; never "ships", never production. Skipped (NOT RUN) without the URL.
 * No network. GISIS rows: REAL, copied verbatim from the export downloaded 2026-09-28 UTC (fixtures/gisis-reg42-live-2026-09-28.json).
 * The "next month" and "cut-off" files are SYNTHETIC: the same real rows under a later file name, with rows removed.
 */
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { shipsPool } from '../db.js'
import { migrate } from '../migrate.js'
import { gisisUploadStep, readGisisUpload, lastGisisImport, GisisRefused } from '../gisisUpload.js'
import { SCRUBBERS_SOURCE } from '../gisis.js'
import { fixture } from './scenarios.js'

const url = process.env.SHIPS_DATABASE_URL || ''
const skip = !url ? 'SHIPS_DATABASE_URL not set (NOT RUN)' : process.env.VERCEL_ENV === 'production' ? 'refusing in production' : false
const S = `ships_t_${randomBytes(4).toString('hex')}`
let pool
const q = async (text, params) => (await pool.query(text, params)).rows
const fx = fixture('gisis-reg42-live-2026-09-28.json')
const NAME = 'IMO-20260928-05101938.csv', LATER = 'IMO-20261028-05101938.csv'
const lines = fx.csv.trimEnd().split('\n')

before(async () => { if (skip) return; pool = shipsPool(); await migrate(pool, S) })
after(async () => { if (skip) return; await pool.query(`DROP SCHEMA IF EXISTS ${S} CASCADE`); await pool.end() })

test('a file that is not the Reg. 4.2 export is refused before the database is touched (pure)', () => {
  assert.throws(() => readGisisUpload('scrubbers.csv', fx.csv), GisisRefused)
  assert.throws(() => readGisisUpload(NAME, `"Country Code","Port Name"\n"CAN","Vancouver"\n`), GisisRefused)
  assert.equal(readGisisUpload(NAME, `﻿${fx.csv}`).rows, readGisisUpload(NAME, fx.csv).rows, 'a UTF-8 BOM is allowed')
})

test('import in steps (REAL rows): each step resumes where the last stopped; the run records the file; the same file again does nothing', { skip }, async () => {
  const f = readGisisUpload(NAME, fx.csv)
  assert.ok(f.groups.length >= 3, 'the fixture has enough ships to need several steps')
  // budgetMs 0 after the first chunk: one chunk of 2 ships per step.
  let r = await gisisUploadStep(pool, S, { name: NAME, text: fx.csv, chunk: 2, budgetMs: 1 })
  assert.equal(r.done, false); assert.equal(r.next, 2); assert.equal(r.total, f.groups.length)
  let steps = 1
  while (r.done === false) { r = await gisisUploadStep(pool, S, { name: NAME, text: fx.csv, offset: r.next, runId: r.runId, chunk: 2, budgetMs: 1 }); steps++ }
  assert.equal(steps, Math.ceil(f.groups.length / 2))
  assert.equal(r.done, true); assert.equal(r.rows, f.rows); assert.ok(r.stats.claimsCreated > 0)
  const [run] = await q(`SELECT status, params, stats FROM ${S}.import_runs WHERE id = $1`, [r.runId])
  assert.equal(run.status, 'succeeded'); assert.equal(run.params.sha256, f.sha256); assert.equal(run.params.via, 'upload')
  assert.equal(run.stats.groupsDone, f.groups.length)
  const [{ n }] = await q(`SELECT count(*)::int n FROM ${S}.source_entities WHERE source_id = $1`, [SCRUBBERS_SOURCE.id])
  assert.equal(n, f.groups.length, 'one evidence entity per ship / row group')
  assert.deepEqual(await gisisUploadStep(pool, S, { name: NAME, text: fx.csv }), { already: true, file: NAME })
  assert.equal((await lastGisisImport(q, S)).file, NAME)
})

test('refused, nothing changed: an older file name, and a later file with under 80% of the rows (SYNTHETIC cut-off download); force passes', { skip }, async () => {
  const claims = async () => (await q(`SELECT count(*) FILTER (WHERE a.status = 'active')::int active, count(*)::int total FROM ${S}.assertions a
    JOIN ${S}.source_entities se ON se.id = a.source_entity_id WHERE se.source_id = $1`, [SCRUBBERS_SOURCE.id]))[0]
  const before = await claims()
  const changed = `${lines.slice(0, -2).join('\n')}\n`   // a different file (other sha256) under an OLDER name
  await assert.rejects(gisisUploadStep(pool, S, { name: 'IMO-20260828-05101938.csv', text: changed }), (e) => e.refused && /not newer/.test(e.message))
  const cut = `${lines.slice(0, Math.floor(lines.length / 2)).join('\n')}\n`
  await assert.rejects(gisisUploadStep(pool, S, { name: LATER, text: cut }), (e) => e.refused && /cut-off/.test(e.message))
  assert.deepEqual(await claims(), before)
  assert.equal((await q(`SELECT count(*)::int n FROM ${S}.import_runs WHERE status = 'running'`))[0].n, 0, 'a refusal starts no run')
  // Forced: the ships missing from the shorter file have their claims superseded (kept, never deleted).
  const r = await gisisUploadStep(pool, S, { name: LATER, text: cut, force: true })
  assert.equal(r.done, true); assert.ok(r.stats.goneFromExport > 0)
  const after = await claims()
  assert.ok(after.active < before.active); assert.ok(after.total >= before.total, 'nothing deleted')
})

test('a later step with a different file than the run started with is refused', { skip }, async () => {
  const next = 'IMO-20261128-05101938.csv'
  const r = await gisisUploadStep(pool, S, { name: next, text: fx.csv, chunk: 2, budgetMs: 1 })
  assert.equal(r.done, false)
  await assert.rejects(gisisUploadStep(pool, S, { name: next, text: `${lines.slice(0, -1).join('\n')}\n`, offset: r.next, runId: r.runId }), (e) => e.refused && /not the file/.test(e.message))
  // A fresh upload marks the abandoned one failed, then runs to the end.
  const again = await gisisUploadStep(pool, S, { name: next, text: fx.csv })
  assert.equal(again.done, true)
  assert.equal((await q(`SELECT count(*)::int n FROM ${S}.import_runs WHERE status = 'running'`))[0].n, 0)
})
