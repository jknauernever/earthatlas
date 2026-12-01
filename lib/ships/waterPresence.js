/**
 * Ships in the water (Josh 2026-12-01; asked for by Lovel Pratt, Friends of the San Juans, and Islands Trust, for the scrubber report):
 * how long each large ship was in Washington waters and in British Columbia waters of the Salish Sea, INCLUDING ships that pass through
 * without calling at any port or terminal. Rules: src/ships/CLAUDE.md.
 *
 *   evidence        MarineCadastre AIS daily points (CC0), the salish-v6 cache of scripts/ships/bake-ais/fetch_points.py.
 *                   Positions never go in Postgres.
 *   derived         scripts/ships/bake-ais/water_presence.py turns each day into RUNS (consecutive positions of one MMSI on one side
 *                   of the boundary, no more than 10 minutes apart); scripts/ships/water-presence.mjs joins a day's runs into PIECES
 *                   (piecesOf below) and stores them in water_presence (migration 045), evidence class 'inferred'.
 *   interpretation  read time only (scrubberWaters): which scrubber-fitted ship held the MMSI, PASSAGES (pieces joined across days),
 *                   and whether a passage had a terminal call or anchorage stay on that side.
 *
 * The rule (WATER_RULE):
 *   area      inside the Salish Sea limits (south 47.0°N, west -124.75°, as lib/ships/salishSea.js; east and north = the AIS box,
 *             -122.05° and 49.6°N). Washington waters = the US side of the US/Canada boundary; British Columbia waters = the
 *             Canadian side. The line: NOAA Office of Coast Survey, U.S. Maritime Limits and Boundaries, boundary B0098 (legal
 *             authority: International Boundary Commission), lib/ships/data/usCanadaWaterBoundary.json.
 *   ships     MMSIs whose most common AIS ship type that day is passenger, cargo or tanker (60-89), the report's "large ships".
 *   time      seconds between consecutive positions on the same side no more than 10 minutes apart; under way or stopped by the
 *             speed over ground (< 0.5 kn) at the earlier position. Time across a longer silence, across the boundary or across
 *             midnight UTC is not counted, never filled in.
 *   passage   a ship's presence on one side (or in the whole Salish Sea); leaving for 60 minutes or less does not start a new one
 *             (the shipping lanes cross the line several times in Haro Strait and Boundary Pass).
 *   passing through   a passage in which the ship was stopped (< 0.5 kn) for less than 60 minutes in total, with no terminal call
 *             (terminal_calls) and no anchorage stay (anchorage_stays) on that side overlapping it. The stopped-time test is there
 *             because a ship can dock at a berth that is not in EarthAtlas's terminal list (proof day 2026-06-15: a container ship
 *             15 hours at a Vancouver berth had no listed call).
 */
import { upsertSource, findOrCreateEntity, upsertRecord } from './store.js'
import { MC_SOURCE } from './marinecadastre.js'
import { BAKE_VERSION as CALLS_VERSION } from './terminalCalls.js'
import { STAY_BAKE_VERSION } from './anchorageStays.js'
import { SCRUBBER_SOURCES } from './scrubberFilter.js'
import BOUNDARY from './data/usCanadaWaterBoundary.json' with { type: 'json' }

// wp1 (2026-12-01): first bake.
export const WATER_BAKE_VERSION = 'wp1'
export const WATER_RULE = Object.freeze({ gapMinutes: 10, sogKn: 0.5, passageGapMinutes: 60, throughMaxStoppedMinutes: 60, aisTypes: [60, 89] })
export const WATER_LIMITS = Object.freeze(BOUNDARY.limits)
export const WATER_BOUNDARY = Object.freeze({ id: BOUNDARY.id, name: BOUNDARY.name, publisher: BOUNDARY.publisher, homepage_url: BOUNDARY.homepage_url,
  retrieval_url: BOUNDARY.retrieval_url, retrieved: BOUNDARY.retrieved, license: BOUNDARY.license, legal_authority: BOUNDARY.features.B0098.legal_authority })

export const US_MARITIME_LIMITS_SOURCE = {
  id: 'noaa-us-maritime-limits',
  name: 'U.S. Maritime Limits and Boundaries',
  publisher: 'NOAA Office of Coast Survey',
  homepage_url: BOUNDARY.homepage_url,
  license: 'US Government work (public domain)',
  license_url: null,
  commercial_use: true,
  attribution_text: 'NOAA Office of Coast Survey, U.S. Maritime Limits and Boundaries',
  attribution_url: BOUNDARY.homepage_url,
  notes: 'The US/Canada boundary through the Strait of Georgia, Boundary Pass, Haro Strait and the Strait of Juan de Fuca (boundary '
    + 'B0098, legal authority: International Boundary Commission), plus one point of B0055 west of it. NOAA publishes the lines to '
    + 'update its nautical charts and states they are not the official depiction and not for legal use.',
}

export const WATER_PRESENCE_SOURCE = {
  id: 'earthatlas-water-presence',
  name: 'EarthAtlas ships in the water (derived from MarineCadastre AIS)',
  publisher: 'EarthAtlas, from NOAA Office for Coastal Management / BOEM MarineCadastre AIS (U.S. Coast Guard receivers)',
  homepage_url: 'https://hub.marinecadastre.gov/pages/vesseltraffic',
  license: 'CC0 1.0',
  license_url: 'https://creativecommons.org/publicdomain/zero/1.0/',
  commercial_use: true,
  attribution_text: 'MarineCadastre AIS (NOAA / BOEM / USCG), time in each area\'s waters derived by EarthAtlas',
  attribution_url: 'https://hub.marinecadastre.gov/pages/vesseltraffic',
  notes: 'Derived dataset, evidence class inferred: an EarthAtlas rule applied to AIS self-reported positions. For each passenger, cargo '
    + 'or tanker ship (AIS type 60-89) inside the Salish Sea limits (south 47.0 N, west -124.75, east -122.05, north 49.6), the time between '
    + 'consecutive positions on the same side of the US/Canada boundary (NOAA Office of Coast Survey boundary B0098) no more than 10 '
    + 'minutes apart, under way or stopped (speed over ground < 0.5 kn). Time across a longer silence, the boundary or midnight UTC is '
    + 'not counted. Input: MarineCadastre daily points (CC0 1.0), US terrestrial receivers only, so reception thins in the northern '
    + 'Strait of Georgia. Names, IMO, type and length are as the ship broadcast them (AIS reported), never a registry fact.',
}

// ── Pure helpers ─────────────────────────────────────────────────────────────

const RING = BOUNDARY.us_waters_ring.coordinates
/** Even-odd point-in-ring, the same test water_presence.py builds in SQL. */
function inRing(lon, lat, ring = RING) {
  let inside = false
  for (let i = 1; i < ring.length; i++) {
    const [x1, y1] = ring[i - 1], [x2, y2] = ring[i]
    if (y1 === y2) continue
    if ((y1 > lat) !== (y2 > lat) && lon < ((x2 - x1) * (lat - y1)) / (y2 - y1) + x1) inside = !inside
  }
  return inside
}
/** 'US' (Washington waters) | 'CA' (British Columbia waters) | null (outside the Salish Sea limits). Pure. */
export function sideOf(lon, lat, L = WATER_LIMITS) {
  const x = Number(lon), y = Number(lat)
  if (lon == null || lat == null || !Number.isFinite(x) || !Number.isFinite(y)) return null
  if (y < L.south || y > L.north || x < L.west || x > L.east) return null
  return inRing(x, y) ? 'US' : 'CA'
}

/**
 * Items sorted or not, each { t0, t1 (ms), observed_s, stopped_s, n } → passages: consecutive items no more than gapMinutes apart
 * joined into one { t0, t1, observed_s, stopped_s, n, parts }. Pure. Used for a day's pieces (import) and for passages (read).
 */
export function mergePassages(items, gapMinutes = WATER_RULE.passageGapMinutes) {
  const gap = gapMinutes * 60e3
  const out = []
  let cur = null
  for (const r of [...items].sort((a, b) => a.t0 - b.t0)) {
    if (cur && r.t0 - cur.t1 <= gap) {
      cur.t1 = Math.max(cur.t1, r.t1); cur.observed_s += r.observed_s; cur.stopped_s += r.stopped_s; cur.n += r.n; cur.parts++
    } else { if (cur) out.push(cur); cur = { t0: r.t0, t1: r.t1, observed_s: r.observed_s, stopped_s: r.stopped_s, n: r.n, parts: 1 } }
  }
  if (cur) out.push(cur)
  return out
}

const dayOf = (t) => new Date(t).toISOString().slice(0, 10)
/**
 * One MMSI's runs (water_presence.py: { side, t0, t1 (ms), n, stopped_s }, each within one UTC day) → that MMSI's pieces:
 * per side and UTC day, runs joined while no more than 60 minutes apart. → [{ side, day, t0, t1, observed_s, stopped_s, n }]. Pure.
 */
export function piecesOf(runs) {
  const groups = new Map()
  for (const r of runs) {
    if (r.side !== 'US' && r.side !== 'CA') throw new Error(`run side must be US or CA, not ${r.side}`)
    if (dayOf(r.t0) !== dayOf(r.t1)) throw new Error('a run must lie within one UTC day')
    const k = `${r.side}|${dayOf(r.t0)}`
    const obs = Math.round((r.t1 - r.t0) / 1000)
    ;(groups.get(k) || groups.set(k, []).get(k)).push({ t0: r.t0, t1: r.t1, observed_s: obs, stopped_s: Math.min(obs, Number(r.stopped_s) || 0), n: Number(r.n) || 0 })
  }
  const out = []
  for (const [k, list] of groups) {
    const [side, day] = k.split('|')
    for (const p of mergePassages(list)) out.push({ side, day, t0: p.t0, t1: p.t1, observed_s: p.observed_s, stopped_s: p.stopped_s, n: p.n })
  }
  return out.sort((a, b) => a.t0 - b.t0 || a.side.localeCompare(b.side))
}

/** Streaming form: feed runs sorted by (mmsi, t0); emit(piece) gets { mmsi, name, imo, type, length, ...piece }. */
export function pieceSplitter(emit) {
  let key = null, group = [], stat = null
  const flush = () => {
    if (!group.length) return
    for (const p of piecesOf(group)) emit({ mmsi: key, ...stat, ...p })
    group = []
  }
  return {
    push(mmsi, run, st) {
      if (mmsi !== key) { flush(); key = mmsi }
      stat = st; group.push(run)
    },
    end: flush,
  }
}

const AREAS = ['US', 'CA', 'ALL']   // ALL = the whole Salish Sea (both sides as one area)
/**
 * One ship's pieces (rows of water_presence: { side, t0, t1 (ms), observed_s, stopped_s }) and its stops ([{ side, t0, t1 }]: terminal
 * calls and anchorage stays) → per area { hours, stoppedHours, passages, through, throughHours, called (some passage was not passing
 * through), byMonth: { 'YYYY-MM':
 * { h, th, p, tp } } } (h hours, th hours in passing-through passages, p passages begun that month, tp of them passing through).
 * Hours fall in the month of the piece's UTC day; a passage counts in the month it began (or the period's first month when it was
 * already under way). Areas with no time are left out. Pure.
 */
export function shipWaters(pieces, stops = []) {
  const out = {}
  for (const area of AREAS) {
    const mine = area === 'ALL' ? pieces : pieces.filter((p) => p.side === area)
    if (!mine.length) continue
    const st = area === 'ALL' ? stops : stops.filter((s) => s.side === area)
    const a = { hours: 0, stoppedHours: 0, passages: 0, through: 0, throughHours: 0, called: false, byMonth: {} }
    const cell = (m) => (a.byMonth[m] ||= { h: 0, th: 0, p: 0, tp: 0 })
    // Passages over the pieces; each piece then belongs to the passage whose span holds it.
    const passages = mergePassages(mine).map((p) => ({ ...p, stop: p.stopped_s >= WATER_RULE.throughMaxStoppedMinutes * 60 || st.some((s) => s.t0 <= p.t1 && s.t1 >= p.t0) }))
    a.called = passages.some((p) => p.stop)   // stopped here at least once in the period
    for (const p of passages) {
      const c = cell(new Date(p.t0).toISOString().slice(0, 7))
      a.passages++; c.p++
      if (!p.stop) { a.through++; c.tp++ }
    }
    let i = 0
    for (const x of [...mine].sort((u, v) => u.t0 - v.t0)) {
      while (i < passages.length - 1 && x.t0 > passages[i].t1) i++
      const h = x.observed_s / 3600, c = cell(new Date(x.t0).toISOString().slice(0, 7))
      a.hours += h; a.stoppedHours += x.stopped_s / 3600; c.h += h
      if (!passages[i].stop) { a.throughHours += h; c.th += h }
    }
    out[area] = a
  }
  return out
}

// ── Storage (dev DB via scripts/ships/water-presence.mjs; production via op=importAisMonth; tests in a throwaway schema) ──

/**
 * Store one month's pieces (one transaction; c inside withTx). pieces: pieceSplitter output. bake: { rule, input, days, months:
 * [{ month, complete }], runs, baked_at }. months: the month(s) replaced. part / parts: a month too big for one request arrives in
 * parts; part 0 clears the month, the last part marks it counted (when the bake says it is complete).
 * → { recordId, pieces, complete }
 */
export async function storeWaterPresence(c, S, { pieces, bake, runId = null, version = WATER_BAKE_VERSION, months, part = 0, parts = 1 }) {
  if (!months?.length) throw new Error('months required')
  if (!(Number.isInteger(part) && Number.isInteger(parts) && part >= 0 && part < parts)) throw new Error('bad part / parts')
  const off = pieces.filter((p) => !months.includes(String(p.day).slice(0, 7)) || new Date(p.t0).toISOString().slice(0, 10) !== p.day)
  if (off.length) throw new Error(`${off.length} pieces fall outside ${months.join(', ')} or their own day`)
  const bad = pieces.find((p) => (p.side !== 'US' && p.side !== 'CA') || !(p.t1 >= p.t0) || !(p.observed_s >= 0) || !(p.stopped_s >= 0 && p.stopped_s <= p.observed_s))
  if (bad) throw new Error(`bad piece: ${JSON.stringify(bad).slice(0, 200)}`)
  await upsertSource(c, S, MC_SOURCE)
  await upsertSource(c, S, US_MARITIME_LIMITS_SOURCE)
  await upsertSource(c, S, WATER_PRESENCE_SOURCE)
  const ent = await findOrCreateEntity(c, S, { sourceId: WATER_PRESENCE_SOURCE.id, kind: 'water_presence_bake', anchor: `${version}/${months.join(',')}` })
  const payload = { method: WATER_PRESENCE_SOURCE.notes, bake_version: version, rule: WATER_RULE, limits: WATER_LIMITS, boundary: WATER_BOUNDARY,
    input: bake.input || null, days: bake.days || [], months: bake.months || [], runs: bake.runs ?? null, baked_at: bake.baked_at || null }
  const rec = await upsertRecord(c, S, { sourceId: WATER_PRESENCE_SOURCE.id, entityId: ent.id, payload, datasetVersion: version, retrievalUrl: null, runId })
  if (part === 0) await c.query(`DELETE FROM ${S}.water_presence WHERE bake_version = $1 AND to_char(day, 'YYYY-MM') = ANY($2)`, [version, months])
  for (let i = 0; i < pieces.length; i += 1000) {
    const b = pieces.slice(i, i + 1000)
    await c.query(
      `INSERT INTO ${S}.water_presence (bake_version, mmsi, side, day, t0, t1, observed_s, stopped_s, n_points, ais_name, ais_imo, ais_vessel_type, ais_length, bake_record_id)
       SELECT $1, x.mmsi, x.side, x.day, x.t0, x.t1, x.obs, x.stopped, x.n, x.name, x.imo, x.vtype, x.len, $2
         FROM unnest($3::text[], $4::text[], $5::date[], $6::timestamptz[], $7::timestamptz[], $8::int[], $9::int[], $10::int[], $11::text[], $12::text[], $13::int[], $14::real[])
              AS x(mmsi, side, day, t0, t1, obs, stopped, n, name, imo, vtype, len)`,
      [version, rec.id, b.map((p) => String(p.mmsi)), b.map((p) => p.side), b.map((p) => p.day), b.map((p) => new Date(p.t0).toISOString()),
        b.map((p) => new Date(p.t1).toISOString()), b.map((p) => p.observed_s), b.map((p) => p.stopped_s), b.map((p) => p.n),
        b.map((p) => p.name ?? null), b.map((p) => (p.imo == null || p.imo === '' ? null : String(p.imo))),
        b.map((p) => (p.type == null ? null : Number(p.type))), b.map((p) => p.length ?? null)])
  }
  const last = part === parts - 1
  const complete = last ? (bake.months || []).filter((m) => m.complete && months.includes(m.month)).map((m) => m.month) : []
  // Until the last part lands the month is not counted (a failed upload never leaves a half month looking whole).
  await c.query(`INSERT INTO ${S}.water_presence_bakes (bake_version, source_id, bake_record_id, months, rule, imported_at)
                 VALUES ($1, $2, $3, $4, $5, now())
                 ON CONFLICT (bake_version) DO UPDATE SET bake_record_id = EXCLUDED.bake_record_id, rule = EXCLUDED.rule, imported_at = now(),
                   months = ARRAY(SELECT m FROM unnest(${S}.water_presence_bakes.months) m WHERE m <> ALL($6::text[]) UNION SELECT unnest($4::text[]) ORDER BY 1)`,
    [version, WATER_PRESENCE_SOURCE.id, rec.id, complete, WATER_RULE, months])
  return { recordId: rec.id, pieces: pieces.length, part, parts, complete }
}

// ── Read (no network): the scrubber report's "Ships in the water" ────────────

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/
const ms = (d) => (d instanceof Date ? d.getTime() : Date.parse(d))

/**
 * Scrubber-fitted ships in the water in [from, to] months.
 * → { loaded, rule, limits, boundary, coverage: { bake, months, missing, imported_at, recordId },
 *     ships: [{ vessel_id, ais_name, gisis, mep, mep_inferred, areas: shipWaters() }], shipInfo: { [vessel_id]: … } }
 * A ship is matched as in the calls report: the MMSI was held by the scrubber ship at the time (or undated), a broadcast IMO must be
 * one of the ship's, and only passenger, cargo and tanker AIS types count. loaded: false before migration 045 or the first import.
 */
export async function scrubberWaters(q, S, { from, to }) {
  if (!MONTH.test(from) || !MONTH.test(to) || from > to) throw new Error('from / to must be YYYY-MM months, from ≤ to')
  const { monthsBetween, scrubberShipInfo, SCRUBBER_CTE } = await import('./scrubberReport.js')
  const want = monthsBetween(from, to)
  const base = { rule: WATER_RULE, limits: WATER_LIMITS, boundary: WATER_BOUNDARY }
  let bake
  try {
    [bake] = await q(`SELECT months, imported_at, bake_record_id FROM ${S}.water_presence_bakes WHERE bake_version = $1`, [WATER_BAKE_VERSION])
  } catch (e) {
    if (e?.code === '42P01') return { ...base, loaded: false }
    throw e
  }
  const months = want.filter((m) => (bake?.months || []).includes(m))
  if (!months.length) return { ...base, loaded: false }
  const coverage = { bake: WATER_BAKE_VERSION, months, missing: want.filter((m) => !months.includes(m)), imported_at: bake.imported_at, recordId: Number(bake.bake_record_id) }
  const params = [SCRUBBER_SOURCES.gisis, SCRUBBER_SOURCES.mep]
  const [pieces, calls, stays] = await Promise.all([
    q(`WITH ${SCRUBBER_CTE(S)},
         m AS MATERIALIZED (SELECT sm.vessel_id, sm.mmsi, sm.period, sm.period_kind, si.imos FROM sm LEFT JOIN si ON si.vessel_id = sm.vessel_id),
         w AS (SELECT wp.id, wp.mmsi, wp.side, wp.t0, wp.t1, wp.observed_s, wp.stopped_s, wp.ais_name, wp.ais_imo
                 FROM ${S}.water_presence wp
                WHERE wp.bake_version = $3 AND to_char(wp.day, 'YYYY-MM') = ANY($4) AND wp.ais_vessel_type BETWEEN 60 AND 89
                  AND wp.mmsi IN (SELECT mmsi FROM m)),
         hit AS (SELECT DISTINCT ON (w.id) w.id, m.vessel_id
                   FROM w JOIN m ON m.mmsi = w.mmsi
                  WHERE (m.period_kind = 'unknown' OR m.period IS NULL OR m.period @> w.t0)
                    AND (w.ais_imo IS NULL OR w.ais_imo !~ '^[0-9]{7}$' OR m.imos IS NULL OR w.ais_imo = ANY(m.imos))
                  ORDER BY w.id, m.vessel_id)
       SELECT hit.vessel_id, w.mmsi, w.side, w.t0, w.t1, w.observed_s, w.stopped_s, w.ais_name, sv.gisis, sv.mep, sv.mep_inferred
         FROM w JOIN hit ON hit.id = w.id JOIN sv ON sv.vessel_id = hit.vessel_id`, [...params, WATER_BAKE_VERSION, months]),
    q(`WITH ${SCRUBBER_CTE(S)}
       SELECT tc.mmsi, tc.t0, tc.t1, t.lat, t.lon FROM ${S}.terminal_calls tc JOIN ${S}.terminals t ON t.key = tc.terminal_key
        WHERE tc.bake_version = $3 AND to_char(tc.t0 AT TIME ZONE 'UTC', 'YYYY-MM') = ANY($4) AND tc.mmsi IN (SELECT mmsi FROM sm)`,
      [...params, CALLS_VERSION, months]),
    q(`WITH ${SCRUBBER_CTE(S)}
       SELECT s.mmsi, s.t0, s.t1, (a.min_lat + a.max_lat) / 2 AS lat, (a.min_lon + a.max_lon) / 2 AS lon
         FROM ${S}.anchorage_stays s JOIN ${S}.anchorages a ON a.id = s.anchorage_id
        WHERE s.bake_version = $3 AND to_char(s.t0 AT TIME ZONE 'UTC', 'YYYY-MM') = ANY($4) AND s.mmsi IN (SELECT mmsi FROM sm)`,
      [...params, STAY_BAKE_VERSION, months]),
  ])
  // Stops by MMSI, each on its side of the line (a terminal or anchorage outside the limits is no stop in these waters).
  const stops = new Map()
  for (const r of [...calls, ...stays]) {
    const side = sideOf(r.lon, r.lat)
    if (!side) continue
    ;(stops.get(r.mmsi) || stops.set(r.mmsi, []).get(r.mmsi)).push({ side, t0: ms(r.t0), t1: ms(r.t1) })
  }
  const by = new Map()
  for (const r of pieces) {
    const e = by.get(r.vessel_id) || by.set(r.vessel_id, { vessel_id: r.vessel_id, gisis: r.gisis, mep: r.mep, mep_inferred: r.mep_inferred, pieces: [], mmsis: new Set(), names: new Map() }).get(r.vessel_id)
    e.pieces.push({ side: r.side, t0: ms(r.t0), t1: ms(r.t1), observed_s: Number(r.observed_s), stopped_s: Number(r.stopped_s), n: 0 })
    e.mmsis.add(r.mmsi)
    if (r.ais_name && !/ T\d+$/.test(r.ais_name)) e.names.set(r.ais_name, (e.names.get(r.ais_name) || 0) + Number(r.observed_s))
  }
  const round = (a) => {
    const r1 = (x) => Math.round(x * 10) / 10
    return { ...a, hours: r1(a.hours), stoppedHours: r1(a.stoppedHours), throughHours: r1(a.throughHours),
      byMonth: Object.fromEntries(Object.entries(a.byMonth).map(([m, c]) => [m, { ...c, h: r1(c.h), th: r1(c.th) }])) }
  }
  const nameOf = new Map()
  const ships = [...by.values()].map((e) => {
    const name = [...e.names].sort((a, b) => b[1] - a[1])[0]?.[0] || null
    if (name) nameOf.set(e.vessel_id, name)
    const areas = shipWaters(e.pieces, [...e.mmsis].flatMap((m) => stops.get(m) || []))
    return { vessel_id: e.vessel_id, ais_name: name, gisis: e.gisis, mep: e.mep, mep_inferred: e.mep_inferred,
      areas: Object.fromEntries(Object.entries(areas).map(([k, a]) => [k, round(a)])) }
  })
  const shipInfo = await scrubberShipInfo(q, S, ships.map((s) => s.vessel_id), nameOf)
  return { ...base, loaded: true, coverage, ships, shipInfo }
}
