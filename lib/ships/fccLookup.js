/**
 * ships.fcc_ship_lookup (migration 038): read the FCC ULS weekly ship-licence file into lookup rows, and apply rows to
 * the table. Shared by scripts/ships/import-fcc-lookup.mjs (a person, dev or prod.sh) and api/cron/ships-fcc-lookup.js
 * (the weekly refresh, .github/workflows/ships-fcc-weekly.yml).
 *
 * Only licences that carry an MMSI (~169k). Licensee names only for organisations (lib/ships/registry.js partyPrivacy);
 * a person's name is never read into a row, so it is never stored or staged.
 *
 * A load never empties the table: the rows go into a temp table, then one transaction upserts only the rows that differ
 * and deletes licences no longer in the file (readers see the old rows until it commits; a normal week writes a few
 * hundred rows, not 169k). dataset_version = the file in which a row last changed; the table COMMENT names the file last
 * loaded, and a full load of that same file again is skipped. Gate: a full file with under 90% of the table's rows is
 * refused (error code 'GATE').
 */
import { createReadStream } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createInterface } from 'node:readline'
import path from 'node:path'
import { withTx } from './db.js'
import { normName } from './normalize.js'
import { partyPrivacy } from './registry.js'
import { splitLine, SH_FIELDS as SH, LICENSE_STATUS } from './fccUls.js'

export const FCC_LOOKUP_COLS = ['callsign', 'ship_name', 'name_norm', 'mmsi', 'length_m', 'status', 'service', 'licensee_org', 'licensee_place']
const COLS = FCC_LOOKUP_COLS
const safeStamp = (s) => String(s).replace(/[^\w :.+-]/g, '')

async function* lines(f) { for await (const l of createInterface({ input: createReadStream(f), crlfDelay: Infinity })) yield l }

/** dir = the unzipped l_ship folder (SH.dat, HD.dat, EN.dat, counts). only = a Set of normalised names, or null for all. */
export async function parseFccLookup(dir, { only = null } = {}) {
  const stamp = (await readFile(path.join(dir, 'counts'), 'utf8').catch(() => '')).match(/File Creation Date: (.+)/)?.[1]?.trim() || 'unknown'
  const rows = new Map()
  for await (const l of lines(path.join(dir, 'SH.dat'))) {
    if (!l.startsWith('SH|')) continue
    const f = splitLine(l)
    const mmsi = (f[SH.station_number] || '').trim()
    const name = (f[SH.ship_name] || '').trim()
    if (!/^\d{9}$/.test(mmsi) || !name) continue
    const norm = normName(name)
    if (only && !only.has(norm)) continue
    rows.set(f[1], { usi: f[1], callsign: f[SH.callsign] || null, ship_name: name, name_norm: norm, mmsi,
      length_m: Number(f[SH.ship_length]) > 0 ? Number(f[SH.ship_length]) : null, status: null, service: null, licensee_org: null, licensee_place: null })
  }
  for await (const l of lines(path.join(dir, 'HD.dat'))) {
    const r = rows.get(l.split('|', 3)[1]); if (!r) continue
    const f = splitLine(l); r.status = LICENSE_STATUS[f[5]] || f[5] || null; r.service = f[6] || null
  }
  for await (const l of lines(path.join(dir, 'EN.dat'))) {
    const r = rows.get(l.split('|', 3)[1]); if (!r) continue
    const f = splitLine(l)
    if (partyPrivacy({ applicantType: f[23], recreational: false }).storeName && f[7]) { r.licensee_org = f[7]; r.licensee_place = [f[16], f[17]].filter(Boolean).join(' ') || null }
  }
  return { stamp, list: [...rows.values()] }
}

/** The stamp of the file last loaded whole (from the table COMMENT), or '' when none. */
export async function loadedFccStamp(q, S) {
  const d = (await q.query(`SELECT obj_description(to_regclass($1), 'pg_class') AS d`, [`${S}.fcc_ship_lookup`])).rows[0].d || ''
  return d.match(/File Creation Date: ([^;]+);/)?.[1] || ''
}

/**
 * Apply rows to S.fcc_ship_lookup. only = a Set of normalised names (a partial load: touches just those names and never
 * stamps the table), or null for a whole file.
 * → { unchanged: true } when that whole file is already loaded, else { before, written, deleted, after }.
 * Throws an Error with code 'GATE' when a whole file has under 90% of the table's rows (nothing changed).
 */
export async function applyFccLookup(pool, S, { stamp, list, only = null, force = false, allowShrink = false, onStaged = () => {} }) {
  if (!only && stamp !== 'unknown' && !force && (await loadedFccStamp(pool, S)) === safeStamp(stamp)) return { unchanged: true }
  const res = await withTx(pool, async (c) => {
    const [{ n: before }] = (await c.query(`SELECT count(*)::int AS n FROM ${S}.fcc_ship_lookup`)).rows
    if (!only && before > 0 && list.length < before * 0.9 && !allowShrink) {
      const e = new Error(`gate: the FCC file has ${list.length} licences with an MMSI, the table ${before} (under 90%); nothing changed (--allow-shrink to load it anyway)`)
      e.code = 'GATE'; throw e
    }
    // Stage the file, then change only what differs; readers keep seeing the old rows until COMMIT.
    await c.query(`CREATE TEMP TABLE fcc_new (LIKE ${S}.fcc_ship_lookup INCLUDING DEFAULTS) ON COMMIT DROP`)
    for (let i = 0; i < list.length; i += 2000) {
      await c.query(`INSERT INTO fcc_new (usi, ${COLS.join(', ')}, dataset_version)
        SELECT r.usi, ${COLS.map((k) => `r.${k}`).join(', ')}, $2
          FROM jsonb_to_recordset($1::jsonb) AS r(usi text, callsign text, ship_name text, name_norm text, mmsi text, length_m numeric,
               status text, service text, licensee_org text, licensee_place text)`,
      [JSON.stringify(list.slice(i, i + 2000)), stamp])
      onStaged(Math.min(i + 2000, list.length), list.length)
    }
    const up = await c.query(`INSERT INTO ${S}.fcc_ship_lookup AS t (usi, ${COLS.join(', ')}, dataset_version)
        SELECT usi, ${COLS.join(', ')}, dataset_version FROM fcc_new
        ON CONFLICT (usi) DO UPDATE SET ${COLS.map((k) => `${k} = EXCLUDED.${k}`).join(', ')}, dataset_version = EXCLUDED.dataset_version, loaded_at = now()
        WHERE (${COLS.map((k) => `t.${k}`).join(', ')}) IS DISTINCT FROM (${COLS.map((k) => `EXCLUDED.${k}`).join(', ')})`)
    // A names-only load drops just the licences under those names that the file no longer has.
    const del = await c.query(`DELETE FROM ${S}.fcc_ship_lookup t WHERE ${only ? 't.name_norm = ANY($1) AND ' : ''}
        NOT EXISTS (SELECT 1 FROM fcc_new n WHERE n.usi = t.usi)`, only ? [[...only]] : [])
    if (!only) await c.query(`COMMENT ON TABLE ${S}.fcc_ship_lookup IS 'FCC ULS l_ship, File Creation Date: ${safeStamp(stamp)}; loaded ${new Date().toISOString()}'`)
    return { before, written: up.rowCount, deleted: del.rowCount }
  })
  const [{ n }] = (await pool.query(`SELECT count(*)::int AS n FROM ${S}.fcc_ship_lookup`)).rows
  return { ...res, after: n }
}
