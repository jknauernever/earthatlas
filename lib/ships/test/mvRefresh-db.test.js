/**
 * Metro Vancouver documents stored from the weekly check (lib/ships/mvRefresh.js), database tests. DEV database in
 * SHIPS_DATABASE_URL, throwaway schema (ships_t_<random>) dropped afterwards; never "ships", never production. Skipped (NOT RUN)
 * without the URL. No network.
 * REAL: the Neptune and Richardson entries of lib/ships/data/salish-facilities.json and the recorded documents in
 * fixtures/mv-permits-live-2026-10-07.json (as metroVancouver-db.test.js). SYNTHETIC: the "changed in place" Neptune permit is
 * the real document with one line added and a made-up sha256.
 */
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { shipsPool, withTx } from '../db.js'
import { migrate } from '../migrate.js'
import { loadFacilityData, ensureFacilitySources } from '../facilities.js'
import { ensureBcSources, importBcFacilities } from '../bcPermits.js'
import { MV_SOURCE } from '../metroVancouver.js'
import { readMvBundle, packMvBundle, applyMvDocs, mvNamedUrls, MV_BUNDLE } from '../mvRefresh.js'
import { fixture } from './scenarios.js'

const url = process.env.SHIPS_DATABASE_URL || ''
const skip = !url ? 'SHIPS_DATABASE_URL not set (NOT RUN)' : process.env.VERCEL_ENV === 'production' ? 'refusing in production' : false
const S = `ships_t_${randomBytes(4).toString('hex')}`
let pool
const q = async (text, params) => (await pool.query(text, params)).rows

const fx = fixture('mv-permits-live-2026-10-07.json')
const fdata = await loadFacilityData()
const data = { ...fdata, facilities: fdata.facilities.filter((f) => ['bc-neptune-site', 'bc-richardson-site'].includes(f.id))
  .map((f) => (f.id === 'bc-richardson-site' ? { ...f, bc: { ...f.bc, mv: { ...f.bc.mv, permits: f.bc.mv.permits.filter((p) => p.gva === 'GVA0617') } } } : f)) }
const real = () => new Map([fx.neptune, fx.richardsonApp, fx.richardsonNotice].map((d) => [d.url, d]))
const records = async () => Number((await q(`SELECT count(*) FROM ${S}.source_records WHERE source_id = $1`, [MV_SOURCE.id]))[0].count)

before(async () => {
  if (skip) return
  pool = shipsPool()
  await migrate(pool, S)
  await withTx(pool, (c) => ensureFacilitySources(c, S))
  await withTx(pool, (c) => ensureBcSources(c, S))
  await withTx(pool, (c) => importBcFacilities(c, S, data, { ema: { url: 'x', rows: new Map() }, nrced: new Map(), eao: new Map() }, { partial: true }))
})
after(async () => { if (skip) return; await pool.query(`DROP SCHEMA IF EXISTS ${S} CASCADE`); await pool.end() })

test('a bundle reads back; documents our data does not name are dropped; anything malformed or not Metro Vancouver\'s is refused (pure)', () => {
  const docs = real()
  assert.deepEqual([...readMvBundle(packMvBundle(docs), data).keys()].sort(), [...docs.keys()].sort())
  assert.ok([...docs.keys()].every((u) => mvNamedUrls(data).has(u)))
  const extra = new Map([...docs, ['https://metrovancouver.org/not-ours.pdf', { ...fx.neptune, url: 'https://metrovancouver.org/not-ours.pdf' }]])
  assert.equal(readMvBundle(packMvBundle(extra), data).size, docs.size, 'a document we do not name is ignored')
  const bad = (m) => gzipSync(JSON.stringify({ docs: Object.fromEntries(m) }))
  assert.throws(() => readMvBundle(bad(new Map([[fx.neptune.url, { ...fx.neptune, sha256: 'nope' }]])), data), /malformed/)
  assert.throws(() => readMvBundle(bad(new Map([[fx.neptune.url, { ...fx.neptune, url: 'https://example.org/x.pdf' }]])), data), /malformed/)
  assert.throws(() => readMvBundle(bad(new Map()), data), /none of our documents/)
  // A named address on another host can only come from an edited data file; it is still refused.
  const elsewhere = { ...data, facilities: data.facilities.map((f) => (f.id !== 'bc-neptune-site' ? f : { ...f, bc: { ...f.bc, mv: { ...f.bc.mv, permits: f.bc.mv.permits.map((p) => ({ ...p, doc_url: 'https://example.org/x.pdf' })) } } })) }
  assert.throws(() => readMvBundle(bad(new Map([['https://example.org/x.pdf', { ...fx.neptune, url: 'https://example.org/x.pdf' }]])), elsewhere), /not a Metro Vancouver address/)
  assert.ok(MV_BUNDLE.test('ships/bake-inputs/mv-docs/2026-11-27-123a1.json.gz') && MV_BUNDLE.test('ships/bake-inputs/mv-docs/current.json.gz'))
  assert.ok(!MV_BUNDLE.test('ships/bake-inputs/mv-docs/../x.json.gz') && !MV_BUNDLE.test('ships/tracks/x.json.gz'))
})

test('store (REAL documents): the permits appear; the same bundle again stores nothing; one run is recorded each time', { skip }, async () => {
  const r1 = await applyMvDocs(pool, S, data, readMvBundle(packMvBundle(real()), data))
  assert.equal(r1.permits, 2); assert.equal(r1.recordsCreated, 3)
  assert.deepEqual((await q(`SELECT permit_key FROM ${S}.permits WHERE epa_system = 'MV-AQ' ORDER BY 1`)).map((x) => x.permit_key), ['GVA0081', 'GVA0617'])
  const [run] = await q(`SELECT status, params FROM ${S}.import_runs WHERE id = $1`, [r1.runId])
  assert.equal(run.status, 'succeeded'); assert.equal(run.params.mv_only, true)
  const n = await records()
  const r2 = await applyMvDocs(pool, S, data, real())
  assert.equal(r2.recordsCreated, 0); assert.equal(await records(), n)
})

test('a document changed in place (SYNTHETIC) becomes one new evidence version; the old one is kept', { skip }, async () => {
  const n = await records()
  const docs = real()
  docs.set(fx.neptune.url, { ...fx.neptune, text: `${fx.neptune.text}\nAmended (test line)`, sha256: 'f'.repeat(64), retrieved_at: '2026-11-27T00:00:00.000Z' })
  const r = await applyMvDocs(pool, S, data, readMvBundle(packMvBundle(docs), data))
  assert.equal(r.recordsCreated, 1); assert.equal(await records(), n + 1)
  assert.equal((await q(`SELECT count(*)::int n FROM ${S}.permits WHERE epa_system = 'MV-AQ'`))[0].n, 2, 'still two permits')
})
