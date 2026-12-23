#!/usr/bin/env node
/**
 * READ ONLY: what counting EPA permits as a third scrubber source would change in the scrubber report. Changes nothing: the live
 * report's SQL runs as it is, then again with EPA's ships added inside the query. Reads the permits from the CSV, so nothing has
 * to be imported first.
 *   node --env-file=.env.local scripts/ships/epa-scrubber-compare.mjs --file <csv> [--from 2025-01] [--to 2026-06] [--state WA]
 *     [--db prod]   read the production ships database (every session READ ONLY)
 * Also prints the effect of the report's IMO guard, which never fires today (NOAA sends "IMO9519779", the guard expects 7 digits).
 */
import { readFile } from 'node:fs/promises'
const args = process.argv.slice(2)
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d }
if (opt('db') === 'prod') process.env.SHIPS_DATABASE_URL = process.env.SHIPS_PROD_DATABASE_URL
const { shipsPool, DEFAULT_SCHEMA: S } = await import('../../lib/ships/db.js')
const { SCRUBBER_CTE, noaaMonths } = await import('../../lib/ships/scrubberReport.js')
const { SCRUBBER_SOURCES } = await import('../../lib/ships/scrubberFilter.js')
const { BAKE_VERSION } = await import('../../lib/ships/terminalCalls.js')
const { parseEpaVgp, groupPermits, isActive, listsScrubber, matchPermits } = await import('../../lib/ships/epaVgp.js')
const from = opt('from', '2025-01'), to = opt('to', '2026-06'), state = opt('state', null)

const active = new Map()   // IMO → { name, scrubber } over its active filings
const groups = groupPermits(parseEpaVgp(await readFile(opt('file'))))
for (const g of groups) {
  if (!g.imo?.valid || g.imo_conflict) continue
  for (const r of g.rows) if (isActive(r) && r['Vessel IMO Number'].trim() === g.imo.value) {
    const e = active.get(g.imo.value) || { name: r['Vessel Name'], type: r['Vessel Type'], scrubber: false }
    e.scrubber ||= listsScrubber(r); active.set(g.imo.value, e)
  }
}

const pool = shipsPool()
const tx = await pool.connect()
await tx.query('BEGIN TRANSACTION READ ONLY')
const q = async (t, p) => (await tx.query(t, p)).rows
try {
  const [ro] = await q(`SHOW transaction_read_only`)
  if (ro.transaction_read_only !== 'on') throw new Error('not read only')
  const [bake] = await q(`SELECT months, recorded_months FROM ${S}.terminal_call_bakes WHERE bake_version = $1`, [BAKE_VERSION])
  const months = noaaMonths(bake).filter((m) => m >= from && m <= to)
  console.log(`database: ${opt('db') === 'prod' ? 'production' : 'dev'} (read only) · ${from} to ${to}: ${months.length} NOAA months held, ${months[0]} to ${months.at(-1)}${state ? ` · ${state} terminals` : ' · all terminals'}`)
  const m = await matchPermits(q, S, groups.filter((g) => g.imo && active.has(g.imo.value)))
  const why = {}
  for (const [i, x] of m) { const k = x.method || x.reason; why[k] ||= { ships: 0, listing_scrubber: 0 }; why[k].ships++; if (active.get(i).scrubber) why[k].listing_scrubber++ }
  console.log('\nShips with an active EPA permit, by how they match:'); console.table(why)
  const epaIds = [...m].filter(([i, x]) => x.vessel && active.get(i).scrubber).map(([, x]) => x.vessel)
  const imoOf = new Map([...m].filter(([, x]) => x.vessel).map(([i, x]) => [x.vessel, i]))

  // The report's own CTEs; `extra` vessels join its scrubber set. guard: compare the 7 digits of the broadcast IMO.
  const calls = (extra, guard) => {
    const cte = SCRUBBER_CTE(S, { epa: false }).replace('sv AS MATERIALIZED (', 'sv0 AS MATERIALIZED (').replace('GROUP BY va.vessel_id),',
      `GROUP BY va.vessel_id),
       sv AS MATERIALIZED (SELECT vessel_id FROM sv0 UNION SELECT unnest($5::uuid[])),`)
    if (!cte.includes('sv0 AS') || !cte.includes('unnest($5')) throw new Error('scrubberReport.js SCRUBBER_CTE changed: update this script')
    const imo = guard ? `regexp_replace(c.ais_imo, '\\D', '', 'g')` : 'c.ais_imo'
    return q(`WITH ${cte},
      c AS (SELECT tc.*, t.name AS terminal, t.state_code FROM ${S}.terminal_calls tc JOIN ${S}.terminals t ON t.key = tc.terminal_key AND t.list_status = 'listed'
             WHERE tc.bake_version = $3 AND to_char(tc.t0 AT TIME ZONE 'UTC', 'YYYY-MM') = ANY($4) AND tc.ais_vessel_type BETWEEN 60 AND 89 AND ($6::text IS NULL OR t.state_code = $6))
      SELECT DISTINCT ON (c.id) c.id, sm.vessel_id::text AS v, c.terminal, c.ais_name FROM c JOIN sm ON sm.mmsi = c.mmsi LEFT JOIN si ON si.vessel_id = sm.vessel_id
       WHERE (sm.period_kind = 'unknown' OR sm.period IS NULL OR sm.period @> c.t0)
         AND (c.ais_imo IS NULL OR ${imo} !~ '^[0-9]{7}$' OR si.imos IS NULL OR ${imo} = ANY(si.imos))
       ORDER BY c.id, sm.vessel_id`, [SCRUBBER_SOURCES.gisis, SCRUBBER_SOURCES.mep, BAKE_VERSION, months, extra, state])
  }
  const known = new Set((await q(`WITH ${SCRUBBER_CTE(S, { epa: false })} SELECT vessel_id::text AS v FROM sv`, [SCRUBBER_SOURCES.gisis, SCRUBBER_SOURCES.mep])).map((r) => r.v))
  const added = epaIds.filter((v) => !known.has(v))
  const today = await calls([], false), plus = await calls(epaIds, false)
  const todayG = await calls([], true), plusG = await calls(epaIds, true)
  const n = (label, a, held) => ({ '': label, 'ships held': held, 'ships that called': new Set(a.map((r) => r.v)).size, 'terminal calls': a.length })
  console.log('\nScrubber-fitted ships and calls:')
  console.table([n('today', today, known.size), n('with EPA', plus, known.size + added.length), n('today, IMO guard fixed', todayG, known.size), n('with EPA, IMO guard fixed', plusG, known.size + added.length)])
  const kept = new Set(todayG.map((r) => r.id))
  const lost = {}
  for (const r of today) if (!kept.has(r.id)) lost[`${r.ais_name} at ${r.terminal}`] = (lost[`${r.ais_name} at ${r.terminal}`] || 0) + 1
  console.log('Calls a working IMO guard would remove today:', JSON.stringify(lost))

  const addedSet = new Set(added)
  console.log(`\nAdded ships (${added.length}):`)
  for (const v of added) {
    const mine = plus.filter((r) => r.v === v && addedSet.has(v)), at = {}
    for (const r of mine) at[r.terminal] = (at[r.terminal] || 0) + 1
    const e = active.get(imoOf.get(v))
    console.log(`  ${e.name} | IMO ${imoOf.get(v)} | ${e.type} | ${mine.length} calls${mine.length ? `: ${Object.entries(at).sort((a, b) => b[1] - a[1]).map(([t, k]) => `${t} ${k}`).join(', ')}` : ''}`)
  }
  const disagree = [...imoOf].filter(([v, i]) => known.has(v) && !active.get(i).scrubber)
  console.log(`\nListed by IMO or MEP, but the active EPA permit lists no scrubber treatment (${disagree.length}):`)
  for (const [, i] of disagree) console.log(`  ${active.get(i).name} | IMO ${i}`)
  console.log(`\nCounted today and also listed by EPA: ${epaIds.length - added.length}`)
} finally { await tx.query('ROLLBACK'); tx.release(); await pool.end() }
