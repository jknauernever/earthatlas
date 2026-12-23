#!/usr/bin/env node
/**
 * EPA Vessel General Permit export → ships evidence + claims (lib/ships/epaVgp.js). Reads the newest CSV in the gitignored
 * scripts/ships/epa-vgp/raw/, downloaded by hand with EPA's Download button. Never contacts EPA (robots.txt disallows crawling).
 *
 *   npm run ships:import-epa-vgp -- [--file <csv>] [--schema <name>] [--imo <n,n>] [--limit <n>] [--dry-run]
 *     --imo / --limit   only these ships' permits / the first n permits (a sample, for dev)
 *     --dry-run         read-only: counts, and how each ship would match
 * Writes to SHIPS_DATABASE_URL (dev via .env.local). Production needs Josh's go-ahead. Idempotent.
 */
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { shipsPool, DEFAULT_SCHEMA, withTx, withRetry } from '../../lib/ships/db.js'
import { startRun, finishRun, sha256 } from '../../lib/ships/store.js'
import { parseEpaVgp, groupPermits, isActive, listsScrubber, importPermits, ensureEpaVgpSource, matchPermits, EPA_VGP_SOURCE } from '../../lib/ships/epaVgp.js'

const LANES = 10
const RAW = 'scripts/ships/epa-vgp/raw'
const args = process.argv.slice(2)
const opt = (n) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined }
const schema = opt('schema') || DEFAULT_SCHEMA
const dry = args.includes('--dry-run')
const imos = opt('imo')?.split(',') || null
const limit = opt('limit') ? Number(opt('limit')) : null

let file = opt('file')
if (!file) {
  const all = (await readdir(RAW)).filter((f) => f.endsWith('.csv')).sort((a, b) => (/\d{4}-\d{2}-\d{2}/.exec(a)?.[0] || '').localeCompare(/\d{4}-\d{2}-\d{2}/.exec(b)?.[0] || ''))
  if (!all.length) throw new Error(`no CSV in ${RAW}`)
  file = path.join(RAW, all.at(-1))
}
const buf = await readFile(file)
const version = `${path.basename(file)} (sha256 ${sha256(buf).slice(0, 16)})`
const rows = parseEpaVgp(buf)
let groups = groupPermits(rows)
if (imos) groups = groups.filter((g) => imos.includes(g.imo?.value))
if (limit) groups = groups.slice(0, limit)
const partial = !!(imos || limit)
console.log(`EPA VGP: ${rows.length} rows, ${groups.length} permits${partial ? ' (sample)' : ''} → schema "${schema}" on ${new URL(process.env.SHIPS_DATABASE_URL).host}${dry ? ' (dry run)' : ''}`)

const pool = shipsPool()
pool.options.max = LANES   // one connection per lane
pool.on('connect', (c) => c.on('error', () => {}))   // a dropped connection rejects its query (withRetry), never kills the run
if (dry) pool.on('connect', (c) => { c.query('SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY') })
try {
  if (dry) {
    const active = new Map()
    for (const g of groups) if (g.imo?.valid && !g.imo_conflict) for (const r of g.rows) if (isActive(r)) active.set(g.imo.value, active.get(g.imo.value) || listsScrubber(r))
    const m = await matchPermits(async (t, p) => (await pool.query(t, p)).rows, schema, groups.filter((g) => active.has(g.imo?.value)))
    const n = {}
    for (const [i, x] of m) { const k = x.method || x.reason; n[k] = n[k] || { ships: 0, scrubber: 0 }; n[k].ships++; if (active.get(i)) n[k].scrubber++ }
    console.log(`active permits, distinct valid IMOs: ${active.size}`); console.table(n)
  } else {
    await ensureEpaVgpSource(pool, schema)
    const runId = await startRun(pool, schema, EPA_VGP_SOURCE.id, { file: path.basename(file), sha256: sha256(buf), partial })
    const tot = { permits: 0, recordsCreated: 0, claimsCreated: 0, superseded: 0, resolved: {} }
    try {
      // Several transactions at once, split by ship: two permits of one ship are always in the same lane, so lanes never touch the same rows.
      const lanes = Array.from({ length: LANES }, () => [])
      groups.forEach((g, i) => lanes[(g.imo?.value ? Number(g.imo.value) : i) % LANES].push(g))
      let done = 0
      const settled = await Promise.allSettled(lanes.map(async (lane, n) => {
        for (let i = 0; i < lane.length; i += 25) {
          const r = await withRetry(() => withTx(pool, (c) => importPermits(c, schema, lane.slice(i, i + 25), { runId, datasetVersion: version, lane: n })))
          for (const k of ['permits', 'recordsCreated', 'claimsCreated', 'superseded']) tot[k] += r[k]
          for (const [k, v] of Object.entries(r.resolved)) tot.resolved[k] = (tot.resolved[k] || 0) + v
          done += Math.min(25, lane.length - i)
          console.log(`${new Date().toISOString().slice(11, 19)} ${done}/${groups.length}`)
        }
      }))
      const bad = settled.find((x) => x.status === 'rejected')
      if (bad) throw bad.reason
      await finishRun(pool, schema, runId, { status: 'succeeded', stats: tot, datasetVersion: version })
    } catch (e) { await finishRun(pool, schema, runId, { status: 'failed', stats: tot, error: String(e.message || e) }); throw e }
    console.log(JSON.stringify(tot))
  }
} finally { await pool.end() }
