import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fromAisCode, fromGfwType, fromWikidataClass, combine, crosswalkClaim, CLASSES, GROUPS, WIKIDATA_CLASSES, TAXONOMY, labelOf, aisHazard } from '../taxonomy.js'

test('every class belongs to a defined group', () => {
  for (const [k, [g]] of Object.entries(CLASSES)) assert.ok(GROUPS[g], `${k} → ${g}`)
  for (const [q, m] of Object.entries(WIKIDATA_CLASSES)) if (m) assert.ok(GROUPS[m.group] && (!m.class || CLASSES[m.class]), q)
})

test('AIS codes map to coarse groups; specific only where the code is specific', () => {
  assert.deepEqual(fromAisCode(60), { group: 'passenger', class: null })
  assert.deepEqual(fromAisCode(52), { group: 'tug_tow', class: 'tug' })
  assert.equal(fromAisCode(37).group, 'recreational')
  assert.equal(fromAisCode(0).group, 'unknown')
  assert.equal(fromAisCode(255).group, 'unknown')
  assert.equal(fromAisCode(1019).group, 'recreational')
})

test('GFW "gear" is not a vessel; "carrier" is a reefer', () => {
  assert.equal(fromGfwType('gear').group, 'non_vessel')
  assert.equal(fromGfwType('CARRIER').class, 'reefer')
  assert.equal(fromGfwType('NA').group, 'unknown')
})

test('Wikidata: "ship" is known but says nothing; unmapped classes are undefined', () => {
  assert.equal(fromWikidataClass('Q11446'), null)
  assert.equal(fromWikidataClass('Q39804').class, 'cruise_ship')
  assert.equal(fromWikidataClass('Q999999999'), undefined)
})

const claim = (source_id, evidence_class, value_norm, detail) => crosswalkClaim({ source_id, evidence_class, value_norm, detail })

test('EURODAM: AIS 60 + GFW PASSENGER + Wikidata cruise ship → passenger / cruise ship', () => {
  const c = combine([
    claim('marinecadastre-ais', 'ais_published', 'AIS_60', { code: 60 }),
    claim('gfw-vessel-identity', 'inferred', 'PASSENGER'),
    claim('gfw-vessel-identity', 'inferred', 'NA'),
    claim('wikidata', 'community_curated', 'WD_Q39804'),
  ])
  assert.deepEqual(c, { group: 'passenger', class: 'cruise_ship', conflict: false, groups: ['passenger'], classes: ['cruise_ship'],
    basis: 'ranked', dissent: [], hazardous_cargo: [] })
})

test('decision 2026-09-25: GFW model type ranks below AIS; its disagreement is a dissent, not a conflict (LINNEA ROSE)', () => {
  const c = combine([claim('marinecadastre-ais', 'ais_published', 'AIS_37', { code: 37 }), claim('gfw-vessel-identity', 'inferred', 'PASSENGER')])
  assert.deepEqual([c.group, c.class, c.conflict, c.basis], ['recreational', 'recreational_unspecified', false, 'ranked'])
  assert.deepEqual(c.dissent, [{ group: 'passenger', class: null, source: 'gfw-vessel-identity' }])
})

test('the GFW model decides only when no ranked source votes', () => {
  const c = combine([claim('gfw-vessel-identity', 'inferred', 'FISHING'), claim('marinecadastre-ais', 'ais_published', 'AIS_0', { code: 0 })])
  assert.deepEqual([c.group, c.basis], ['fishing', 'model_only'])
})

test('disagreement among ranked sources stays a conflict', () => {
  const c = combine([fromAisCode(70), fromWikidataClass('Q39804')])
  assert.deepEqual([c.group, c.conflict], [null, true])
  const d = combine([claim('marinecadastre-ais', 'ais_published', 'AIS_70', { code: 70 }), claim('wikidata', 'community_curated', 'WD_Q39804'),
    claim('gfw-vessel-identity', 'inferred', 'CARGO')])
  assert.equal(d.conflict, true) // the model can't break a tie between ranked sources
  assert.equal(combine([fromAisCode(90), fromAisCode(60)]).group, 'passenger') // bare "other" abstains
})

test('GFW self-reported AIS type (not the model) is ranked', () => {
  const c = combine([claim('gfw-vessel-identity', 'ais_self_reported', 'CARGO'), claim('gfw-vessel-identity', 'inferred', 'PASSENGER')])
  assert.deepEqual([c.group, c.basis, c.dissent.length], ['cargo', 'ranked', 1])
})

test('decision 2026-09-25: service split into government and port_service; ferries stay a passenger class', () => {
  assert.equal(GROUPS.service, undefined)
  assert.deepEqual([fromAisCode(55).group, fromAisCode(51).group, fromAisCode(50).group, fromAisCode(33).group],
    ['government', 'government', 'port_service', 'port_service'])
  assert.equal(CLASSES.ferry[0], 'passenger')
})

test('decision 2026-09-25: group-only sources give <group>_unspecified, never a guessed class', () => {
  assert.deepEqual([combine([fromAisCode(70)]).group, combine([fromAisCode(70)]).class], ['cargo', 'cargo_unspecified'])
  const two = combine([fromWikidataClass('Q17210'), fromWikidataClass('Q15276')]) // container ship vs bulk carrier
  assert.deepEqual([two.group, two.class, two.conflict], ['cargo', 'cargo_unspecified', true])
  assert.deepEqual([combine([]).group, combine([]).class], ['unknown', 'unknown_unspecified'])
  assert.deepEqual([combine([fromAisCode(90)]).group, combine([fromAisCode(90)]).class], ['other', 'other_unspecified'])
})

test('TAXONOMY: one exported list, unique stable ids, every group has an unspecified bucket, every id has a label', () => {
  const ids = TAXONOMY.flatMap((g) => [g.id, ...g.classes.map((c) => c.id)])
  assert.equal(new Set(ids).size, ids.length)
  for (const g of TAXONOMY) assert.equal(g.classes.at(-1).id, `${g.id}_unspecified`)
  for (const id of ids) assert.ok(labelOf(id), id)
  assert.equal(labelOf('passenger_unspecified'), 'Passenger, type not known')
})

test('decision 2026-09-25: AIS hazardous-cargo categories A–D are a separate self-declared flag', () => {
  assert.deepEqual([aisHazard(71)?.category, aisHazard(84)?.category, aisHazard(62)?.category, aisHazard(43)?.category], ['A', 'D', 'B', 'C'])
  assert.equal(aisHazard(70), null); assert.equal(aisHazard(75), null); assert.equal(aisHazard(31), null); assert.equal(aisHazard(52), null)
  const c = combine([crosswalkClaim({ source_id: 'marinecadastre-ais', evidence_class: 'ais_published', value_norm: 'AIS_73', detail: { code: 73 } })])
  assert.deepEqual([c.group, c.class, c.hazardous_cargo], ['cargo', 'cargo_unspecified', ['C']])
})

// Josh 2026-09-26: a registry's sub-type fills "type not known" when it agrees on the group.
test('registry refinement: AIS 80 + PSIX tank ship + FCC OIL → tanker / oil tanker (FCC fills the class)', () => {
  const c = combine([
    { group: 'tanker', class: null, evidence: 'ais_self_reported', source: 'marinecadastre-ais' },
    { group: 'tanker', class: null, evidence: 'registry', source: 'uscg-psix' },
    { group: 'tanker', class: 'oil_tanker', evidence: 'registry', source: 'fcc-uls-ship', lowRank: true },
  ])
  assert.equal(c.group, 'tanker')
  assert.equal(c.class, 'oil_tanker')
  assert.deepEqual(c.refinedBy, ['fcc-uls-ship'])
  assert.equal(c.conflict, false)
})

test('registry refinement never changes the group or overrides a named class', () => {
  const otherGroup = combine([
    { group: 'tanker', class: null, evidence: 'ais_self_reported', source: 'marinecadastre-ais' },
    { group: 'tug_tow', class: 'tug', evidence: 'registry', source: 'fcc-uls-ship', lowRank: true },
  ])
  assert.equal(otherGroup.class, 'tanker_unspecified')
  assert.equal(otherGroup.refinedBy, undefined)
  const named = combine([
    { group: 'tanker', class: 'chemical_tanker', evidence: 'registry', source: 'wikidata' },
    { group: 'tanker', class: 'oil_tanker', evidence: 'registry', source: 'fcc-uls-ship', lowRank: true },
  ])
  assert.equal(named.class, 'chemical_tanker')
  const split = combine([
    { group: 'tanker', class: null, evidence: 'ais_self_reported', source: 'marinecadastre-ais' },
    { group: 'tanker', class: 'oil_tanker', evidence: 'registry', source: 'fcc-uls-ship', lowRank: true },
    { group: 'tanker', class: 'chemical_tanker', evidence: 'registry', source: 'tc-vessel-registry', lowRank: true },
  ])
  assert.equal(split.class, 'tanker_unspecified')
})

test('Coast Guard "Freight Ship · General" is a last resort; EU MRV\'s ship type decides (REAL stored values: MSC SHAY, SBI MACARENA, 2026-11-30)', async () => {
  const { crosswalkClaim, combine, fromMrvType } = await import('../taxonomy.js')
  const ais = crosswalkClaim({ source_id: 'marinecadastre-ais', value_norm: 'AIS_70', evidence_class: 'ais_published', detail: { code: 70 } })
  const psix = crosswalkClaim({ source_id: 'uscg-psix', value_norm: 'PSIX_FREIGHTSHIP', evidence_class: 'registry', detail: { service_subtype: 'General' } })
  const mrv = (t) => crosswalkClaim({ source_id: 'emsa-thetis-mrv', value_norm: `MRV_${t}`, evidence_class: 'verified_report' })
  assert.deepEqual([psix.group, psix.class, psix.fallbackClass], ['cargo', null, 'general_cargo'])
  // Nothing else names a kind: general cargo, as since 2026-10-07 (POWER GLOBE at Terminal 86 keeps counting), marked as the fallback.
  const alone = combine([ais, psix])
  assert.deepEqual([alone.group, alone.class, alone.conflict, alone.refinedBy, alone.fallback], ['cargo', 'general_cargo', false, ['uscg-psix'], true])
  // EU MRV names the kind: it decides, with no conflict against the catch-all.
  const bulk = combine([ais, psix, mrv('BULKCARRIER')])
  assert.deepEqual([bulk.group, bulk.class, bulk.conflict, bulk.fallback], ['cargo', 'bulk_carrier', false, undefined])
  assert.equal(combine([ais, psix, mrv('CONTAINERSHIP')]).class, 'container_ship')
  // A low-ranked registry (an FCC licence) still fills in before the catch-all does; registries that disagree leave it open.
  const fcc = (cls) => ({ group: 'cargo', class: cls, evidence: 'registry', source: 'fcc-uls-ship', lowRank: true })
  assert.deepEqual(combine([ais, psix, fcc('bulk_carrier')]).refinedBy, ['fcc-uls-ship'])
  assert.equal(combine([ais, psix, fcc('bulk_carrier'), { ...fcc('container_ship'), source: 'tc-vessel-registry' }]).class, 'cargo_unspecified')
  // The catch-all never crosses groups.
  const tanker = crosswalkClaim({ source_id: 'marinecadastre-ais', value_norm: 'AIS_80', evidence_class: 'ais_published', detail: { code: 80 } })
  assert.equal(combine([tanker, psix]).conflict, true)
  // EU MRV vocabulary as published.
  assert.deepEqual(fromMrvType('MRV_PASSENGERSHIPCRUISEPASSENGERSHIP'), { group: 'passenger', class: 'cruise_ship' })
  assert.equal(fromMrvType('Passenger ship (Cruise Passenger ship)').class, 'cruise_ship')
  assert.equal(fromMrvType('MRV_PASSENGERSHIP').class, null)
  assert.equal(fromMrvType('MRV_OTHERSHIPTYPES'), null)
  assert.equal(fromMrvType('MRV_SOMETHINGNEW'), null)
})

test('one kind at two levels of detail is not a conflict; the newest EU MRV year votes (REAL value pairs seen in production 2026-11-30)', async () => {
  const { crosswalkClaim, combine, classifyClaims, sameKind } = await import('../taxonomy.js')
  assert.deepEqual(sameKind(['oil_chemical_tanker', 'oil_tanker']), ['oil_chemical_tanker'])
  assert.deepEqual(sameKind(['chemical_tanker', 'oil_tanker']), ['oil_chemical_tanker'])
  assert.deepEqual(sameKind(['gas_carrier', 'lpg_carrier']), ['lpg_carrier'])
  assert.deepEqual(sameKind(['gas_carrier', 'lng_carrier', 'lpg_carrier']), ['gas_carrier', 'lng_carrier', 'lpg_carrier'])
  assert.deepEqual(sameKind(['bulk_carrier', 'container_ship']), ['bulk_carrier', 'container_ship'])
  const psix = crosswalkClaim({ source_id: 'uscg-psix', value_norm: 'PSIX_TANKSHIP', evidence_class: 'registry', detail: { service_subtype: 'Oil & Chemical Tank Ship' } })
  const mrv = crosswalkClaim({ source_id: 'emsa-thetis-mrv', value_norm: 'MRV_OILTANKER', evidence_class: 'verified_report' })
  const c = combine([psix, mrv])
  assert.deepEqual([c.class, c.conflict], ['oil_chemical_tanker', false])
  // Two reporting years, two categories: 2024's is the vote.
  const yr = (y, raw) => ({ attribute: 'vessel_type', source_id: 'emsa-thetis-mrv', evidence_class: 'verified_report', value_raw: raw,
    value_norm: `MRV_${raw.toUpperCase().replace(/[^A-Z0-9]/g, '')}`, period_kind: 'observed', from: `${y}-01-01`, to: `${y}-12-31` })
  const now = new Date().toISOString()
  const k = classifyClaims([yr(2021, 'General cargo ship'), yr(2024, 'Bulk carrier')], { from: now, to: now, keepObserved: true })
  assert.deepEqual([k.class, k.conflict], ['bulk_carrier', false])
})

test('Climate TRACE only fills in a kind: after registries, before the Coast Guard catch-all, never against the group (REAL values: SBI MACARENA, 2026-11-30)', async () => {
  const { crosswalkClaim, combine } = await import('../taxonomy.js')
  const { ctShipAssertions } = await import('../ctShipTypes.js')
  const { decideCtShipImo } = await import('../resolve.js')
  const ais = crosswalkClaim({ source_id: 'marinecadastre-ais', value_norm: 'AIS_70', evidence_class: 'ais_published', detail: { code: 70 } })
  const psix = crosswalkClaim({ source_id: 'uscg-psix', value_norm: 'PSIX_FREIGHTSHIP', evidence_class: 'registry', detail: { service_subtype: 'General' } })
  const ct = (type, asset = 'om-imo-9719563') => crosswalkClaim({ source_id: 'climate-trace-voyages', value_norm: `CT_${type}`, evidence_class: 'inferred', detail: { asset_identifier: asset } })
  const mrv = crosswalkClaim({ source_id: 'emsa-thetis-mrv', value_norm: 'MRV_CONTAINERSHIP', evidence_class: 'verified_report' })
  assert.deepEqual([ct('bulk_carrier').group, ct('bulk_carrier').class, ct('bulk_carrier').refineOnly], ['cargo', 'bulk_carrier', true])
  assert.equal(ct('passenger', 'gfw-imo-1234567'), null) // a GFW-tracked "passenger" is not a stated kind
  // Fills in ahead of the catch-all …
  const a = combine([ais, psix, ct('bulk_carrier')])
  assert.deepEqual([a.group, a.class, a.conflict, a.refinedBy, a.fallback], ['cargo', 'bulk_carrier', false, ['climate-trace-voyages'], undefined])
  // … but a verified report decides, and a low-ranked registry fills in first.
  assert.equal(combine([ais, psix, ct('bulk_carrier'), mrv]).class, 'container_ship')
  assert.deepEqual(combine([ais, ct('bulk_carrier'), { group: 'cargo', class: 'reefer', evidence: 'registry', source: 'fcc-uls-ship', lowRank: true }]).refinedBy, ['fcc-uls-ship'])
  // Never votes on the group while another source does: AIS says tanker, Climate TRACE says bulk carrier → tanker, kind not known.
  const tanker = crosswalkClaim({ source_id: 'marinecadastre-ais', value_norm: 'AIS_80', evidence_class: 'ais_published', detail: { code: 80 } })
  const b = combine([tanker, ct('bulk_carrier')])
  assert.deepEqual([b.group, b.class, b.conflict], ['tanker', 'tanker_unspecified', false])
  // Two Climate TRACE types for one ship: left open, and the catch-all does not step in.
  assert.equal(combine([ais, psix, ct('bulk_carrier'), ct('general_cargo')]).class, 'cargo_unspecified')
  // Alone, it decides.
  const alone = combine([ct('container')])
  assert.deepEqual([alone.group, alone.class, alone.basis], ['cargo', 'container_ship', 'model_only'])

  // Claims (pure): one per type, observed first → last stay; identifiers without an IMO make none.
  const ship = { asset_identifier: 'om-imo-9719563', names: ['SBI MACARENA'], types: [{ ct_type: 'bulk_carrier', stays: 3, first: '2025-02-01T00:00:00.000Z', last: '2025-09-01T00:00:00.000Z' }] }
  const [cl] = ctShipAssertions(ship)
  assert.deepEqual([cl.attribute, cl.value_raw, cl.value_norm, cl.evidence_class, cl.period_kind, cl.detail.tracker], ['vessel_type', 'bulk_carrier', 'CT_bulk_carrier', 'inferred', 'observed', 'oceanmind'])
  assert.deepEqual(ctShipAssertions({ ...ship, asset_identifier: 'gfw-mmsi-316001234' }), [])
  // Link rule (pure): registry IMO on exactly one vessel, else unresolved; never a new vessel.
  const f = { acceptedVesselId: null, imo: { imo: '9719563', valid: true }, registryHolders: ['v1'], aisHolders: 0 }
  assert.deepEqual([decideCtShipImo(f).action, decideCtShipImo(f).method], ['accept', 'IMO_EXACT'])
  assert.equal(decideCtShipImo({ ...f, registryHolders: ['v1', 'v2'] }).reason, 'imo_on_several_vessels')
  assert.equal(decideCtShipImo({ ...f, registryHolders: [], aisHolders: 1 }).reason, 'imo_only_ais_reported')
  assert.equal(decideCtShipImo({ ...f, imo: null }).reason, 'no_imo_in_key')
  assert.equal(decideCtShipImo({ ...f, acceptedVesselId: 'v9' }).action, 'keep')
})
