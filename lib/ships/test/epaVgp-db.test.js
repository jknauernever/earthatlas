/**
 * EPA Vessel General Permit filings, database tests (migration 046, resolver v1.11). DEV database, throwaway schema dropped
 * afterwards. EPA and GISIS rows are REAL (fixtures/epa-vgp-live-2026-12-23.json; EIN values replaced). The three vessels are
 * SYNTHETIC: the real GFW EURODAM entry with its ids and IMO swapped, because we hold no recorded GFW entry for the YM ships.
 */
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { shipsPool, withTx } from '../db.js'
import { migrate } from '../migrate.js'
import { upsertAssertions } from '../store.js'
import { ensureGfwSource, ingestGfwEntry } from '../ingestGfw.js'
import { getVessel } from '../queries.js'
import { parseGisisCsv, groupReg42, importReg42Chunk, ensureGisisSources, SCRUBBERS_SOURCE } from '../gisis.js'
import { parseEpaVgp, groupPermits, importPermits, ensureEpaVgpSource, EPA_VGP_SOURCE } from '../epaVgp.js'
import { scrubberMmsis } from '../scrubberFilter.js'
import { scrubberVesselIds } from '../scrubberPorts.js'
import { imoAgrees } from '../scrubberReport.js'
import { fixture } from './scenarios.js'

const skip = !process.env.SHIPS_DATABASE_URL ? 'SHIPS_DATABASE_URL not set (NOT RUN)' : process.env.VERCEL_ENV === 'production' ? 'refusing in production' : false
const S = `ships_t_${randomBytes(4).toString('hex')}`
let pool
const q = async (t, p) => (await pool.query(t, p)).rows
const fx = fixture('epa-vgp-live-2026-12-23.json')
const groups = groupPermits(parseEpaVgp(Buffer.from(fx.csv)))
// SYNTHETIC: YM TRANQUILITY's permit given a termination date, so its scrubber claim must not count
for (const g of groups) for (const r of g.rows) if (r['Vessel IMO Number'] === '9792682') r['NOT Termination Date'] = '01-JAN-26'
const eurodam = readFileSync(new URL('./fixtures/gfw-live-eurodam-2026-09-25.json', import.meta.url), 'utf8')
const vessel = {}

before(async () => {
  if (skip) return
  pool = shipsPool()
  await migrate(pool, S)
  await ensureGfwSource(pool, S)
  await withTx(pool, (c) => ensureGisisSources(c, S))
  await ensureEpaVgpSource(pool, S)
  for (const [i, imo] of ['9792709', '9792694', '9792682'].entries()) {
    // SYNTHETIC: new record ids and MMSIs too, so the three are separate ships
    const txt = eurodam.replaceAll('9378448', imo).replace(/[0-9a-f]{8,}-[0-9a-f-]{20,}|[0-9a-f]{32}/g, (m) => m.slice(0, -1) + i)
      .replace(/"(ssvid)":\s*"(\d{8})\d"/g, `"$1": "$2${i}"`).replace(/"callsign":\s*"([^"]*)"/g, `"callsign": "$1${i}"`)
    await ingestGfwEntry(pool, S, JSON.parse(txt))
    const v = await q(`SELECT DISTINCT vessel_id FROM ${S}.vessel_assertions WHERE attribute = 'imo' AND value_norm = $1`, [imo])
    assert.equal(v.length, 1)
    vessel[imo] = v[0].vessel_id
  }
  // SYNTHETIC ship known only from AIS: Stena Concert's IMO and name as broadcast
  vessel.ais = (await q(`INSERT INTO ${S}.vessels DEFAULT VALUES RETURNING id`))[0].id
  const [e] = await q(`INSERT INTO ${S}.source_entities (source_id, entity_kind, entity_key) VALUES ('gfw-vessel-identity', 'gfw_vessel_entry', 'synthetic-ais') RETURNING id`)
  const [rec] = await q(`INSERT INTO ${S}.source_records (source_id, source_entity_id, payload, payload_sha256) VALUES ('gfw-vessel-identity', $1, '{}', 'synthetic') RETURNING id`, [e.id])
  await withTx(pool, (c) => upsertAssertions(c, S, { entityId: e.id, recordId: rec.id, assertions: [['imo', '9258595', { checksum_ok: true }], ['name', 'STENACONCERT', {}]]
    .map(([attribute, v, detail]) => ({ attribute, value_raw: v, value_norm: v, period_kind: 'unknown', evidence_class: 'ais_self_reported', detail })) }))
  await q(`INSERT INTO ${S}.entity_links (source_entity_id, vessel_id, status, method, evidence, decided_by) VALUES ($1, $2, 'accepted', 'NEW_FROM_SOURCE_ENTITY', '{}', 'test')`, [e.id, vessel.ais])
  await withTx(pool, (c) => importReg42Chunk(c, S, groupReg42(parseGisisCsv(fx.gisis))))
})
after(async () => {
  if (skip) return
  await pool.query(`DROP SCHEMA IF EXISTS ${S} CASCADE`)
  await pool.end()
})

test('permits attach by registry IMO, create no vessel, keep existing claims, leave the published count alone; idempotent', { skip }, async () => {
  assert.equal(new Set(Object.values(vessel)).size, 4)
  const vessels = Number((await q(`SELECT count(*) FROM ${S}.vessels`))[0].count)
  assert.deepEqual((await scrubberMmsis(q, S)).by, { gisis: 2, mep: 0, epa: 0, epa_only: 0, both: 0, mep_inferred: 0 })
  const r1 = await withTx(pool, (c) => importPermits(c, S, groups))
  assert.equal(r1.recordsCreated, groups.length)
  assert.equal(r1.resolved.accept, 4)
  assert.equal(r1.resolved['unresolved:no_imo_in_row'], 1)
  assert.equal(r1.resolved['unresolved:imo_checksum_invalid'], 1)
  assert.equal(Number((await q(`SELECT count(*) FROM ${S}.vessels`))[0].count), vessels)
  const scrub = async (imo) => (await getVessel(q, S, vessel[imo])).assertions.filter((a) => a.attribute === 'scrubber').map((a) => a.source_id).sort()
  assert.deepEqual(await scrub('9792709'), [EPA_VGP_SOURCE.id])
  assert.deepEqual(await scrub('9792694'), [EPA_VGP_SOURCE.id, SCRUBBERS_SOURCE.id])
  assert.deepEqual(await scrub('9792682'), [EPA_VGP_SOURCE.id, SCRUBBERS_SOURCE.id])
  const m = async (id) => (await q(`SELECT l.method FROM ${S}.entity_links l JOIN ${S}.source_entities e ON e.id = l.source_entity_id WHERE l.vessel_id = $1 AND e.source_id = $2`, [id, EPA_VGP_SOURCE.id])).map((r) => r.method)
  assert.deepEqual(await m(vessel['9792709']), ['IMO_EXACT'])
  assert.deepEqual(await m(vessel.ais), ['IMO_AIS_NAME'])
  const f = await scrubberMmsis(q, S)   // YM TRILLION joins the count; YM THRONE is in both; the terminated permit does not count
  assert.deepEqual([f.vessels, f.by.gisis, f.by.epa, f.by.epa_only], [3, 2, 2, 1])
  assert.deepEqual((await scrubberVesselIds(q, S)).length, 3)
  const guard = async (sent, held) => (await q(`SELECT ${imoAgrees('x.a', 'x.i')} AS ok FROM (SELECT $1::text AS a, $2::text[] AS i) x`, [sent, held]))[0].ok
  assert.deepEqual(await Promise.all([guard('IMO9792709', ['9792709']), guard('9792709', ['9792709']), guard('IMO9792694', ['9792709']), guard('9792694', ['9792709']),
    guard('IMO0000000', ['9792709']), guard(null, ['9792709']), guard('IMO9792694', null)]), [true, true, false, false, true, true, true])
  const r2 = await withTx(pool, (c) => importPermits(c, S, groups))
  assert.deepEqual([r2.recordsCreated, r2.claimsCreated, r2.superseded], [0, 0, 0])
})

test('the EIN is in the stored record only: no claim and no ship card carries it', { skip }, async () => {
  const [raw] = await q(`SELECT count(*)::int n FROM ${S}.source_records WHERE source_id = $1 AND payload::text LIKE '%000000000%'`, [EPA_VGP_SOURCE.id])
  assert.ok(raw.n > 0)
  const [cl] = await q(`SELECT count(*)::int n FROM ${S}.assertions a JOIN ${S}.source_entities e ON e.id = a.source_entity_id
    WHERE e.source_id = $1 AND (a.value_raw || a.detail::text) ~ '000000000|EIN'`, [EPA_VGP_SOURCE.id])
  assert.equal(cl.n, 0)
})
