/**
 * Keeps the live AIS recorders (scripts/ships/aisstream/recorder.mjs on Fly.io) running without a person.
 *
 * There are two: the PRIMARY (app earthatlas-aisstream) publishes the site's live snapshot; the STANDBY
 * (earthatlas-aisstream-b) records the same feeds on another machine and publishes the snapshot only while the primary
 * is silent. Each writes a small heartbeat to Blob every minute. Every 5 minutes this cron reads the snapshot and both
 * heartbeats and, for each recorder,
 *
 *   1. restarts its Fly machine when its heartbeat is 10+ minutes old (again every 15 minutes while it stays old);
 *   2. sends a phone alert (Pushover): high priority, repeated every 30 minutes, when the SITE's snapshot is stale (no
 *      recorder is publishing: data is being lost); normal priority, from 30 minutes and repeated every 12 hours, when one
 *      recorder is down and the other is covering; and one when recording resumes after an outage it alerted about. A
 *      restart by itself says nothing (2026-12-30: aisstream.io shut down, both recorders restarted every 10 minutes, and
 *      every restart sent an alert);
 *   3. sends a phone alert when a recorder's disk is 70 %+ full (every 6 hours while it stays so);
 *   4. hands the outage to Claude when the restart has not brought it back after 20 minutes (again every 3 hours), or, while
 *      the other recorder is covering, after an hour (again every 12 hours):
 *      it starts .github/workflows/recorder-triage.yml, where Claude reads the machine's state and logs through
 *      ?op=status below, writes the cause and the fix on the data-alert issue, may ask for a restart, and sends the
 *      diagnosis to the phone through ?op=notify. The Fly tokens never leave Vercel (the repo is public).
 *
 * Why: on 2026-11-25 the only recorder's volume filled up and it stopped for 3.5 days. One GitHub issue email was the
 * only signal, and nothing could act without Josh at a laptop. aisstream.io keeps no history, so those days are gone.
 *
 * It keeps no state: what to do is worked out from how old each heartbeat is, so a missed run costs nothing.
 * A standby that has never written a heartbeat (not set up yet) is left out entirely.
 * data-watchdog.yml still opens its data-alert issue after 20 minutes; this is the fast path.
 *
 * GET /api/cron/aisstream-guard[?dry=1][&test=1] — CRON_SECRET-guarded (Vercel cron, vercel.json).
 *   dry=1   report what it would do; restart nothing, send nothing.
 *   test=1  send one test phone alert (to check the Pushover setup), nothing else.
 *   op=status            read-only: snapshot age and, per recorder, heartbeat, Fly machines with recent events, volumes, last log lines.
 *   op=restart   (POST)  &recorder=primary|standby (default primary): start its stopped machines / restart running ones.
 *                        The only change this endpoint can make on Fly.
 *   op=notify    (POST)  JSON { title, message }: one phone alert (the triage's diagnosis).
 * Env (server only): FLY_API_TOKEN and FLY_API_TOKEN_B (a deploy token for each app: `fly tokens create deploy -a <app>`),
 *   PUSHOVER_APP_TOKEN + PUSHOVER_USER_KEY, GH_DISPATCH_TOKEN (the one api/cron/gh-dispatch.js uses; starts the triage).
 *   Each part works without the others; a missing one is reported, not an error.
 *   A changed env value needs a real deployment: a dashboard Redeploy of the live commit is canceled by scripts/vercel-ignore-build.sh.
 */
const BLOB = 'https://fxj3imydg9misw9w.public.blob.vercel-storage.com'
const LIVE = `${BLOB}/ships/live/salish-v6.json`
export const RECORDERS = [
  { key: 'primary', app: 'earthatlas-aisstream', heartbeat: `${BLOB}/ships/live/recorder-a.json`, tokenEnv: 'FLY_API_TOKEN' },
  { key: 'standby', app: 'earthatlas-aisstream-b', heartbeat: `${BLOB}/ships/live/recorder-b.json`, tokenEnv: 'FLY_API_TOKEN_B' },
]
const FLY_API = 'https://api.machines.dev/v1'
const EVERY_MIN = 5            // the cron's own interval: each "every N minutes" rule below fires in one 5-minute window
const STALE_MIN = 10           // heartbeat this old = not recording
const RESTART_EVERY_MIN = 15
const ALERT_EVERY_MIN = 30     // the site has no live data
const COVERED_FROM_MIN = 30           // one recorder down, the other covering: the automatic restarts get a chance first
const COVERED_ALERT_EVERY_MIN = 720
const COVERED_TRIAGE_FROM_MIN = 60
const DISK_ALERT_PCT = 70
const DISK_ALERT_EVERY_MIN = 360
const TRIAGE_FROM_MIN = 20     // the restart at 10 minutes has had time to work
const TRIAGE_EVERY_MIN = 180
const REPO = 'jknauernever/earthatlas'
const TRIAGE_WORKFLOW = 'recorder-triage.yml'
const ISSUES = 'https://github.com/jknauernever/earthatlas/issues?q=is%3Aissue+is%3Aopen+label%3Adata-alert'

/** True in exactly one cron run per `every` minutes, counted from `from` minutes (no stored state needed). */
export const due = (minutes, from, every) => minutes >= from && (minutes - from) % every < EVERY_MIN
const minutesSince = (iso, nowMs) => { const t = Date.parse(iso); return Number.isFinite(t) ? Math.floor((nowMs - t) / 60000) : null }
const NAME = { primary: 'main', standby: 'backup' }   // what Josh reads; primary / standby stay the internal keys
const span = (m) => (m < 120 ? `${m} minutes` : `${(m / 60).toFixed(1)} hours`)

/**
 * What to do, given the site's snapshot, each recorder's heartbeat (null = none exists) and the time. Pure, so it can be
 * tested without Fly or Pushover. Returns { siteStaleMin, recorders: { primary: { staleMin, down, restart, triage }, standby?: … }, alerts }.
 */
export function decide({ live, primary, standby }, nowMs) {
  const alerts = []
  const siteStaleMin = minutesSince(live?.generated, nowMs)
  const siteDown = siteStaleMin == null || siteStaleMin >= STALE_MIN
  // The primary's last sign of life: its heartbeat; before heartbeats existed (or if it has none), the snapshot it wrote,
  // or, when the standby wrote the snapshot, the time the standby last saw the primary.
  const primarySeen = primary?.generated || (live?.recorder === 'standby' ? live.primarySeenAt : live?.generated) || null
  const state = { primary: { hb: primary || (live?.recorder !== 'standby' ? live : null), staleMin: minutesSince(primarySeen, nowMs) } }
  if (standby) state.standby = { hb: standby, staleMin: minutesSince(standby.generated, nowMs) }

  for (const [key, r] of Object.entries(state)) {
    // No readable time at all counts as down from "now": restart, and alert through the site rule below if it applies.
    r.down = r.staleMin == null || r.staleMin >= STALE_MIN
    const m = r.staleMin ?? STALE_MIN
    r.restart = r.down && due(m, STALE_MIN, RESTART_EVERY_MIN)
    r.triage = r.down && (siteDown ? due(m, TRIAGE_FROM_MIN, TRIAGE_EVERY_MIN) : due(m, COVERED_TRIAGE_FROM_MIN, COVERED_ALERT_EVERY_MIN))
    const other = key === 'primary' ? 'standby' : 'primary'
    if (r.down && !siteDown && due(m, COVERED_FROM_MIN, COVERED_ALERT_EVERY_MIN)) {
      alerts.push({ kind: 'covered', recorder: key, title: `Site is fine: ${NAME[key]} ship recorder is down`,
        message: `Nothing to do yet. The ${NAME[key]} recorder has been silent for ${span(m)}; the ${NAME[other]} one is recording, so the live map is current and nothing is being lost. Automatic restarts are being tried.` })
    }
    if (!r.down) {
      const upMin = minutesSince(r.hb?.startedAt, nowMs)
      const gap = r.hb?.resumedAfterMin
      // Worth saying only if its silence was alerted: 30+ minutes with cover, or 10+ when the other recorder was out too.
      const o = state[other]?.hb, otherOut = !o || (o.resumedAfterMin >= STALE_MIN && minutesSince(o.startedAt, nowMs) <= gap + STALE_MIN)
      const told = gap >= COVERED_FROM_MIN || (gap >= STALE_MIN && otherOut)
      if (told && upMin != null && upMin >= 0 && upMin < EVERY_MIN) alerts.push({ kind: 'up', recorder: key, title: `Fixed: ${NAME[key]} ship recorder is recording again`, message: `Nothing to do. It was silent for ${span(gap)}.` })
      const pct = r.hb?.disk?.usedPct
      if (pct >= DISK_ALERT_PCT && due(Math.floor(nowMs / 60000) % 1440, 0, DISK_ALERT_EVERY_MIN)) {
        alerts.push({ kind: 'disk', recorder: key, title: `Ship recorder disk ${pct}% full (${NAME[key]})`, message: `${r.hb.disk.freeMb} MB free of ${r.hb.disk.totalMb} MB on the ${NAME[key]} recorder. It deletes old uploaded days on its own at 85%; if this keeps rising, grow the volume (fly volumes extend).` })
      }
    }
  }
  if (siteDown && due(siteStaleMin ?? STALE_MIN, STALE_MIN, ALERT_EVERY_MIN)) {
    alerts.unshift({ kind: 'down', title: 'Live ship data is DOWN', message: siteStaleMin == null ? 'The live snapshot has no readable time.'
      : `No live ship data for ${span(siteStaleMin)} (last snapshot ${live.generated}). ${state.standby ? 'Neither recorder is publishing. ' : ''}Every minute down is lost for good. Automatic restart ${Object.values(state).some((r) => r.restart) ? 'is being tried now' : 'has been tried'}.` })
  }
  for (const r of Object.values(state)) delete r.hb
  return { siteStaleMin, recorders: state, alerts }
}

// Fly's macaroon tokens (fm2_…) go in as "FlyV1 fm2_…": `fly tokens create` prints them with that prefix already. The logs
// API accepts only that form (checked 2026-11-29: "Bearer fm2_…" is 401 there, though the Machines API takes both).
const flyAuth = (t) => { t = t.trim(); return /^FlyV1\s/.test(t) ? t : /^fm\d_/.test(t) ? `FlyV1 ${t}` : `Bearer ${t}` }
async function fly(rec, token, method, path) {
  const r = await fetch(`${FLY_API}/apps/${rec.app}${path}`, { method, headers: { authorization: flyAuth(token), 'content-type': 'application/json' }, signal: AbortSignal.timeout(20000) })
  const text = await r.text()
  if (!r.ok) throw new Error(`Fly ${method} ${rec.app}${path}: ${r.status} ${text.slice(0, 200)}`)
  try { return JSON.parse(text) } catch { return {} }
}
/** Start every stopped machine and restart every running one. Returns [{ id, was, did }]. */
async function restartRecorder(rec, token, dry) {
  const machines = await fly(rec, token, 'GET', '/machines')
  const out = []
  for (const m of machines) {
    const did = ['stopped', 'suspended', 'created'].includes(m.state) ? 'start' : m.state === 'started' ? 'restart' : null
    if (did && !dry) await fly(rec, token, 'POST', `/machines/${m.id}/${did}`)
    out.push({ id: m.id, was: m.state, did: did ? (dry ? `would ${did}` : did) : 'left alone' })
  }
  return out
}
async function tryRestart(rec, dry) {
  const token = process.env[rec.tokenEnv]
  if (!token) return `not tried: ${rec.tokenEnv} not set`
  try { return await restartRecorder(rec, token, dry) } catch (e) { return `failed: ${e.message}` }
}
const restartText = (r) => (typeof r === 'string' ? r : r.map((m) => `${m.was} → ${m.did}`).join(', '))

/** Read-only picture of one recorder for the triage: machines with recent events, volumes, last log lines. No secrets in it. */
async function flyStatus(rec) {
  const token = process.env[rec.tokenEnv]
  const out = { app: rec.app, machines: [], volumes: [], logs: [], errors: [] }
  if (!token) { out.errors.push(`${rec.tokenEnv} not set`); return out }
  try {
    for (const m of await fly(rec, token, 'GET', '/machines')) {
      out.machines.push({ id: m.id, name: m.name, state: m.state, region: m.region, updated_at: m.updated_at, image: m.image_ref?.tag || null,
        guest: m.config?.guest ? { cpus: m.config.guest.cpus, memory_mb: m.config.guest.memory_mb } : null, restart: m.config?.restart || null,
        mounts: (m.config?.mounts || []).map((v) => ({ volume: v.volume, path: v.path, size_gb: v.size_gb })),
        events: (m.events || []).slice(0, 20).map((e) => ({ at: new Date(e.timestamp).toISOString(), type: e.type, status: e.status, source: e.source,
          exit: e.request?.exit_event ? { exit_code: e.request.exit_event.exit_code, oom_killed: e.request.exit_event.oom_killed, requested_stop: e.request.exit_event.requested_stop } : undefined })) })
    }
  } catch (e) { out.errors.push(e.message) }
  try { out.volumes = (await fly(rec, token, 'GET', '/volumes')).map((v) => ({ id: v.id, name: v.name, state: v.state, size_gb: v.size_gb, attached_machine_id: v.attached_machine_id })) } catch (e) { out.errors.push(e.message) }
  try {
    // The app's log stream (what `fly logs` reads). Newest 150 lines, each cut to 300 characters.
    const r = await fetch(`https://api.fly.io/api/v1/apps/${rec.app}/logs`, { headers: { authorization: flyAuth(token) }, signal: AbortSignal.timeout(20000) })
    if (!r.ok) throw new Error(`Fly logs: ${r.status} ${(await r.text()).slice(0, 200)}`)
    const j = await r.json()
    out.logs = (j.data || []).slice(-150).map((l) => `${l.attributes?.timestamp || ''} ${String(l.attributes?.message || '').slice(0, 300)}`)
  } catch (e) { out.errors.push(e.message) }
  return out
}

async function dispatchTriage(recorder, staleMin) {
  const token = process.env.GH_DISPATCH_TOKEN
  if (!token) return 'not started: GH_DISPATCH_TOKEN not set'
  const r = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/${TRIAGE_WORKFLOW}/dispatches`, {
    method: 'POST', signal: AbortSignal.timeout(15000),
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'earthatlas-cron' },
    body: JSON.stringify({ ref: 'main', inputs: { recorder, stale_min: String(staleMin ?? '') } }),
  })
  return r.status === 204 ? 'started' : `not started: GitHub ${r.status} ${(await r.text()).slice(0, 160)}`
}

/** A JSON file on Blob. `missing: true` when it does not exist (a standby that was never set up); throws when it can't be read. */
async function readJson(url) {
  const r = await fetch(`${url}?t=${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout(20000) })
  if (r.status === 404) return { missing: true }
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  return r.json()
}
async function readAll() {
  const [live, a, b] = await Promise.all([readJson(LIVE), readJson(RECORDERS[0].heartbeat), readJson(RECORDERS[1].heartbeat)])
  if (live.missing) throw new Error('live snapshot missing')
  return { live, primary: a.missing ? null : a, standby: b.missing ? null : b }
}
const brief = (h) => h && { recorder: h.recorder, generated: h.generated, startedAt: h.startedAt || null, disk: h.disk || null, sources: h.sources || null, covering: h.covering, primarySeenAt: h.primarySeenAt }

async function push(a) {
  const token = process.env.PUSHOVER_APP_TOKEN, user = process.env.PUSHOVER_USER_KEY
  if (!token || !user) return 'not sent: PUSHOVER_APP_TOKEN / PUSHOVER_USER_KEY not set'
  const body = new URLSearchParams({ token, user, title: a.title, message: a.message, priority: a.kind === 'down' ? '1' : '0', url: ISSUES, url_title: 'Open data alerts' })
  const r = await fetch('https://api.pushover.net/1/messages.json', { method: 'POST', body, signal: AbortSignal.timeout(15000) })
  return r.ok ? 'sent' : `not sent: Pushover ${r.status} ${(await r.text()).slice(0, 160)}`
}

export default async function handler(req, res) {
  const secret = process.env.CRON_SECRET
  const auth = req.headers['authorization'] || req.headers['Authorization']
  if (!secret || auth !== `Bearer ${secret}`) return res.status(401).json({ error: 'unauthorized' })
  const dry = req.query?.dry === '1'

  if (req.query?.test === '1') {
    return res.status(200).json({ ok: true, test: await push({ kind: 'up', title: 'EarthAtlas test alert', message: 'Phone alerts for the live ship recorder are set up.' }) })
  }

  const op = req.query?.op
  if (op === 'status') {
    const out = { ok: true, now: new Date().toISOString(), live: null, recorders: [] }
    try {
      const all = await readAll()
      const plan = decide(all, Date.now())
      out.live = { generated: all.live.generated, staleMin: plan.siteStaleMin, writtenBy: all.live.recorder || 'primary', ships: all.live.ships?.length ?? null }
      for (const rec of RECORDERS) {
        const p = plan.recorders[rec.key]
        if (p) out.recorders.push({ key: rec.key, staleMin: p.staleMin, down: p.down, heartbeat: brief(all[rec.key]) || null, fly: null })
      }
    } catch (e) { out.live = { error: e.message }; out.recorders = RECORDERS.map((rec) => ({ key: rec.key, staleMin: null, down: null, heartbeat: null, fly: null })) }
    for (const r of out.recorders) r.fly = await flyStatus(RECORDERS.find((x) => x.key === r.key))
    return res.status(200).json(out)
  }
  if (op === 'restart' || op === 'notify') {
    if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' })
    if (op === 'restart') {
      const rec = RECORDERS.find((x) => x.key === (req.query?.recorder || 'primary'))
      if (!rec) return res.status(400).json({ error: 'recorder must be primary or standby' })
      const token = process.env[rec.tokenEnv]
      if (!token) return res.status(500).json({ error: `${rec.tokenEnv} not set` })
      try { return res.status(200).json({ ok: true, recorder: rec.key, machines: await restartRecorder(rec, token, dry) }) } catch (e) { return res.status(502).json({ ok: false, error: e.message }) }
    }
    const b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {}
    if (!b.title || !b.message) return res.status(400).json({ error: 'title and message required' })
    const a = { kind: b.urgent === false ? 'up' : 'down', title: String(b.title).slice(0, 200), message: String(b.message).slice(0, 1000) }
    return res.status(200).json({ ok: true, result: dry ? 'dry run' : await push(a) })
  }
  if (op) return res.status(400).json({ error: 'unknown op; one of status, restart, notify' })

  let all
  // Files that can't be fetched say nothing about the recorders (Blob may be the one having trouble): report, don't restart.
  try { all = await readAll() } catch (e) { return res.status(502).json({ ok: false, error: `live snapshot or heartbeat unreadable, nothing done: ${e.message}` }) }

  const plan = decide(all, Date.now())
  const out = { ok: true, dry, generated: all.live.generated, siteStaleMin: plan.siteStaleMin, recorders: {}, alerts: [] }
  for (const rec of RECORDERS) {
    const p = plan.recorders[rec.key]
    if (!p) continue
    const o = (out.recorders[rec.key] = { staleMin: p.staleMin, down: p.down, disk: (all[rec.key] || (rec.key === 'primary' ? all.live : null))?.disk || null, restart: null, triage: null })
    if (p.restart) {
      o.restart = await tryRestart(rec, dry)
      for (const a of plan.alerts) if (a.kind === 'down' || a.recorder === rec.key) a.message += ` Restart of the ${NAME[rec.key]} recorder: ${restartText(o.restart)}.`
    }
    if (p.triage) o.triage = dry ? 'would start' : await dispatchTriage(rec.key, p.staleMin).catch((e) => `not started: ${e.message}`)
  }
  for (const a of plan.alerts) out.alerts.push({ title: a.title, message: a.message, result: dry ? 'dry run' : await push(a) })
  return res.status(200).json(out)
}
