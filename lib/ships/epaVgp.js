/**
 * EPA Vessel General Permit (VGP) filings for /ships. Rules: src/ships/CLAUDE.md. Schema: migrations/046.
 *
 * One hand-made export (EPA's own Download button; filter "US Ports Vessel Anticipates Visited" = every Washington port).
 * vgpenoi.epa.gov's robots.txt disallows all crawling: never fetch it from a script.
 *
 *   evidence        source_records: per 2013 VGP Tracking Number, its rows exactly as exported (EPA reuses 38 numbers for two
 *                   filings each). The O/O IRS EIN stays in the stored row and goes into no claim (Josh 2026-12-23).
 *   claim           'self_declared': what the operator told EPA; EPA doesn't verify it. One claim per attribute per filing,
 *                   period 'unknown'; filing and termination dates are in detail.
 *   interpretation  resolve.js v1.11: attaches to the one vessel holding the stated IMO in a registry, or, when we hold that IMO
 *                   only from AIS, to the one vessel broadcasting it if the filing's call sign or name agrees (Josh 2026-12-23).
 *
 * 'scrubber' is claimed only from "Discharges to be treated"; "Applicable discharges" often lists scrubber washwater for ships
 * that state no scrubber treatment. Active permits' scrubber claims count as a third source in
 * scrubberFilter.js SCRUBBER_SOURCES (Josh 2026-12-23).
 */
import { upsertSource, upsertAssertions } from './store.js'
import { storeRawRecords } from './ports.js'
import { normImo, normName } from './normalize.js'
import { parseCsv } from './terminals.js'
import { resolveEntity, decideEpaVgpImo, epaVgpIdentity, epaVgpHolders } from './resolve.js'

export const EPA_VGP_KIND = 'epa_vgp_permit'
export const EPA_VGP_URL = 'https://vgpenoi.epa.gov/ords/vgpenoi/f?p=vgp:search'
export const EPA_VGP_SOURCE = {
  id: 'epa-vgp-noi',
  name: 'EPA Vessel General Permit: Notices of Intent (vessels naming a Washington port)',
  publisher: 'U.S. Environmental Protection Agency',
  homepage_url: EPA_VGP_URL,
  license: 'U.S. Government work, public domain (17 U.S.C. § 105)',
  license_url: 'https://www.law.cornell.edu/uscode/text/17/105',
  commercial_use: true,
  attribution_text: 'U.S. EPA Vessel General Permit filings',
  attribution_url: EPA_VGP_URL,
  notes: 'Exported by hand with EPA\'s Download button; robots.txt disallows crawling, so never fetched by a script. EPA caps a search at '
    + '10,000 rows. Declared by operators, not verified by EPA. Covers only vessels whose filing names a Washington port.',
}

/** The export's header, in order. Any difference stops the import. */
export const EPA_VGP_COLUMNS = [
  '2013 VGP Tracking Number', 'NOI Submission Date', '2008 permit coverage?', 'Permit Transfer?', 'Date of Transfer',
  'Previous 2013 permit number', 'NOT Termination Date', 'Reason for Termination', 'Termination-based new permit number',
  'Termination-based transfer date', 'Termination-based alt permit effective date', 'Owner/Operator Name', 'O/O IRS EIN',
  'O/O Company IMO Number', 'O/O Mailing Country', 'Vessel Name', 'Vessel Type', 'Vessel Type - Secondary', 'NAICS',
  'Flag State', 'Port of Registry', 'Vessel Registered Number', 'Vessel IMO Number', 'Vessel Call Sign', 'Vessel Tonnage',
  'Vessel Tonnage Unit', 'Vessel Length', 'Vessel Length Unit', 'Vessel Ballast Water Capacity',
  'Vessel Ballast Water Capacity Unit', 'Date and Year Vessel Built', 'Date of last dry dock', 'Date of next dry dock',
  'Other NPDES Permit?', 'Other Permit Number', 'Home/Most Frequented US Port', 'US Ports Visited', 'Overnight berths crew',
  'Overnight berths passengers', 'Maximum capacity crew', 'Maximum capacity passengers', 'Travel beyond EEZ/200 nm?',
  'Nearshore Voyages?', 'Applicable discharges', 'Industrial Operations?', 'Type of industrial ops',
  'BWTS with residual biocides?', 'Biocide conc. below LOC?', 'List of res biocides', 'Analytical Monitoring req\'d?',
  'Graywater treatment system?', 'Discharges to be monitored', 'Onboard treatment systems', 'Discharges to be treated',
  'Ballast tank cleaning frequency', 'Ballast sediment disposal location', 'BWMP?', 'Type of anti-fouling coating',
  'List of coating products', 'Date hull coating last applied', 'Date of last hull cleaning', 'Date of next hull cleaning',
]
const C = { number: '2013 VGP Tracking Number', filed: 'NOI Submission Date', ended: 'NOT Termination Date', endReason: 'Reason for Termination',
  operator: 'Owner/Operator Name', companyImo: 'O/O Company IMO Number', country: 'O/O Mailing Country', name: 'Vessel Name', imo: 'Vessel IMO Number',
  ballast: 'Vessel Ballast Water Capacity', ballastUnit: 'Vessel Ballast Water Capacity Unit', homePort: 'Home/Most Frequented US Port',
  ports: 'US Ports Visited', discharges: 'Applicable discharges', treated: 'Discharges to be treated', monitored: 'Discharges to be monitored',
  coating: 'Type of anti-fouling coating', coatingProducts: 'List of coating products', coatingDate: 'Date hull coating last applied' }
export const SCRUBBER_TREATED = 'Exhaust Gas Scrubber Effluent'

const tidy = (s) => (s == null ? '' : String(s).replace(/\s+/g, ' ').trim())
export const splitList = (s) => tidy(s).split(';').map((x) => x.trim()).filter(Boolean)

/** File bytes → row objects. The export is Windows-1252 (a valid UTF-8 file is read as UTF-8). Throws on a changed header. Pure. */
export function parseEpaVgp(buf) {
  let text
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf) } catch { text = new TextDecoder('windows-1252').decode(buf) }
  const rows = parseCsv(text.replace(/^\uFEFF/, ''))
  const got = Object.keys(rows[0] || {})
  if (got.length !== EPA_VGP_COLUMNS.length || got.some((c, i) => c !== EPA_VGP_COLUMNS[i])) {
    throw new Error(`EPA VGP export columns changed: missing [${EPA_VGP_COLUMNS.filter((c) => !got.includes(c)).join(', ')}], new [${got.filter((c) => !EPA_VGP_COLUMNS.includes(c)).join(', ')}]`)
  }
  return rows
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
/** '27-SEP-22' → '2022-09-27' (filings and coatings under a 2013 permit: always 20xx); null when blank or malformed. Pure. */
export function epaDate(v) {
  const m = /^(\d{2})-([A-Z]{3})-(\d{2})$/i.exec(tidy(v))
  const mo = m ? MONTHS.indexOf(m[2].toUpperCase()) + 1 : 0
  return mo ? `20${m[3]}-${String(mo).padStart(2, '0')}-${m[1]}` : null
}
const GALLON_M3 = 0.003785411784
/** Stated ballast capacity → cubic meters (US gallons converted), or null. Pure. */
export function ballastM3(value, unit) {
  const raw = tidy(value).replace(/,/g, '')
  if (!/^\d+(\.\d+)?$/.test(raw)) return null
  const u = tidy(unit).toLowerCase()
  const m3 = u === 'cubic meters' ? Number(raw) : u === 'gallons' ? Number(raw) * GALLON_M3 : null
  return m3 == null ? null : Math.round(m3 * 10) / 10
}
/** The row's vessel IMO → { value, valid } | null when blank / not 7 digits. Pure. */
export const rowImo = (r) => (/^\d{7}$/.test(tidy(r[C.imo])) ? normImo(tidy(r[C.imo])) : null)
export const isActive = (r) => !tidy(r[C.ended])
export const listsScrubber = (r) => splitList(r[C.treated]).includes(SCRUBBER_TREATED)

/**
 * Rows → one group per tracking number, filings newest first. Pure.
 * imo = the one valid IMO its filings state (else an invalid one, else null); imo_conflict when they state two valid ones.
 */
export function groupPermits(rows) {
  const by = new Map()
  for (const r of rows) {
    const key = tidy(r[C.number])
    if (!key) throw new Error('EPA VGP row without a tracking number')
    if (!epaDate(r[C.filed])) throw new Error(`EPA VGP ${key}: unreadable filing date "${r[C.filed]}"`)
    if (tidy(r[C.ended]) && !epaDate(r[C.ended])) throw new Error(`EPA VGP ${key}: unreadable termination date "${r[C.ended]}"`)
    ;(by.get(key) || by.set(key, []).get(key)).push(r)
  }
  return [...by].map(([key, list]) => {
    const sorted = [...list].sort((a, b) => epaDate(b[C.filed]).localeCompare(epaDate(a[C.filed])))
    const imos = sorted.map(rowImo).filter(Boolean)
    const valid = [...new Set(imos.filter((i) => i.valid).map((i) => i.value))]
    return { key, rows: sorted, imo: valid.length ? { value: valid[0], valid: true } : imos[0] || null, imo_conflict: valid.length > 1 }
  })
}

/**
 * One permit → its claims (pure). A filing under the same number that states a different IMO from the permit's makes no claim
 * (its row stays in the evidence). The EIN is never read here.
 */
export function permitAssertions(g) {
  const out = [], refs = new Map()
  for (const r of g.rows) {
    if (g.imo && rowImo(r)?.value !== g.imo.value) continue
    const filed = epaDate(r[C.filed]), n = (refs.get(filed) || 0) + 1
    refs.set(filed, n)
    const base = { permit: g.key, filed, ended: epaDate(r[C.ended]), end_reason: tidy(r[C.endReason]) || null, vessel_name: tidy(r[C.name]) || null,
      basis: 'declared to EPA by the operator (Vessel General Permit Notice of Intent)' }
    const add = (attribute, raw, norm, detail = {}) => {
      if (!tidy(raw)) return
      out.push({ attribute, value_raw: raw, value_norm: norm, period_from: null, period_to: null, period_kind: 'unknown',
        evidence_class: 'self_declared', sub_record_ref: `filed ${filed}${n > 1 ? ` #${n}` : ''}`, detail: { ...base, ...detail } })
    }
    const list = (attribute, col) => add(attribute, r[col], normName(r[col]), { list: splitList(r[col]) })
    if (listsScrubber(r)) add('scrubber', SCRUBBER_TREATED, normName(SCRUBBER_TREATED), { column: C.treated })
    list('permit_discharges', C.discharges)
    list('permit_discharges_treated', C.treated)
    list('permit_discharges_monitored', C.monitored)
    const m3 = ballastM3(r[C.ballast], r[C.ballastUnit])
    if (m3 != null) add('ballast_capacity_m3', `${tidy(r[C.ballast])} ${tidy(r[C.ballastUnit])}`, String(m3), { m3, value: tidy(r[C.ballast]), unit: tidy(r[C.ballastUnit]) })
    add('hull_coating', r[C.coating], normName(r[C.coating]), { products: tidy(r[C.coatingProducts]) || null, applied: epaDate(r[C.coatingDate]) })
    add('permit_operator', r[C.operator], normName(r[C.operator]), { company_imo: tidy(r[C.companyImo]) || null, country: tidy(r[C.country]) || null })
    add('permit_ports', r[C.ports], normName(r[C.ports]), { list: splitList(r[C.ports]), home_port: tidy(r[C.homePort]) || null })
  }
  return out
}

export const ensureEpaVgpSource = (c, S) => upsertSource(c, S, EPA_VGP_SOURCE)

/** Permits → evidence + claims + resolution; one transaction per chunk (the caller's). Idempotent. */
export async function importPermits(c, S, groups, { runId = null, datasetVersion = null, lane = 0 } = {}) {
  // One writer per lane (the importer splits permits by ship, so lanes share no ship); a second run of the import waits its turn.
  await c.query(`SELECT pg_advisory_xact_lock(hashtext('ships.epa.vgp'), $1)`, [lane])
  const out = { permits: groups.length, recordsCreated: 0, claimsCreated: 0, superseded: 0, resolved: {} }
  const recs = await storeRawRecords(c, S, EPA_VGP_SOURCE.id, EPA_VGP_KIND,
    groups.map((g) => ({ key: g.key, payload: { imo: g.imo, imo_conflict: g.imo_conflict, rows: g.rows } })),
    { runId, retrievalUrl: EPA_VGP_URL, datasetVersion })
  out.recordsCreated = recs.created
  const { rows: ents } = await c.query(`SELECT id, entity_key FROM ${S}.source_entities WHERE source_id = $1 AND entity_kind = $2 AND entity_key = ANY($3)`,
    [EPA_VGP_SOURCE.id, EPA_VGP_KIND, groups.map((g) => g.key)])
  const eid = new Map(ents.map((e) => [e.entity_key, e.id]))
  for (const g of groups) {
    const r = await upsertAssertions(c, S, { entityId: eid.get(g.key), recordId: recs.byKey.get(g.key).at(-1), assertions: permitAssertions(g) })
    out.claimsCreated += r.created; out.superseded += r.superseded
    const d = await resolveEntity(c, S, eid.get(g.key))
    const k = `${d.action}${d.reason ? `:${d.reason}` : ''}`
    out.resolved[k] = (out.resolved[k] || 0) + 1
  }
  return out
}

/**
 * How the resolver's rule treats these permits' ships (read-only, one query). groups = groupPermits(rows).
 * → Map(imo → { vessel, method } | { reason })
 */
export async function matchPermits(q, S, groups) {
  const by = new Map()
  for (const g of groups) {
    if (!g.imo?.valid || g.imo_conflict) continue
    const id = epaVgpIdentity(g.rows, g.imo.value), e = by.get(g.imo.value)
    if (!e) by.set(g.imo.value, { imo: g.imo.value, ...id })
    else { id.names.forEach((x) => e.names.add(x)); id.callsigns.forEach((x) => e.callsigns.add(x)) }
  }
  const holders = await epaVgpHolders(q, S, [...by.values()])
  return new Map([...holders].map(([imo, h]) => {
    const d = decideEpaVgpImo({ kind: EPA_VGP_KIND, imo: { imo, valid: true }, conflicting: false, ...h })
    return [imo, d.vesselId ? { vessel: d.vesselId, method: d.method } : { reason: d.reason }]
  }))
}
