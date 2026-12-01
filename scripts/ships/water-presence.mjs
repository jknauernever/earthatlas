#!/usr/bin/env node
/**
 * Ships in the water, step 2 of 2 (lib/ships/waterPresence.js; Josh 2026-12-01): the day runs of
 * scripts/ships/bake-ais/water_presence.py --export (runs.csv + meta.json) → pieces → one month in <schema>.water_presence.
 *
 *   node --env-file=.env.local scripts/ships/water-presence.mjs import --month YYYY-MM [--schema <name>] [--dry-run] [--dir <folder>]
 *       → the DEV database (.env.local). --dry-run prints the totals and stores nothing.
 *   node scripts/ships/water-presence.mjs import --post https://earthatlas.org/api/ships --month YYYY-MM [--dry-run]
 *       → op=importAisMonth (CRON_SECRET bearer; the ships-noaa-month workflow). No database connection is opened. A month is
 *         sent in parts (a request body is capped at 4.5 MB); the month counts only once its last part has landed.
 */
import { createReadStream } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createInterface } from 'node:readline'
import path from 'node:path'
import { WATER_BAKE_VERSION, WATER_RULE, WATER_PRESENCE_SOURCE, pieceSplitter, storeWaterPresence } from '../../lib/ships/waterPresence.js'

const args = process.argv.slice(2)
const cmd = args[0]
const opt = (n) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined }
const DIR = opt('dir') || 'scripts/ships/bake-ais/cache/water-presence'
const dry = args.includes('--dry-run')
const post = opt('post'), month = opt('month')
const PART_ROWS = 8000   // ~1.5 MB of JSON per request

if (cmd !== 'import' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month || '')) {
  console.error('usage: water-presence.mjs import --month YYYY-MM [--post URL] [--schema s] [--dry-run] [--dir folder]')
  process.exit(2)
}

const meta = JSON.parse(await readFile(path.join(DIR, 'meta.json'), 'utf8'))
if (meta.bake_version !== WATER_BAKE_VERSION) throw new Error(`bake version mismatch: meta ${meta.bake_version}, code ${WATER_BAKE_VERSION}`)
if (meta.rule.gapSeconds !== WATER_RULE.gapMinutes * 60 || meta.rule.sogKn !== WATER_RULE.sogKn || String(meta.rule.aisTypes) !== String(WATER_RULE.aisTypes)) {
  throw new Error(`the bake's rule ${JSON.stringify(meta.rule)} is not the code's ${JSON.stringify(WATER_RULE)}`)
}

const pieces = []
const split = pieceSplitter((p) => { if (p.day.slice(0, 7) === month) pieces.push(p) })
const rl = createInterface({ input: createReadStream(path.join(DIR, 'runs.csv')), crlfDelay: Infinity })
let header = null, n = 0
for await (const line of rl) {
  if (!header) { header = line.split(','); continue }
  const f = parseCsvLine(line)
  const r = Object.fromEntries(header.map((h, i) => [h, f[i]]))
  split.push(r.mmsi, { side: r.side, t0: Date.parse(r.t0), t1: Date.parse(r.t1), n: Number(r.n), stopped_s: Number(r.stopped_s) },
    { name: r.name || null, imo: r.imo || null, type: r.type === '' ? null : Number(r.type), length: r.length === '' ? null : Number(r.length) })
  n++
}
split.end()
const hours = (k) => Math.round(pieces.reduce((s, p) => s + p[k], 0) / 3600)
const complete = !!meta.months.find((m) => m.month === month)?.complete
console.log(`${month}: ${n.toLocaleString()} runs → ${pieces.length.toLocaleString()} pieces of ${new Set(pieces.map((p) => p.mmsi)).size.toLocaleString()} MMSIs; `
  + `${hours('observed_s').toLocaleString()} ship-hours (${hours('stopped_s').toLocaleString()} stopped); month complete: ${complete}`)
for (const side of ['US', 'CA']) {
  const s = pieces.filter((p) => p.side === side)
  console.log(`  ${side}: ${s.length.toLocaleString()} pieces, ${new Set(s.map((p) => p.mmsi)).size.toLocaleString()} MMSIs, ${Math.round(s.reduce((a, p) => a + p.observed_s, 0) / 3600).toLocaleString()} h`)
}
const bake = { rule: WATER_RULE, input: meta.input, days: meta.days.filter((d) => d.startsWith(month)), months: meta.months.filter((m) => m.month === month), runs: n, baked_at: meta.baked_at }

if (dry) { for (const p of pieces.slice(0, 5)) console.log(JSON.stringify(p)) } else if (post) {
  const parts = Math.max(1, Math.ceil(pieces.length / PART_ROWS))
  for (let part = 0; part < parts; part++) {
    const rows = pieces.slice(part * PART_ROWS, (part + 1) * PART_ROWS)
    const r = await fetch(`${post}?op=importAisMonth`, { method: 'POST', body: JSON.stringify({ kind: 'water', month, version: WATER_BAKE_VERSION, bake, rows, part, parts }),
      headers: { authorization: `Bearer ${process.env.CRON_SECRET}`, 'content-type': 'application/json', 'user-agent': 'earthatlas-bake/1.0' } })
    const t = await r.text()
    if (!r.ok) throw new Error(`importAisMonth part ${part + 1}/${parts}: HTTP ${r.status} ${t.slice(0, 300)}`)
    console.log(`posted part ${part + 1}/${parts}: ${t.slice(0, 200)}`)
  }
} else {
  const { shipsPool, DEFAULT_SCHEMA, withTx } = await import('../../lib/ships/db.js')
  const { startRun, finishRun, upsertSource } = await import('../../lib/ships/store.js')
  const schema = opt('schema') || DEFAULT_SCHEMA
  const pool = shipsPool()
  try {
    console.log(`→ schema "${schema}" on ${new URL(process.env.SHIPS_DATABASE_URL).host}`)
    await withTx(pool, async (c) => {
      await upsertSource(c, schema, WATER_PRESENCE_SOURCE)
      const runId = await startRun(c, schema, WATER_PRESENCE_SOURCE.id, { bake_version: WATER_BAKE_VERSION, month })
      const r = await storeWaterPresence(c, schema, { pieces, bake, runId, months: [month] })
      await finishRun(c, schema, runId, { status: 'succeeded', stats: { runs: n, pieces: pieces.length, month }, datasetVersion: WATER_BAKE_VERSION })
      console.log(`stored ${r.pieces} pieces; counted months: ${r.complete.join(', ') || 'none (month incomplete)'}; record ${r.recordId}`)
    })
  } finally { await pool.end() }
}

/** runs.csv is written by DuckDB COPY (RFC 4180 quoting). */
function parseCsvLine(s) {
  const out = []
  let i = 0
  while (i <= s.length) {
    if (s[i] === '"') {
      let v = '', j = i + 1
      for (;;) {
        if (s[j] === '"' && s[j + 1] === '"') { v += '"'; j += 2 } else if (s[j] === '"') { j++; break } else if (j >= s.length) break; else v += s[j++]
      }
      out.push(v); i = j + 1
    } else {
      const j = s.indexOf(',', i)
      if (j < 0) { out.push(s.slice(i)); break }
      out.push(s.slice(i, j)); i = j + 1
    }
  }
  return out
}
