/**
 * Keeps the live AIS recorder (Fly.io app earthatlas-aisstream, scripts/ships/aisstream/recorder.mjs) running without a
 * person: every 5 minutes it reads the live snapshot the recorder rewrites every 60 s and
 *
 *   1. restarts the Fly machine when the snapshot is 10+ minutes old (again every 15 minutes while it stays old);
 *   2. sends a phone alert (Pushover, high priority) when the recorder is down, repeated every 30 minutes until it is
 *      back, and one when it is recording again;
 *   3. sends a phone alert when the recorder's disk is 70 %+ full (every 6 hours while it stays so);
 *   4. hands the outage to Claude when the restart has not brought it back after 20 minutes (again every 3 hours):
 *      it starts .github/workflows/recorder-triage.yml, where Claude reads the machine's state and logs through
 *      ?op=status below, writes the cause and the fix on the data-alert issue, may ask for a restart, and sends the
 *      diagnosis to the phone through ?op=notify. The Fly token never leaves Vercel (the repo is public).
 *
 * Why: on 2026-11-25 the recorder's volume filled up and it stopped for 3.5 days. One GitHub issue email was the only
 * signal, and nothing could act without Josh at a laptop. aisstream.io keeps no history, so those days are gone.
 *
 * It keeps no state: what to do is worked out from how old the snapshot is, so a missed run costs nothing.
 * data-watchdog.yml still opens its data-alert issue after 20 minutes; this is the fast path.
 *
 * GET /api/cron/aisstream-guard[?dry=1][&test=1] — CRON_SECRET-guarded (Vercel cron, vercel.json).
 *   dry=1   report what it would do; restart nothing, send nothing.
 *   test=1  send one test phone alert (to check the Pushover setup), nothing else.
 *   op=status            read-only: live snapshot age, Fly machines with their recent events, volumes, last log lines.
 *   op=restart   (POST)  start stopped machines / restart running ones. The only change this endpoint can make on Fly.
 *   op=notify    (POST)  JSON { title, message }: one phone alert (the triage's diagnosis).
 * Env (server only): FLY_API_TOKEN (a deploy token for that one app: `fly tokens create deploy -a earthatlas-aisstream`),
 *   PUSHOVER_APP_TOKEN + PUSHOVER_USER_KEY, GH_DISPATCH_TOKEN (the one api/cron/gh-dispatch.js uses; starts the triage).
 *   Each part works without the others; a missing one is reported, not an error.
 *   A changed env value needs a real deployment: a dashboard Redeploy of the live commit is canceled by scripts/vercel-ignore-build.sh.
 */
const LIVE = 'https://fxj3imydg9misw9w.public.blob.vercel-storage.com/ships/live/salish-v6.json'
const FLY_APP = 'earthatlas-aisstream'
const FLY_API = 'https://api.machines.dev/v1'
const EVERY_MIN = 5            // the cron's own interval: each "every N minutes" rule below fires in one 5-minute window
const STALE_MIN = 10           // snapshot this old = not recording
const RESTART_EVERY_MIN = 15
const ALERT_EVERY_MIN = 30
const DISK_ALERT_PCT = 70
const DISK_ALERT_EVERY_MIN = 360
const TRIAGE_FROM_MIN = 20     // the restart at 10 minutes has had time to work
const TRIAGE_EVERY_MIN = 180
const REPO = 'jknauernever/earthatlas'
const TRIAGE_WORKFLOW = 'recorder-triage.yml'
const ISSUES = 'https://github.com/jknauernever/earthatlas/issues?q=is%3Aissue+is%3Aopen+label%3Adata-alert'

/** True in exactly one cron run per `every` minutes, counted from `from` minutes (no stored state needed). */
export const due = (minutes, from, every) => minutes >= from && (minutes - from) % every < EVERY_MIN

/** What to do for a snapshot, given the time. Pure, so it can be tested without Fly or Pushover. */
export function decide(live, nowMs) {
  const gen = Date.parse(live?.generated)
  if (!Number.isFinite(gen)) return { staleMin: null, restart: true, alerts: [{ kind: 'down', title: 'Live ship recorder: snapshot unreadable', message: 'The live snapshot has no readable time. Restarting the recorder.' }] }
  const staleMin = Math.floor((nowMs - gen) / 60000)
  const alerts = []
  let restart = false, triage = false
  if (staleMin >= STALE_MIN) {
    restart = due(staleMin, STALE_MIN, RESTART_EVERY_MIN)
    triage = due(staleMin, TRIAGE_FROM_MIN, TRIAGE_EVERY_MIN)
    if (due(staleMin, STALE_MIN, ALERT_EVERY_MIN)) {
      const span = staleMin < 120 ? `${staleMin} minutes` : `${(staleMin / 60).toFixed(1)} hours`
      alerts.push({ kind: 'down', title: 'Live ship recorder is DOWN', message: `No live ship data for ${span} (last snapshot ${live.generated}). Every minute down is lost for good. Automatic restart ${restart ? 'is being tried now' : 'has been tried'}.` })
    }
  } else {
    const upMin = Math.floor((nowMs - Date.parse(live.startedAt)) / 60000)
    if (Number.isFinite(upMin) && upMin >= 0 && upMin < EVERY_MIN) alerts.push({ kind: 'up', title: 'Live ship recorder is recording', message: `The recorder started at ${live.startedAt} and is publishing live ship data.` })
    const pct = live.disk?.usedPct
    const minuteOfDay = Math.floor(nowMs / 60000) % 1440
    if (pct >= DISK_ALERT_PCT && due(minuteOfDay, 0, DISK_ALERT_EVERY_MIN)) {
      alerts.push({ kind: 'disk', title: `Live ship recorder disk ${pct}% full`, message: `${live.disk.freeMb} MB free of ${live.disk.totalMb} MB. The recorder deletes old uploaded days on its own at 85%; if this keeps rising, grow the volume (fly volumes extend).` })
    }
  }
  return { staleMin, restart, triage, alerts }
}

// Fly's macaroon tokens (fm2_…) go in as "FlyV1 fm2_…": `fly tokens create` prints them with that prefix already. The logs
// API accepts only that form (checked 2026-11-29: "Bearer fm2_…" is 401 there, though the Machines API takes both).
const flyAuth = (t) => { t = t.trim(); return /^FlyV1\s/.test(t) ? t : /^fm\d_/.test(t) ? `FlyV1 ${t}` : `Bearer ${t}` }
async function fly(token, method, path) {
  const r = await fetch(`${FLY_API}/apps/${FLY_APP}${path}`, { method, headers: { authorization: flyAuth(token), 'content-type': 'application/json' }, signal: AbortSignal.timeout(20000) })
  const text = await r.text()
  if (!r.ok) throw new Error(`Fly ${method} ${path}: ${r.status} ${text.slice(0, 200)}`)
  try { return JSON.parse(text) } catch { return {} }
}
/** Start every stopped machine and restart every running one. Returns [{ id, was, did }]. */
async function restartRecorder(token, dry) {
  const machines = await fly(token, 'GET', '/machines')
  const out = []
  for (const m of machines) {
    const did = ['stopped', 'suspended', 'created'].includes(m.state) ? 'start' : m.state === 'started' ? 'restart' : null
    if (did && !dry) await fly(token, 'POST', `/machines/${m.id}/${did}`)
    out.push({ id: m.id, was: m.state, did: did ? (dry ? `would ${did}` : did) : 'left alone' })
  }
  return out
}

/** Read-only picture of the recorder for the triage: machines with recent events, volumes, last log lines. No secrets in it. */
async function flyStatus(token) {
  const out = { machines: [], volumes: [], logs: [], errors: [] }
  try {
    for (const m of await fly(token, 'GET', '/machines')) {
      out.machines.push({ id: m.id, name: m.name, state: m.state, region: m.region, updated_at: m.updated_at, image: m.image_ref?.tag || null,
        guest: m.config?.guest ? { cpus: m.config.guest.cpus, memory_mb: m.config.guest.memory_mb } : null, restart: m.config?.restart || null,
        mounts: (m.config?.mounts || []).map((v) => ({ volume: v.volume, path: v.path, size_gb: v.size_gb })),
        events: (m.events || []).slice(0, 20).map((e) => ({ at: new Date(e.timestamp).toISOString(), type: e.type, status: e.status, source: e.source,
          exit: e.request?.exit_event ? { exit_code: e.request.exit_event.exit_code, oom_killed: e.request.exit_event.oom_killed, requested_stop: e.request.exit_event.requested_stop } : undefined })) })
    }
  } catch (e) { out.errors.push(e.message) }
  try { out.volumes = (await fly(token, 'GET', '/volumes')).map((v) => ({ id: v.id, name: v.name, state: v.state, size_gb: v.size_gb, attached_machine_id: v.attached_machine_id })) } catch (e) { out.errors.push(e.message) }
  try {
    // The app's log stream (what `fly logs` reads). Newest 150 lines, each cut to 300 characters.
    const r = await fetch(`https://api.fly.io/api/v1/apps/${FLY_APP}/logs`, { headers: { authorization: flyAuth(token) }, signal: AbortSignal.timeout(20000) })
    if (!r.ok) throw new Error(`Fly logs: ${r.status} ${(await r.text()).slice(0, 200)}`)
    const j = await r.json()
    out.logs = (j.data || []).slice(-150).map((l) => `${l.attributes?.timestamp || ''} ${String(l.attributes?.message || '').slice(0, 300)}`)
  } catch (e) { out.errors.push(e.message) }
  return out
}

async function dispatchTriage(staleMin) {
  const token = process.env.GH_DISPATCH_TOKEN
  if (!token) return 'not started: GH_DISPATCH_TOKEN not set'
  const r = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/${TRIAGE_WORKFLOW}/dispatches`, {
    method: 'POST', signal: AbortSignal.timeout(15000),
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'earthatlas-cron' },
    body: JSON.stringify({ ref: 'main', inputs: { stale_min: String(staleMin) } }),
  })
  return r.status === 204 ? 'started' : `not started: GitHub ${r.status} ${(await r.text()).slice(0, 160)}`
}

async function readLive() {
  const r = await fetch(`${LIVE}?t=${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout(20000) })
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  return r.json()
}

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
    const out = { ok: true, now: new Date().toISOString(), live: null, fly: null }
    try {
      const l = await readLive()
      out.live = { generated: l.generated, staleMin: decide(l, Date.now()).staleMin, startedAt: l.startedAt || null, disk: l.disk || null, sources: l.sources || null, ships: l.ships?.length ?? null }
    } catch (e) { out.live = { error: e.message } }
    const token = process.env.FLY_API_TOKEN
    out.fly = token ? await flyStatus(token) : { errors: ['FLY_API_TOKEN not set'] }
    return res.status(200).json(out)
  }
  if (op === 'restart' || op === 'notify') {
    if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' })
    if (op === 'restart') {
      const token = process.env.FLY_API_TOKEN
      if (!token) return res.status(500).json({ error: 'FLY_API_TOKEN not set' })
      try { return res.status(200).json({ ok: true, machines: await restartRecorder(token, dry) }) } catch (e) { return res.status(502).json({ ok: false, error: e.message }) }
    }
    const b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {}
    if (!b.title || !b.message) return res.status(400).json({ error: 'title and message required' })
    const a = { kind: b.urgent === false ? 'up' : 'down', title: String(b.title).slice(0, 200), message: String(b.message).slice(0, 1000) }
    return res.status(200).json({ ok: true, result: dry ? 'dry run' : await push(a) })
  }
  if (op) return res.status(400).json({ error: 'unknown op; one of status, restart, notify' })

  let live = null, readError = null
  try { live = await readLive() } catch (e) { readError = e.message }
  // A snapshot that can't be fetched says nothing about the recorder (Blob may be the one having trouble): report, don't restart.
  if (readError) return res.status(502).json({ ok: false, error: `live snapshot unreadable, nothing done: ${readError}` })

  const plan = decide(live, Date.now())
  const out = { ok: true, dry, generated: live.generated, staleMin: plan.staleMin, disk: live.disk || null, restart: null, triage: null, alerts: [] }
  if (plan.restart) {
    const token = process.env.FLY_API_TOKEN
    if (!token) out.restart = 'not tried: FLY_API_TOKEN not set'
    else try { out.restart = await restartRecorder(token, dry) } catch (e) { out.restart = `failed: ${e.message}` }
    for (const a of plan.alerts) if (a.kind === 'down') a.message += ` Restart: ${typeof out.restart === 'string' ? out.restart : out.restart.map((m) => `${m.was} → ${m.did}`).join(', ')}.`
  }
  if (plan.triage) out.triage = dry ? 'would start' : await dispatchTriage(plan.staleMin).catch((e) => `not started: ${e.message}`)
  for (const a of plan.alerts) out.alerts.push({ title: a.title, message: a.message, result: dry ? 'dry run' : await push(a) })
  return res.status(200).json(out)
}
