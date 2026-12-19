#!/usr/bin/env node
/**
 * Prepares many EarthViews tours for the Immersive Shoreline View, one after another: plans which tours go in which
 * job, then runs earthviews-orient.mjs on each tour of one job. For .github/workflows/shoreline-immersive-tours.yml.
 * A BULK JOB (every Puget Sound tour is about 420,000 photos, 2.5 million small image fetches): GitHub Actions only.
 *
 *   --plan --catalog <catalog.json> --out <plan.json> [--tours a,b] [--per-job 50000] [--new --manifest-url <url>]
 *       Groups the catalog's tours: "sjc" (touching San Juan County) and "rest", each split into jobs of about
 *       --per-job photos. Tours with no photos on the image bucket are left out and listed. --tours keeps only those.
 *       --new keeps only tours the published manifest does not have, or whose photo count has changed since (a tour
 *       a publish gate refused is tried again only when its count changes). --max-new-photos N refuses a bigger job.
 *   --run --plan-file <plan.json> --group sjc --job 0 --out <dir> [--concurrency 8] [--limit-photos 12]
 *       Prepares that job's tours into <dir>/<tour>/ (index.json, report.json, raw.json) and writes <dir>/summary.json.
 *       A tour that fails is recorded and the next one starts; the exit code is 1 when more than a tenth of them failed.
 *       --limit-photos prepares only each tour's first N photos (a check).
 */
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i < 0 ? d : args[i + 1] }
const has = (n) => args.includes(`--${n}`)
const SJC = [-123.25, 48.4, -122.7, 48.81]   // the county's aerial photo bounds (src/lib/localAerials.js)
const touches = (b, q) => b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1]

if (has('plan')) {
  const cat = JSON.parse(fs.readFileSync(opt('catalog'), 'utf8'))
  const keep = opt('tours') ? new Set(opt('tours').split(',').map((s) => s.trim()).filter(Boolean)) : null
  const perJob = Number(opt('per-job', '50000'))
  // --new: what is published already (and what was refused), by the photo count the catalog listed then
  let listed = null
  if (has('new')) {
    const r = await fetch(`${opt('manifest-url')}?t=${Date.now()}`)
    if (!r.ok && r.status !== 404) { console.error(`could not read the published manifest: HTTP ${r.status}`); process.exit(1) }
    const m = r.ok ? await r.json() : { tours: [], held: [] }
    listed = new Map([...m.tours.map((t) => [t.tour, t.listed ?? t.photos]), ...(m.held || []).map((h) => [h.tour, h.photos])])
    console.log(`published: ${m.tours.length} tours; held: ${(m.held || []).length}`)
  }
  const usable = [], left = []
  let same = 0
  const named = new Set()   // a tour listed under two layers is prepared once
  for (const t of cat.tours) {
    if (keep && !keep.has(t.tour)) continue
    if (t.tour && named.has(t.tour)) { left.push({ tour: t.tour, why: `listed twice; ${t.service} is a second copy` }); continue }
    if (t.tour) named.add(t.tour)
    if (listed && !t.error && listed.get(t.tour) === t.photos) { same++; continue }
    if (t.error) left.push({ service: t.service, why: t.error })
    else if (t.tiles !== 200) left.push({ tour: t.tour, why: `no photos on the image bucket (${t.tiles})` })
    else if (t.bbox.some((x) => x == null)) left.push({ tour: t.tour, why: 'no positions' })
    else usable.push({ tour: t.tour, service: t.service, layer: t.layer, photos: t.photos, from: t.from })
  }
  // Largest first into the emptiest job, so jobs come out about the same size
  const split = (tours) => {
    const total = tours.reduce((n, t) => n + t.photos, 0), jobs = Array.from({ length: Math.max(1, Math.ceil(total / perJob)) }, () => ({ photos: 0, tours: [] }))
    for (const t of [...tours].sort((a, b) => b.photos - a.photos)) { const j = jobs.reduce((m, x) => (x.photos < m.photos ? x : m)); j.tours.push(t); j.photos += t.photos }
    return jobs.filter((j) => j.tours.length)
  }
  const bbox = new Map(cat.tours.filter((t) => !t.error).map((t) => [t.tour, t.bbox]))
  const groups = { sjc: split(usable.filter((t) => touches(bbox.get(t.tour), SJC))), rest: split(usable.filter((t) => !touches(bbox.get(t.tour), SJC))) }
  fs.writeFileSync(opt('out'), JSON.stringify({ v: 1, generated: new Date().toISOString(), perJob, groups, left }, null, 1))
  for (const [g, jobs] of Object.entries(groups)) console.log(`${g}: ${jobs.reduce((n, j) => n + j.tours.length, 0)} tours, ${jobs.reduce((n, j) => n + j.photos, 0).toLocaleString('en-US')} photos, in ${jobs.length} jobs (${jobs.map((j) => j.photos.toLocaleString('en-US')).join(' / ')})`)
  for (const l of left) console.log(`left out: ${l.tour || l.service} — ${l.why}`)
  if (listed) console.log(`${same} tours unchanged since they were published`)
  // An unattended run never starts a big job by itself: over the cap it stops and says so
  const cap = opt('max-new-photos') ? Number(opt('max-new-photos')) : null, total = usable.reduce((n, t) => n + t.photos, 0)
  if (cap != null && total > cap) { console.error(`REFUSED: ${total.toLocaleString('en-US')} photos in ${usable.length} new or changed tours, over the ${cap.toLocaleString('en-US')} an unattended run may prepare. Run the workflow by hand to prepare them.`); process.exit(3) }
  // For the workflow's matrices
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(groups).map(([g, jobs]) => `${g}=${JSON.stringify(jobs.map((_, i) => i))}\n`).join(''))
  process.exit(0)
}

if (has('run')) {
  const plan = JSON.parse(fs.readFileSync(opt('plan-file'), 'utf8')), group = opt('group'), job = plan.groups[group]?.[Number(opt('job'))]
  if (!job) { console.error(`no job ${opt('job')} in group ${group}`); process.exit(2) }
  const out = opt('out'), limit = opt('limit-photos') ? Number(opt('limit-photos')) : null
  fs.mkdirSync(out, { recursive: true })
  const summary = []
  console.log(`${group} job ${opt('job')}: ${job.tours.length} tours, ${job.photos.toLocaleString('en-US')} photos${limit ? ` — a check: the first ${limit} photos of each` : ''}`)
  for (const t of job.tours) {
    const dir = path.join(out, t.tour), started = Date.now()
    console.log(`\n::group::${t.tour} (${t.photos.toLocaleString('en-US')} photos, ${t.from})`)
    const r = spawnSync(process.execPath, [path.join(HERE, 'earthviews-orient.mjs'), '--tour', t.tour, '--service', t.service, '--layer', String(t.layer),
      ...(limit ? ['--only', `0-${limit - 1}`] : ['--all']), '--out', dir, '--no-cache', '--concurrency', opt('concurrency', '8')], { stdio: 'inherit' })
    console.log('::endgroup::')
    let total = null
    try { total = JSON.parse(fs.readFileSync(path.join(dir, 'report.json'), 'utf8')).total } catch { /* no report: the tour failed */ }
    const ok = r.status === 0 && !!total
    summary.push({ tour: t.tour, ok, expected: t.photos, minutes: Math.round((Date.now() - started) / 6000) / 10, ...(total || {}) })
    console.log(ok ? `${t.tour}: ${total.photos} photos, ${Math.round(total.good * 100)}% with a measured heading, ${total.failed} failed` : `${t.tour}: FAILED (exit ${r.status})`)
    fs.writeFileSync(path.join(out, 'summary.json'), JSON.stringify({ group, job: Number(opt('job')), tours: summary }, null, 1))
  }
  const bad = summary.filter((x) => !x.ok)
  console.log(`\n${summary.length - bad.length} of ${summary.length} tours prepared${bad.length ? `; failed: ${bad.map((x) => x.tour).join(', ')}` : ''}`)
  process.exit(bad.length > summary.length / 10 ? 1 : 0)
}
console.error('usage: earthviews-tours.mjs --plan … | --run …   (see the header)'); process.exit(2)
