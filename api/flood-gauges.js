/**
 * One river gauge, boiled down: its past 8 days hour by hour, and its normal level.
 *
 * GET /api/flood-gauges?id=MYLP1  →  { id, normal, last: [ms, level], t0, hours: [level|null, …] }
 * GET /api/flood-gauges?id=BKWN4&notes=1  →  { id, notes: [[feet, 'what NOAA says happens at that height'], …] }, lowest first
 * GET /api/flood-gauges?id=RDRC1&forecast=1  →  { id, u, issued: ms|null, points: [[ms, level], …] }, NOAA's official forecast; empty where it makes none
 *
 * NOAA's own answer (api.water.noaa.gov/nwps/v1/gauges/{id}/stageflow/observed) is 30 days at every reading, about 460 KB and
 * sent uncompressed, so a map view with 40 gauges would cost a visitor about 20 MB. This is about 2 KB. Cached per gauge at the
 * edge for 15 minutes: gauges report every 15 to 60 minutes.
 *
 * normal = the middle reading of the 30 days NOAA keeps (Josh 2026-12-28); null when there are under three weeks of readings.
 */
export const config = { runtime: 'edge' }

const HOUR = 3.6e6, DAY = 24 * HOUR

export function boilDown(id, rows, now = Date.now()) {
  const all = []
  for (const r of rows || []) { const at = Date.parse(r.validTime), x = Number(r.primary); if (Number.isFinite(at) && Number.isFinite(x) && x > -900) all.push([at, x]) }
  all.sort((a, b) => a[0] - b[0])
  const t0 = Math.floor((now - 8 * DAY) / HOUR) * HOUR, hours = new Array(8 * 24 + 1).fill(null)
  for (const [at, x] of all) { const h = Math.round((at - t0) / HOUR); if (h >= 0 && h < hours.length) hours[h] = x }
  const last = all[all.length - 1] || null
  const enough = all.length > 100 && last[0] - all[0][0] > 21 * DAY
  return { id, normal: enough ? all.map((r) => r[1]).sort((a, b) => a - b)[all.length >> 1] : null, last, t0, hours }
}

export const readNotes = (gauge) => (gauge?.flood?.impacts || []).map((i) => [Number(i.stage), String(i.statement || '').replace(/\s+/g, ' ').trim().slice(0, 600)])
  .filter(([ft, text]) => Number.isFinite(ft) && ft > -900 && text).sort((a, b) => a[0] - b[0])

export function readForecast(d) {
  const at = Date.parse(d?.issuedTime), points = (d?.data || []).map((r) => [Date.parse(r.validTime), Number(r.primary)]).filter(([t, v]) => Number.isFinite(t) && Number.isFinite(v) && v > -900).sort((a, b) => a[0] - b[0])
  return { u: d?.primaryUnits || null, issued: points.length && at > 0 ? at : null, points }
}

export default async function handler(req) {
  const params = new URL(req.url).searchParams, id = (params.get('id') || '').toUpperCase(), notes = params.get('notes') === '1', forecast = params.get('forecast') === '1'
  const json = (body, status, cache) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': cache } })
  if (!/^[A-Z0-9]{4,6}$/.test(id)) return json({ error: 'id must be a NOAA gauge id' }, 400, 'public, s-maxage=86400')
  try {
    const r = await fetch(`https://api.water.noaa.gov/nwps/v1/gauges/${id}${notes ? '' : `/stageflow/${forecast ? 'forecast' : 'observed'}`}`, { signal: AbortSignal.timeout(12000) })
    if (!r.ok) return json({ error: `NOAA answered ${r.status}` }, r.status === 404 ? 404 : 502, 'public, s-maxage=60')
    if (notes) return json({ id, notes: readNotes(await r.json()) }, 200, 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800')
    if (forecast) return json({ id, ...readForecast(await r.json()) }, 200, 'public, max-age=300, s-maxage=900, stale-while-revalidate=3600')
    return json(boilDown(id, (await r.json()).data), 200, 'public, max-age=300, s-maxage=900, stale-while-revalidate=3600')
  } catch (err) { return json({ error: String(err).slice(0, 120) }, 502, 'no-store') }
}
