/**
 * Climate TRACE ship types as vessel_type claims (Josh 2026-11-30), so the type rules can use them (lib/ships/taxonomy.js
 * rule 4b2: Climate TRACE only ever fills in a kind no stronger source names).
 *
 *   read from   terminal_ct_stays of the current stays bake (lib/ships/ctStays.js): every Climate TRACE port stay we placed at a
 *               terminal carries the ship's asset identifier and Climate TRACE's type for it. Nothing is downloaded.
 *   entity      one per ship: source 'climate-trace-voyages', kind 'ct_ship', key = the asset identifier ('om-imo-9719563').
 *               Only identifiers that carry an IMO are imported ('gfw-mmsi-…' ships are left out: an MMSI alone never links).
 *   evidence    one record per ship: its identifier, name(s) and type(s) as Climate TRACE gives them, the stays they were read
 *               from (count, first, last) and the stays bake they came from.
 *   claim       'vessel_type', value = Climate TRACE's type as given, evidence class 'inferred' (a modelled dataset, as the stays
 *               are), observed from the first to the last stay that carries it.
 *   link        lib/ships/resolve.js decideCtShipImo: the registry IMO in the identifier, exactly one vessel, else unresolved.
 * Idempotent: an unchanged ship stores nothing new.
 */
import { upsertSource, upsertAssertions } from './store.js'
import { storeRawRecords } from './ports.js'
import { resolveEntity } from './resolve.js'
import { CT_VOYAGES_SOURCE, CT_STAYS_VERSION } from './ctStays.js'
import { trackerOf } from './ctVoyages.js'

export const CT_SHIP_KIND = 'ct_ship'
export const CT_SHIP_ID = /^(?:om|gfw)-imo-\d{7}$/

/** terminal_ct_stays rows grouped per ship and type → [{ asset_identifier, names: [], types: [{ ct_type, stays, first, last }] }] */
export async function readCtShips(q, S, { version = CT_STAYS_VERSION, only = null, limit = null } = {}) {
  const rows = await q(
    `SELECT asset_identifier, ct_type, count(*)::int AS stays, min(t0) AS first, max(t1) AS last,
            array_agg(DISTINCT ship_name) FILTER (WHERE ship_name IS NOT NULL AND ship_name <> '') AS names
       FROM ${S}.terminal_ct_stays
      WHERE bake_version = $1 AND asset_identifier ~ '^(om|gfw)-imo-[0-9]{7}$' AND ct_type IS NOT NULL AND ct_type <> ''
        ${only ? 'AND asset_identifier = ANY($2)' : ''}
      GROUP BY asset_identifier, ct_type ORDER BY asset_identifier, ct_type`, only ? [version, only] : [version])
  const by = new Map()
  for (const r of rows) {
    const s = by.get(r.asset_identifier) || by.set(r.asset_identifier, { asset_identifier: r.asset_identifier, names: new Set(), types: [] }).get(r.asset_identifier)
    for (const n of r.names || []) s.names.add(n)
    s.types.push({ ct_type: r.ct_type, stays: r.stays, first: new Date(r.first).toISOString(), last: new Date(r.last).toISOString() })
  }
  const ships = [...by.values()].map((s) => ({ ...s, names: [...s.names].sort() }))
  return limit ? ships.slice(0, limit) : ships
}

/** One ship → its vessel_type claims (pure). */
export function ctShipAssertions(ship, version = CT_STAYS_VERSION) {
  if (!CT_SHIP_ID.test(ship.asset_identifier || '')) return []
  return ship.types.filter((t) => t.ct_type).map((t) => ({
    attribute: 'vessel_type', value_raw: t.ct_type, value_norm: `CT_${t.ct_type}`,
    period_from: t.first, period_to: t.last, period_kind: 'observed', evidence_class: 'inferred', sub_record_ref: 'ship type',
    detail: {
      asset_identifier: ship.asset_identifier, tracker: trackerOf(ship.asset_identifier)?.id ?? null, ship_name: ship.names[0] ?? null,
      stays: t.stays, read_from: `Climate TRACE port stays placed at terminals (${version})`,
    },
  }))
}

/** Ships → evidence + claims + links. Run in chunks by the caller (each in its own transaction). */
export async function importCtShipsChunk(c, S, ships, { runId = null, version = CT_STAYS_VERSION } = {}) {
  const out = { ships: ships.length, recordsCreated: 0, claimsCreated: 0, superseded: 0, resolved: {} }
  if (!ships.length) return out
  await upsertSource(c, S, CT_VOYAGES_SOURCE)
  const recs = await storeRawRecords(c, S, CT_VOYAGES_SOURCE.id, CT_SHIP_KIND,
    ships.map((s) => ({ key: s.asset_identifier, payload: { asset_identifier: s.asset_identifier, names: s.names, types: s.types, stays_bake: version } })),
    { runId, datasetVersion: version })
  out.recordsCreated = recs.created
  const { rows: ents } = await c.query(`SELECT id, entity_key FROM ${S}.source_entities WHERE source_id = $1 AND entity_kind = $2 AND entity_key = ANY($3)`,
    [CT_VOYAGES_SOURCE.id, CT_SHIP_KIND, ships.map((s) => s.asset_identifier)])
  const eid = new Map(ents.map((e) => [e.entity_key, e.id]))
  for (const s of ships) {
    const r = await upsertAssertions(c, S, { entityId: eid.get(s.asset_identifier), recordId: recs.byKey.get(s.asset_identifier).at(-1), assertions: ctShipAssertions(s, version) })
    out.claimsCreated += r.created; out.superseded += r.superseded
    const d = await resolveEntity(c, S, eid.get(s.asset_identifier))
    const k = `${d.action}${d.reason ? `:${d.reason}` : ''}`
    out.resolved[k] = (out.resolved[k] || 0) + 1
  }
  return out
}
