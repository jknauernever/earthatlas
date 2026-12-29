/**
 * /inmotion Flooding: fetch the last published files, and publish new ones. Runs in .github/workflows/floods-bake.yml.
 *
 *   node scripts/bake-floods/publish.mjs pull              last published week + river list → FLOODS_DIR
 *   node scripts/bake-floods/publish.mjs week  [--dry-run]  floods.json → Blob
 *   node scripts/bake-floods/publish.mjs shapes [--dry-run] new river pictures, then the list that names them → Blob
 *
 * Needs FLOODS_DIR. Uploads also need FLOODS_TOKEN_URL + CRON_SECRET: api/cron/floods-upload-token.js hands out one short-lived
 * pass per file, so this never holds the Blob write token. The gates below refuse on purpose; there is no way to force them.
 */
import fs from 'node:fs'
import path from 'node:path'
import { put } from '@vercel/blob/client'

const BLOB = 'https://fxj3imydg9misw9w.public.blob.vercel-storage.com/systems'
const [cmd, ...rest] = process.argv.slice(2), dryRun = rest.includes('--dry-run') || process.env.DRY_RUN === 'true'
const DIR = process.env.FLOODS_DIR
if (!DIR) throw new Error('FLOODS_DIR is not set')
const at = (f) => path.join(DIR, f)
const read = (f) => (fs.existsSync(at(f)) ? JSON.parse(fs.readFileSync(at(f), 'utf8')) : null)
const refuse = (why) => { console.error(`GATE REFUSED: ${why}. Nothing was published; the site keeps the last good file.`); process.exit(1) }

async function retry(what, fn) {
  for (let i = 0; ; i++) {
    try { return await fn() } catch (e) { if (i >= 3 || e.final) throw new Error(`${what}: ${e.message}`); await new Promise((ok) => setTimeout(ok, 2000 * 2 ** i)) }
  }
}

async function pull() {
  fs.mkdirSync(at('flood-shapes'), { recursive: true })
  for (const f of ['floods.json', 'flood-shapes.json']) {
    // Only "not there" means a first run. Any other trouble must stop here: carrying on without the river list would publish a
    // new list that has lost every river.
    const j = await retry(`last published ${f}`, async () => {
      const r = await fetch(`${BLOB}/${f}?t=${Date.now()}`, { signal: AbortSignal.timeout(30000) })
      if (r.status === 404) return null
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      return r.json()
    })
    if (j) { fs.writeFileSync(at(f), JSON.stringify(j)); fs.writeFileSync(at(`last-${f}`), JSON.stringify(j)) }
    console.log(j ? `${f}: published ${new Date(j.fetched_ms).toISOString()}, ${(j.gauges || j.zones).length} rivers` : `${f}: none published yet`)
  }
}

async function upload(f, contentType) {
  const body = fs.readFileSync(at(f)), pathname = `systems/${f}`
  if (dryRun) { console.log(`dry run: would upload ${pathname} (${(body.length / 1024).toFixed(0)} KB)`); return }
  const { FLOODS_TOKEN_URL: url, CRON_SECRET: secret } = process.env
  if (!url || !secret) throw new Error('need FLOODS_TOKEN_URL + CRON_SECRET')
  await retry(`upload ${pathname}`, async () => {
    const r = await fetch(url, { method: 'POST', headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' }, body: JSON.stringify({ pathname }), signal: AbortSignal.timeout(30000) })
    if (!r.ok) throw Object.assign(new Error(`upload pass: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`), { final: r.status < 500 })
    await put(pathname, body, { access: 'public', token: (await r.json()).token, contentType }) // the pass itself carries overwrite and cache time
  })
}

async function week() {
  const now = read('floods.json'), last = read('last-floods.json')
  if (now?.kind !== 'floods' || !now.gauges?.length) refuse('the new week has no gauges')
  if (Date.now() - now.fetched_ms > 36e5) refuse('the new week is over an hour old')
  if (now.gauges.some((g) => g.v.length !== now.hours)) refuse('a gauge has the wrong number of hours')
  // Rivers leave the list slowly, as their flood passes out of the 7 days. A sudden drop means a source answered short.
  if (last && now.fetched_ms - last.fetched_ms < 6 * 36e5) {
    if (now.gauges.length < last.gauges.length * 0.6) refuse(`only ${now.gauges.length} gauges, down from ${last.gauges.length}`)
    if (last.warnings.length > 20 && now.warnings.length < last.warnings.length * 0.5) refuse(`only ${now.warnings.length} warning areas, down from ${last.warnings.length}`)
  }
  await upload('floods.json', 'application/json')
  console.log(`${dryRun ? 'checked' : 'published'} floods.json: ${now.gauges.length} gauges, ${now.warnings.length} warning areas`)
}

async function shapes() {
  const now = read('flood-shapes.json'), last = read('last-flood-shapes.json')
  if (!now) { console.log('no river list yet: nothing to publish'); return }
  const had = new Set((last?.zones || []).map((z) => z.id)), ids = new Set(now.zones.map((z) => z.id))
  const lost = [...had].filter((id) => !ids.has(id))
  if (lost.length) refuse(`the new list has lost ${lost.length} rivers (${lost.slice(0, 5)})`)
  const fresh = now.zones.filter((z) => !had.has(z.id))
  if (!fresh.length && Object.keys(now.refused || {}).length === Object.keys(last?.refused || {}).length) { console.log('no new rivers'); return }
  for (const z of fresh) for (const e of ['png', 'json']) if (!fs.existsSync(at(`flood-shapes/${z.id}.${e}`))) refuse(`${z.id}.${e} is missing`)
  for (const z of fresh) { await upload(`flood-shapes/${z.id}.png`, 'image/png'); await upload(`flood-shapes/${z.id}.json`, 'application/json') }
  await upload('flood-shapes.json', 'application/json') // last: nobody asks for a river before the list names it
  console.log(`${dryRun ? 'checked' : 'published'} ${fresh.length} new rivers; ${now.zones.length} in the list`)
}

const run = { pull, week, shapes }[cmd]
if (!run) throw new Error('say pull, week or shapes')
await run()
