// Scratch: read-only queries against the DB in SHIPS_DATABASE_URL (dev on localhost). Not committed (cache/ is gitignored).
import { shipsPool, DEFAULT_SCHEMA as S } from '../../lib/ships/db.js'
const pool = shipsPool(); pool.on('connect', (c) => { c.query('SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY') })
const q = async (t, p) => (await pool.query(t, p)).rows
try {
  for (const s of process.argv.slice(2)) {
    const t0 = Date.now(); console.log('>>', s.slice(0, 140)); console.table(await q(s.replaceAll('$S', S))); console.log((Date.now() - t0) + 'ms')
  }
} finally { await pool.end() }
