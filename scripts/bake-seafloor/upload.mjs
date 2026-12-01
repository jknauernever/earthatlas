#!/usr/bin/env node
/**
 * Publish a seafloor depth bake (scripts/bake-seafloor/bake.py) to Vercel Blob `seafloor/`, where production reads it
 * (api/seafloor-tiles.js, src/lib/seafloor.js). GitHub Actions only: each file goes up with a one-file token from
 * api/cron/seafloor-upload-token.js (CRON_SECRET), never a Blob token in CI.
 *
 * Order matters: the archives first, index.json last. Nothing reads the archives until the index names them, so a run
 * that dies part-way leaves the previous bake serving. The index is shared by the region bake (tiers h and m) and the
 * world bake (tier g): each run merges its own tiers into the live index and keeps the other's.
 *
 * Gates (the run is refused, nothing uploaded): a sample bake (--blocks); a missing or empty archive; too few tiles at a
 * tier's top zoom; fewer CUDEM tiles than --min-cudem-tiles; a world bake before the region it leaves room for is live,
 * or whose left-out tiles are not the tiles the live regional tier covers.
 *
 * Usage: node scripts/bake-seafloor/upload.mjs --dir bake-out [--min-top-tiles 10000] [--min-mid-tiles 1000] [--dry-run]
 */
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { put } from '@vercel/blob/client'

const arg = (name, dflt) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? dflt : process.argv[i + 1] }
const dir = arg('dir')
const dryRun = process.argv.includes('--dry-run')
const minTop = Number(arg('min-top-tiles', '10000'))
const minMid = Number(arg('min-mid-tiles', '1000'))
const minCudem = Number(arg('min-cudem-tiles', '43'))
if (!dir) throw new Error('--dir is required')

const LIVE_INDEX = 'https://fxj3imydg9misw9w.public.blob.vercel-storage.com/seafloor/index.json'
const baked = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'))
const refuse = (why) => { console.error(`REFUSED: ${why}`); process.exit(2) }
const world = !baked.files && !!baked.tiers?.g          // a world bake's index holds only tier g
const same = (a, b) => JSON.stringify([...(a || [])].sort()) === JSON.stringify([...(b || [])].sort())

// The index is shared: a region bake replaces tiers h and m, a world bake replaces tier g, and each keeps the other's.
const liveRes = await fetch(`${LIVE_INDEX}?t=${Date.now()}`)
const live = liveRes.ok ? await liveRes.json() : null

let index, files, summary
if (world) {
  const g = baked.tiers.g
  if (g.sample) refuse('this is a sample bake (--blocks); only the whole world may be published')
  if (!/^\d{8}$/.test(g.version)) refuse(`unexpected bake stamp: ${g.version}`)
  const top = g.tilesPerZoom?.[String(g.maxzoom)] || 0
  if (top < minTop) refuse(`only ${top} tiles at zoom ${g.maxzoom}; expected at least ${minTop}`)
  // Tier g leaves the regions' tiles out. Published before the region that fills them, it would show a hole.
  // A dry run only reports this one: the bake itself is sound, it is the order of publishing that is wrong today.
  const order = !live?.tiers?.m ? 'the live index has no regional tier yet; publish the region bake first'
    : !same(g.hole, live.tiers.m.footprint) ? 'the tiles this world bake leaves out are not the tiles the live regional tier covers' : null
  if (order && !dryRun) refuse(order)
  if (order) console.log(`NOTE: a real run would be refused today: ${order}`)
  index = { ...(live || {}), tiers: { ...(live?.tiers || {}), g } }
  files = [`seafloor-gdepth-${g.version}.pmtiles`, `seafloor-gshade-${g.version}.pmtiles`]
  summary = `world bake ${g.version}: ${top} tiles at zoom ${g.maxzoom}`
} else {
  if (baked.sample) refuse('this is a sample bake (--blocks); only a full region may be published')
  if (!/^\d{8}$/.test(baked.version)) refuse(`unexpected bake stamp: ${baked.version}`)
  const { h, m } = baked.tiers || {}
  if (!h || !m) refuse('index.json lacks tier h or tier m')
  const top = h.tilesPerZoom?.[String(h.maxzoom)] || 0
  if (top < minTop) refuse(`only ${top} tier-h tiles at zoom ${h.maxzoom}; expected at least ${minTop}`)
  const midTop = m.tilesPerZoom?.[String(m.maxzoom)] || 0
  if (midTop < minMid) refuse(`only ${midTop} tier-m tiles at zoom ${m.maxzoom}; expected at least ${minMid}`)
  if ((baked.cudemTiles?.length || 0) < minCudem) refuse(`only ${baked.cudemTiles?.length || 0} CUDEM tiles; expected at least ${minCudem}`)
  if (live?.tiers?.g && !same(live.tiers.g.hole, m.footprint)) refuse('tier m no longer covers the tiles the live world tier leaves out; re-bake the world to match, after this region is published with the old footprint or together with Josh')
  index = { ...baked, tiers: { ...(live?.tiers?.g ? { g: live.tiers.g } : {}), ...baked.tiers } }
  files = ['depth', 'shade', 'contours'].map((k) => baked.files[k]).concat([`seafloor-mdepth-${baked.version}.pmtiles`, `seafloor-mshade-${baked.version}.pmtiles`])
  summary = `bake ${baked.version}: ${baked.cudemTiles.length} CUDEM tiles, ${top} tier-h tiles at zoom ${h.maxzoom}, ${midTop} tier-m tiles at zoom ${m.maxzoom}`
}
// Archives are named by the stamp and their tiles cache at the CDN for a week under it. Re-using a live stamp would
// overwrite archives the site is reading and leave old tiles cached under the new bake (found 2026-12-01: a second bake
// on the day of the first).
const stamp = world ? baked.tiers.g.version : baked.version
const liveStamps = world ? [live?.tiers?.g?.version] : [live?.version, live?.tiers?.h?.version, live?.tiers?.m?.version]   // the world's files carry other names
if (liveStamps.includes(stamp)) {
  if (!dryRun) refuse(`stamp ${stamp} is the live bake's; run again with another stamp (workflow input "stamp")`)
  console.log(`NOTE: a real run would be refused: stamp ${stamp} is the live bake's`)
}
for (const f of files) if (!existsSync(join(dir, f)) || statSync(join(dir, f)).size < 1e5) refuse(`missing or empty archive: ${f}`)

console.log(summary)
for (const f of files) console.log(`  ${f}  ${(statSync(join(dir, f)).size / 1e6).toFixed(0)} MB`)
console.log(`index tiers after publish: ${Object.keys(index.tiers).sort().join(', ')}`)
if (dryRun) { console.log('dry run: gates passed, nothing uploaded'); process.exit(0) }

const tokenUrl = process.env.SEAFLOOR_TOKEN_URL, cron = process.env.CRON_SECRET
if (!tokenUrl || !cron) throw new Error('need SEAFLOOR_TOKEN_URL + CRON_SECRET')
const tokenFor = async (pathname) => {
  const r = await fetch(tokenUrl, { method: 'POST', headers: { authorization: `Bearer ${cron}`, 'content-type': 'application/json' }, body: JSON.stringify({ pathname }) })
  if (!r.ok) throw new Error(`upload token for ${pathname}: HTTP ${r.status} ${await r.text()}`)
  return (await r.json()).token
}
// A client token carries addRandomSuffix / allowOverwrite / cacheControlMaxAge itself; put throws if they are passed again.
for (const f of files) {
  const pathname = `seafloor/${f}`, t0 = Date.now()
  await put(pathname, createReadStream(join(dir, f)), { access: 'public', token: await tokenFor(pathname), contentType: 'application/octet-stream', multipart: true })
  console.log(`uploaded ${pathname} in ${((Date.now() - t0) / 1000).toFixed(0)} s`)
}
await put('seafloor/index.json', JSON.stringify(index), { access: 'public', token: await tokenFor('seafloor/index.json'), contentType: 'application/json' })
console.log(`published seafloor/index.json -> tiers ${Object.entries(index.tiers).map(([k, t]) => `${k}:${t.version}`).join(' ')}`)
