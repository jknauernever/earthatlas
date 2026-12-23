/**
 * EPA Vessel General Permit filings (lib/ships/epaVgp.js, resolver v1.11 decideEpaVgpImo), pure logic, offline. Rows are REAL
 * (fixtures/epa-vgp-live-2026-12-23.json) except the EIN values, replaced by 000000000. Built cases are marked SYNTHETIC.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseEpaVgp, groupPermits, permitAssertions, epaDate, ballastM3, listsScrubber, isActive, EPA_VGP_SOURCE } from '../epaVgp.js'
import { decideEpaVgpImo } from '../resolve.js'
import { SCRUBBER_SOURCES, EPA_SCRUBBER } from '../scrubberFilter.js'
import { imoAgrees } from '../scrubberReport.js'
import { scrubberOf, scrubberSrcKey, scrubberSrcList } from '../oilTransfers.js'
import { fixture } from './scenarios.js'

const csv = fixture('epa-vgp-live-2026-12-23.json').csv
const rows = parseEpaVgp(Buffer.from(csv))
const groups = groupPermits(rows)
const permit = (k) => groups.find((g) => g.key === k)

test('the REAL export parses; a renamed, missing or added column is refused (SYNTHETIC headers); Windows-1252 is read', () => {
  assert.equal(rows.length, 10)
  assert.throws(() => parseEpaVgp(Buffer.from(csv.replace('Vessel IMO Number', 'IMO'))), /columns changed: missing \[Vessel IMO Number\], new \[IMO\]/)
  assert.throws(() => parseEpaVgp(Buffer.from(csv.replace('2013 VGP Tracking Number,', '2013 VGP Tracking Number,Contact,'))), /new \[Contact\]/)
  assert.equal(parseEpaVgp(Buffer.from(csv.replace('YM TRILLION', 'CAF\u00c9'), 'latin1')).filter((r) => r['Vessel Name'] === 'CAFÉ').length, 1)
})

test('dates and ballast units', () => {
  assert.equal(epaDate('27-SEP-22'), '2022-09-27')
  assert.equal(epaDate(''), null)
  assert.equal(epaDate('27-XXX-22'), null)
  assert.equal(ballastM3('34305', 'cubic meters'), 34305)
  assert.equal(ballastM3('1000', 'gallons'), 3.8)
  assert.equal(ballastM3('0', 'gallons'), 0)
  assert.equal(ballastM3('5', 'tons'), null)
})

test('YM TRILLION: every claim is self_declared; the scrubber claim comes from the treated list', () => {
  const as = permitAssertions(permit('VPBF6005N'))
  assert.ok(as.every((a) => a.evidence_class === 'self_declared' && a.period_kind === 'unknown' && a.detail.filed === '2022-09-27'))
  assert.equal(as.filter((a) => a.attribute === 'scrubber').length, 1)
  assert.equal(as.find((a) => a.attribute === 'ballast_capacity_m3').value_norm, '34305')
})

test('scrubber discharge without scrubber treatment is not a scrubber claim (REAL rows)', () => {
  const only = rows.filter((r) => /Exhaust Gas Scrubber/.test(r['Applicable discharges']) && !listsScrubber(r))
  assert.ok(only.length)
  for (const r of only) assert.equal(permitAssertions(groupPermits([r])[0]).some((a) => a.attribute === 'scrubber'), false)
})

test('a reused tracking number keeps both filings; a filing stating another IMO makes no claim (REAL)', () => {
  const stena = permit('VPAAU861G')
  assert.equal(stena.rows.length, 2)
  assert.equal(new Set(permitAssertions(stena).map((a) => a.sub_record_ref)).size, 2)
  const cosco = permit('VPABW114O')   // 1988491 (fails the check digit) and 9246396
  assert.deepEqual([cosco.rows.length, cosco.imo.value, cosco.imo_conflict], [2, '9246396', false])
  assert.deepEqual([...new Set(permitAssertions(cosco).map((a) => a.detail.filed))], ['2017-01-18'])
  assert.equal(cosco.rows.filter(isActive).length, 1)
})

test('the EIN stays in the stored row and reaches no claim', () => {
  const g = groups.find((x) => x.rows.some((r) => r['O/O IRS EIN']))
  assert.ok(g.rows.some((r) => r['O/O IRS EIN'] === '000000000'))
  assert.doesNotMatch(JSON.stringify(groups.flatMap(permitAssertions)), /000000000|EIN/)
})

test('matching: one registry holder, or one AIS holder with a second fact; everything else stays unresolved, never a new vessel', () => {
  const f = { kind: 'epa_vgp_permit', imo: { imo: '9792709', valid: true }, conflicting: false, registryHolders: ['v1'], aisHolders: [] }
  assert.deepEqual([decideEpaVgpImo(f).action, decideEpaVgpImo(f).method], ['accept', 'IMO_EXACT'])
  const why = (x) => { const d = decideEpaVgpImo({ ...f, ...x }); assert.equal(d.action, 'unresolved'); return d.reason }
  assert.equal(why({ imo: null }), 'no_imo_in_row')
  assert.equal(why({ imo: { imo: '9797177', valid: false } }), 'imo_checksum_invalid')
  assert.equal(why({ conflicting: true }), 'conflicting_imos')
  assert.equal(why({ registryHolders: ['a', 'b'] }), 'imo_on_several_vessels')
  const ais = (...corroboratedBy) => ({ registryHolders: [], aisHolders: [{ vesselId: 'v2', corroboratedBy }] })
  assert.equal(why(ais()), 'ais_imo_not_corroborated')
  assert.equal(why({ registryHolders: [], aisHolders: [...ais('name').aisHolders, { vesselId: 'v3', corroboratedBy: ['callsign'] }] }), 'ais_imo_on_several_vessels')
  assert.equal(decideEpaVgpImo({ ...f, ...ais('name') }).method, 'IMO_AIS_NAME')
  assert.deepEqual([decideEpaVgpImo({ ...f, ...ais('callsign', 'name') }).method, decideEpaVgpImo({ ...f, ...ais('callsign') }).vesselId], ['IMO_AIS_CALLSIGN', 'v2'])
  assert.equal(why({ registryHolders: [] }), 'no_vessel_with_imo')
})

test('EPA is a scrubber source, active permits only; the broadcast IMO is compared with or without its IMO prefix', () => {
  assert.equal(SCRUBBER_SOURCES.epa, EPA_VGP_SOURCE.id)
  assert.match(EPA_SCRUBBER('va'), /detail->>'ended' IS NULL/)
  assert.match(imoAgrees('c.ais_imo', 'm.imos'), /\(\?:IMO\)\?/)
})

test('oil-transfer scrubber sources: old stored values still read, three sources join in one order', () => {
  assert.deepEqual([scrubberSrcKey(['mep', 'gisis']), scrubberSrcKey(['epa', 'mep', 'gisis']), scrubberSrcKey(['epa'])], ['both', 'gisis+mep+epa', 'epa'])
  assert.deepEqual(scrubberSrcList('both'), ['gisis', 'mep'])
  assert.equal(scrubberOf([{ vesselId: 'a', mmsis: new Set() }, { vesselId: 'b', mmsis: new Set() }], new Map([['a', 'both'], ['b', 'epa']])).src, 'gisis+mep+epa')
})
