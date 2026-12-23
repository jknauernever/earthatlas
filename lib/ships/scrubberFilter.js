/**
 * The "Scrubber-fitted" ship-tracks filter (/ships Ship tracks ⌄): every MMSI held by a vessel that has ANY of
 *   - has an IMO GISIS MARPOL Annex VI Reg. 4.2 notification whose own text says it is a scrubber / EGCS (lib/ships/gisis.js,
 *     attribute 'scrubber'; 'equivalent_compliance' rows are not counted)
 *   - is on a MEP Alliance scrubber list (lib/ships/mepAlliance.js), through an ACCEPTED link only (IMO_EXACT,
 *     MEP_NAME_CORROBORATED, or MEP_NAME_SALISH_SIZE, which is inferred; candidates never count).
 *   - declared scrubber effluent as a discharge it treats in an EPA Vessel General Permit filing that is still active, i.e. no
 *     termination filed (lib/ships/epaVgp.js; Josh 2026-12-23). A terminated permit never counts.
 * vessel_assertions already carries accepted links only. Pure SQL read; bounded by the number of such vessels.
 */
export const SCRUBBER_SOURCES = { gisis: 'imo-gisis-scrubbers', mep: ['mep-alliance-voyages', 'mep-alliance-fitted-ships'], epa: 'epa-vgp-noi' }
/** SQL: this scrubber claim comes from an EPA permit with no termination filed. No parameter, so every query keeps its numbering. */
export const EPA_SCRUBBER = (alias) => `(${alias}.source_id = '${SCRUBBER_SOURCES.epa}' AND ${alias}.detail->>'ended' IS NULL)`

/** → { vessels, mmsis: [numbers], vesselOf: { mmsi: n }, by: { gisis, mep, epa, both (IMO and MEP), epa_only, mep_inferred } } */
export async function scrubberMmsis(q, S) {
  const rows = await q(
    `WITH s AS (
       SELECT va.vessel_id,
              bool_or(va.source_id = $1) AS gisis,
              bool_or(va.source_id = ANY($2)) AS mep,
              bool_or(${EPA_SCRUBBER('va')}) AS epa,
              bool_or(va.source_id = ANY($2) AND l.method = 'MEP_NAME_SALISH_SIZE') AS mep_inferred
         FROM ${S}.vessel_assertions va
         JOIN ${S}.entity_links l ON l.source_entity_id = va.source_entity_id AND l.status = 'accepted'
        WHERE va.attribute = 'scrubber' AND (va.source_id = $1 OR va.source_id = ANY($2) OR ${EPA_SCRUBBER('va')})
        GROUP BY va.vessel_id)
     SELECT (SELECT json_build_object('vessels', count(*), 'gisis', count(*) FILTER (WHERE gisis), 'mep', count(*) FILTER (WHERE mep),
                                      'epa', count(*) FILTER (WHERE epa), 'epa_only', count(*) FILTER (WHERE epa AND NOT gisis AND NOT mep),
                                      'both', count(*) FILTER (WHERE gisis AND mep), 'mep_inferred', count(*) FILTER (WHERE mep_inferred AND NOT gisis)) FROM s) AS by,
            (SELECT json_object_agg(value_norm, v) FROM (
               SELECT DISTINCT m.value_norm, dense_rank() OVER (ORDER BY s.vessel_id) AS v
                 FROM ${S}.vessel_assertions m JOIN s ON s.vessel_id = m.vessel_id
                WHERE m.attribute = 'mmsi') x) AS mmsi_vessel`, [SCRUBBER_SOURCES.gisis, SCRUBBER_SOURCES.mep])
  const r = rows[0] || {}
  const by = r.by || { vessels: 0, gisis: 0, mep: 0, epa: 0, epa_only: 0, both: 0, mep_inferred: 0 }
  // vesselOf: MMSI → a small per-response vessel number, so the client counts SHIPS in view, not MMSIs (a ship can
  // have used several MMSIs).
  const vesselOf = {}
  for (const [m, v] of Object.entries(r.mmsi_vessel || {})) if (/^\d{9}$/.test(m)) vesselOf[m] = Number(v)
  const mmsis = Object.keys(vesselOf).map(Number)
  return { vessels: Number(by.vessels) || 0, mmsis, vesselOf, by: { gisis: +by.gisis || 0, mep: +by.mep || 0, epa: +by.epa || 0, epa_only: +by.epa_only || 0, both: +by.both || 0, mep_inferred: +by.mep_inferred || 0 } }
}
