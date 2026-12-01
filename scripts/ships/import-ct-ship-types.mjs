#!/usr/bin/env node
/**
 * Climate TRACE ship types → 'vessel_type' claims (lib/ships/ctShipTypes.js; Josh 2026-11-30). Reads terminal_ct_stays in the
 * same database (the Climate TRACE port stays already placed at terminals); downloads nothing.
 *
 *   node --env-file=.env.local scripts/ships/import-ct-ship-types.mjs (--asset om-imo-9719563,… | --limit N | --all) [--schema <name>] [--dry-run]
 *     --asset   only these Climate TRACE asset identifiers (dev proof runs)
 *     --limit   the first N ships
 *     --all     every ship with an IMO in its identifier (a bulk job: production only, with Josh's go-ahead)
 * Writes to SHIPS_DATABASE_URL (dev via .env.local). Idempotent.
 */
import { shipsPool, DEFAULT_SCHEMA, withTx, withRetry } from '../../lib/ships/db.js'
import { startRun, finishRun } from '../../lib/ships/store.js'
import { CT_VOYAGES_SOURCE, CT_STAYS_VERSION, currentCtStaysBake } from '../../lib/ships/ctStays.js'
import { readCtShips, ctShipAssertions, importCtShipsChunk } from '../../lib/ships/ctShipTypes.js'

const args = process.argv.slice(2)
const opt = (n) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined }
const schema = opt('schema') || DEFAULT_SCHEMA
const dry = args.includes('--dry-run')
const only = opt('asset') ? opt('asset').split(',').map((s) => s.trim()) : null
const limit = opt('limit') ? Number(opt('limit')) : null
if (!only && !limit && !args.includes('--all')) { console.error('say which ships: --asset <list>, --limit N or --all'); process.exit(2) }

const pool = shipsPool()
console.log(`Climate TRACE ship types → schema "${schema}" on ${new URL(process.env.SHIPS_DATABASE_URL).host}${dry ? ' (dry run)' : ''}`)
try {
  const q = (t, p) => pool.query(t, p).then((r) => r.rows)
  // The stays bake the site shows (automated bakes carry a dated version, e.g. ct-stays-v3-202611242105).
  const version = (await currentCtStaysBake(q, schema))?.version || CT_STAYS_VERSION
  const ships = await readCtShips(q, schema, { version, only, limit })
  const claims = ships.flatMap((s) => ctShipAssertions(s, version))
  console.log(`${version}: ${ships.length} ships with an IMO, ${claims.length} type claims (${ships.filter((s) => s.types.length > 1).length} ships carry more than one type)`)
  if (!dry && ships.length) {
    const runId = await startRun(pool, schema, CT_VOYAGES_SOURCE.id, { what: 'ct_ship types', stays_bake: version, ships: only || (limit ? `first ${limit}` : 'all') })
    const tot = { recordsCreated: 0, claimsCreated: 0, superseded: 0, resolved: {} }
    try {
      const CHUNK = 100
      for (let i = 0; i < ships.length; i += CHUNK) {
        const r = await withRetry(() => withTx(pool, (c) => importCtShipsChunk(c, schema, ships.slice(i, i + CHUNK), { runId, version })))
        tot.recordsCreated += r.recordsCreated; tot.claimsCreated += r.claimsCreated; tot.superseded += r.superseded
        for (const [k, v] of Object.entries(r.resolved)) tot.resolved[k] = (tot.resolved[k] || 0) + v
      }
      await finishRun(pool, schema, runId, { status: 'succeeded', stats: tot, datasetVersion: version })
      console.log(`  ${JSON.stringify(tot)}`)
    } catch (e) { await finishRun(pool, schema, runId, { status: 'failed', stats: tot, error: String(e.message || e) }); throw e }
  }
} finally {
  await pool.end()
}
