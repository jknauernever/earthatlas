/**
 * Ships in the water on the DEV database, throwaway schema (ships_t_<random>), dropped afterwards; never "ships", never production.
 * Skipped (NOT RUN) without SHIPS_DATABASE_URL. Pieces are SYNTHETIC (shape of pieceSplitter output).
 */
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { shipsPool, withTx } from '../db.js'
import { migrate } from '../migrate.js'
import { storeWaterPresence, scrubberWaters, WATER_BAKE_VERSION } from '../waterPresence.js'

const url = process.env.SHIPS_DATABASE_URL || ''
const skip = !url ? 'SHIPS_DATABASE_URL not set (NOT RUN)' : process.env.VERCEL_ENV === 'production' ? 'refusing in production' : false
const S = `ships_t_${randomBytes(4).toString('hex')}`
let pool
const q = async (text, params) => (await pool.query(text, params)).rows
const piece = (mmsi, side, a, b, stopped_s = 0) => ({ mmsi, side, day: a.slice(0, 10), t0: Date.parse(a), t1: Date.parse(b), observed_s: (Date.parse(b) - Date.parse(a)) / 1000, stopped_s, n: 10, name: 'TEST SHIP', imo: 'IMO9999993', type: 70, length: 200 })
const bake = (m, complete = true) => ({ rule: {}, input: {}, days: [], months: [{ month: m, complete }], runs: 1 })

before(async () => { if (skip) return; pool = shipsPool(); await migrate(pool, S) })
after(async () => { if (skip) return; await pool.query(`DROP SCHEMA ${S} CASCADE`); await pool.end() })

test('storeWaterPresence: a month in two parts counts only after the last; re-import replaces; bad rows refused', { skip }, async () => {
  const a = piece('366000001', 'US', '2026-06-15T01:00:00Z', '2026-06-15T03:00:00Z', 600), b = piece('366000001', 'CA', '2026-06-15T03:01:00Z', '2026-06-15T05:00:00Z')
  let r = await withTx(pool, (c) => storeWaterPresence(c, S, { pieces: [a], bake: bake('2026-06'), months: ['2026-06'], part: 0, parts: 2 }))
  assert.deepEqual(r.complete, [])
  let [bk] = await q(`SELECT months FROM ${S}.water_presence_bakes WHERE bake_version = $1`, [WATER_BAKE_VERSION])
  assert.deepEqual(bk.months, [], 'not counted until the last part')
  assert.equal((await scrubberWaters(q, S, { from: '2026-06', to: '2026-06' })).loaded, false)
  r = await withTx(pool, (c) => storeWaterPresence(c, S, { pieces: [b], bake: bake('2026-06'), months: ['2026-06'], part: 1, parts: 2 }))
  assert.deepEqual(r.complete, ['2026-06'])
  assert.equal((await q(`SELECT count(*)::int AS n FROM ${S}.water_presence`))[0].n, 2)
  const [row] = await q(`SELECT side, day::text, observed_s, stopped_s, evidence_class, ais_imo FROM ${S}.water_presence ORDER BY t0 LIMIT 1`)
  assert.deepEqual(row, { side: 'US', day: '2026-06-15', observed_s: 7200, stopped_s: 600, evidence_class: 'inferred', ais_imo: 'IMO9999993' })
  // another month is added; re-importing June replaces only June
  await withTx(pool, (c) => storeWaterPresence(c, S, { pieces: [piece('366000002', 'US', '2026-05-02T01:00:00Z', '2026-05-02T02:00:00Z')], bake: bake('2026-05'), months: ['2026-05'] }))
  await withTx(pool, (c) => storeWaterPresence(c, S, { pieces: [a], bake: bake('2026-06'), months: ['2026-06'] }))
  ;[bk] = await q(`SELECT months FROM ${S}.water_presence_bakes WHERE bake_version = $1`, [WATER_BAKE_VERSION])
  assert.deepEqual(bk.months, ['2026-05', '2026-06'])
  assert.equal((await q(`SELECT count(*)::int AS n FROM ${S}.water_presence`))[0].n, 2)
  // an incomplete month's rows are stored but the month is not counted
  await withTx(pool, (c) => storeWaterPresence(c, S, { pieces: [a], bake: bake('2026-06', false), months: ['2026-06'] }))
  ;[bk] = await q(`SELECT months FROM ${S}.water_presence_bakes WHERE bake_version = $1`, [WATER_BAKE_VERSION])
  assert.deepEqual(bk.months, ['2026-05'])
  await assert.rejects(() => withTx(pool, (c) => storeWaterPresence(c, S, { pieces: [a], bake: bake('2026-07'), months: ['2026-07'] })), /fall outside/)
  await assert.rejects(() => withTx(pool, (c) => storeWaterPresence(c, S, { pieces: [{ ...a, side: 'XX' }], bake: bake('2026-06'), months: ['2026-06'] })), /bad piece/)
  // the report read runs against the real tables (no scrubber ships in this empty schema)
  const w = await scrubberWaters(q, S, { from: '2026-05', to: '2026-06' })
  assert.equal(w.loaded, true); assert.deepEqual(w.coverage.months, ['2026-05']); assert.deepEqual(w.coverage.missing, ['2026-06']); assert.deepEqual(w.ships, [])
})
