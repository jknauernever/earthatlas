/**
 * One river gauge, boiled down: its past 8 days hour by hour, and its normal level.
 *
 * GET /api/flood-gauges?id=MYLP1  →  { id, normal, last: [ms, level], t0, hours: [level|null, …] }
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

export default async function handler(req) {
  const id = (new URL(req.url).searchParams.get('id') || '').toUpperCase()
  const json = (body, status, cache) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': cache } })
  if (!/^[A-Z0-9]{4,6}$/.test(id)) return json({ error: 'id must be a NOAA gauge id' }, 400, 'public, s-maxage=86400')
  try {
    const r = await fetch(`https://api.water.noaa.gov/nwps/v1/gauges/${id}/stageflow/observed`, { signal: AbortSignal.timeout(12000) })
    if (!r.ok) return json({ error: `NOAA answered ${r.status}` }, r.status === 404 ? 404 : 502, 'public, s-maxage=60')
    return json(boilDown(id, (await r.json()).data), 200, 'public, max-age=300, s-maxage=900, stale-while-revalidate=3600')
  } catch (err) { return json({ error: String(err).slice(0, 120) }, 502, 'no-store') }
}
