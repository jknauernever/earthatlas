#!/usr/bin/env node
/**
 * Fill ships.fcc_ship_lookup (migration 038) from the FCC ULS weekly ship-licence file, so the web intake page
 * (earthatlas.org/ships/intake) can find a boat's licences by name. Only licences that carry an MMSI (~169k).
 * Licensee names only for organisations (lib/ships/registry.js partyPrivacy); a person's name is never stored.
 * DEV database unless run through `zsh scripts/ships/prod.sh fcc-lookup` (backs up production first).
 *
 *   npm run ships:import-fcc-lookup -- --names "ISLAND EXPRESS,LEEWAY"   # dev: just these names (prove it works)
 *   npm run ships:import-fcc-lookup                                       # the whole file (replaces the table)
 *   add --fetch to download the weekly file first (~44 MB, data.fcc.gov), --dry-run to count only,
 *   --dir <path> to read/fetch the file elsewhere, --force to load a file already loaded, --allow-shrink to pass the gate
 *
 *   --out <file.json.gz> writes the rows to a file instead of a database (no SHIPS_DATABASE_URL needed): what the weekly
 *   refresh stages on Blob for api/cron/ships-fcc-lookup.js to apply.
 *
 * Weekly refresh: .github/workflows/ships-fcc-weekly.yml (GitHub Actions; no Mac involved).
 * How a load works, and its gate (a full file with under 90% of the table's rows is refused, exit 3): lib/ships/fccLookup.js.
 *
 * Input: scripts/ships/bake-ais/build/registries/l_ship/{SH,HD,EN,counts} (as scripts/ships/import-fcc.mjs uses).
 */
import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { gzipSync } from 'node:zlib'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { normName } from '../../lib/ships/normalize.js'
import { parseFccLookup, applyFccLookup } from '../../lib/ships/fccLookup.js'

const URL_ZIP = 'https://data.fcc.gov/download/pub/uls/complete/l_ship.zip'
const args = process.argv.slice(2)
const opt = (n) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined }
const DIR = opt('dir') ? path.resolve(opt('dir')) : path.join(path.dirname(fileURLToPath(import.meta.url)), 'bake-ais', 'build', 'registries')
const FCC = path.join(DIR, 'l_ship')
const only = opt('names') ? new Set(opt('names').split(',').map((x) => normName(x.trim())).filter(Boolean)) : null

if (args.includes('--fetch')) {
  await mkdir(DIR, { recursive: true })
  const zip = path.join(DIR, 'l_ship.zip')
  const res = await fetch(URL_ZIP)
  if (!res.ok) throw new Error(`FCC download HTTP ${res.status}`)
  await writeFile(zip, Buffer.from(await res.arrayBuffer()))
  execFileSync('unzip', ['-o', '-q', zip, '-d', FCC])
}
if (!existsSync(path.join(FCC, 'SH.dat'))) throw new Error(`no FCC file in ${FCC} (run with --fetch)`)

const { stamp, list } = await parseFccLookup(FCC, { only })
const names = only ? ` (names: ${[...only].join(', ')})` : ''

if (opt('out')) {
  const out = path.resolve(opt('out'))
  const gz = gzipSync(JSON.stringify({ stamp, names: only ? [...only] : null, rows: list }))
  await writeFile(out, gz)
  console.log(`FCC file ${stamp}: ${list.length} licences with an MMSI${names} → ${out} (${(gz.length / 1e6).toFixed(1)} MB)`)
  process.exit(0)
}

const { shipsPool, DEFAULT_SCHEMA, schemaIdent } = await import('../../lib/ships/db.js')
const S = schemaIdent(opt('schema') || DEFAULT_SCHEMA)
const host = new URL(process.env.SHIPS_DATABASE_URL).host.split('.')[0]
console.log(`FCC file ${stamp}: ${list.length} licences with an MMSI${names} → ${S}.fcc_ship_lookup on ${host}`)
if (args.includes('--dry-run')) process.exit(0)

const pool = shipsPool()
try {
  const res = await applyFccLookup(pool, S, { stamp, list, only, force: args.includes('--force'), allowShrink: args.includes('--allow-shrink'),
    onStaged: (n, of) => { if (!only) process.stdout.write(`\r  staged ${n} / ${of}`) } })
  if (res.unchanged) console.log(`unchanged: FCC file ${stamp} is already loaded; nothing written`)
  else console.log(`\ndone: ${res.written} added or changed, ${res.deleted} removed; table ${res.before} → ${res.after} licences`)
} catch (e) {
  if (e.code !== 'GATE') throw e
  console.error(e.message)
  process.exitCode = 3
} finally {
  await pool.end()
}
