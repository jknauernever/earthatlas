/**
 * The tiled-Earth proof: sharp imagery plus one sample layer of three kinds, switched on from the address.
 *
 *   ?earth=tiles                       the tiled Earth (NASA imagery, sharper as you zoom)
 *   &layers=sst,tracks,seafloor        any of: sea temperature wash, one month of US ship tracks, seafloor depth
 *
 * This exists to measure the approach in a headset before the real build (Josh, 2026-12-10). It reads the same
 * public files and tile endpoints the live sites use; it bakes and writes nothing.
 *
 *   sst        /inmotion's "Sea temperature" layer: the same baked grid and color ramp (src/systems/layerDefs.js),
 *              sampled live in the tile shader. The newest day only; no playback yet.
 *   tracks     /ships' US-wide ship tracks for the newest month, the same tiles (/api/ship-tracks?r=us), stroked
 *              onto each tile image in /ships' track color.
 *   seafloor   the shared seafloor depth and shading tiles (/api/seafloor-tiles), decoded and colored per tile with
 *              the depth ramp from src/lib/seafloor.js.
 */
import * as THREE from 'three'
import { TileEarth } from './TileEarth.js'
import { readLines } from './mvt.js'

const BLOB = import.meta.env.VITE_BLOB_PUBLIC_BASE || 'https://fxj3imydg9misw9w.public.blob.vercel-storage.com'

// ─── Loading tile images ─────────────────────────────────────────────────────
const bitmaps = new Map()            // url → Promise<ImageBitmap | null>, a small cache (overzoomed tiles share a parent image)
function bitmap(url) {
  let p = bitmaps.get(url)
  if (!p) {
    p = fetch(url).then((r) => (r.ok && r.status !== 204 ? r.blob() : null)).then((b) => (b && b.size ? createImageBitmap(b) : null)).catch(() => null)
    bitmaps.set(url, p)
    if (bitmaps.size > 160) { const first = bitmaps.keys().next().value; bitmaps.delete(first) }
  }
  return p
}
/** A source's image for a tile and where the tile sits in it: cut from the source's deepest tile when the tile is finer than the source goes. */
async function sourceFor(urlFor, maxZ, tile) {
  const dz = Math.max(0, tile.z - maxZ), f = 2 ** dz
  const sx = tile.x >> dz, sy = tile.y >> dz
  const img = await bitmap(urlFor(tile.z - dz, sx, sy))
  if (!img) return null
  const w = img.width / f
  return { img, x: (tile.x - sx * f) * w, y: (tile.y - sy * f) * w, w }
}
/** Draw it. Nothing waits in here, so several tiles loading at once can share one scratch canvas. */
function drawSource(ctx, src, size, smooth = true) {
  ctx.imageSmoothingEnabled = smooth
  ctx.drawImage(src.img, src.x, src.y, src.w, src.w, 0, 0, size, size)
}
async function drawFrom(ctx, urlFor, maxZ, tile, size) {
  const src = await sourceFor(urlFor, maxZ, tile)
  if (src) drawSource(ctx, src, size)
  return !!src
}

// ─── Imagery: NASA Blue Marble, as tiles ─────────────────────────────────────
export const IMAGERY = {
  maxZoom: 8,
  url: (z, x, y) => `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/2004-08-01/GoogleMapsCompatible_Level8/${z}/${y}/${x}.jpeg`,
  credit: { text: 'NASA Blue Marble, served by NASA GIBS', url: 'https://www.earthdata.nasa.gov/engage/open-data-services-software/earthdata-developer-portal/gibs-api' },
}
const paintImagery = (ctx, tile, size) => drawFrom(ctx, IMAGERY.url, IMAGERY.maxZoom, tile, size)

// ─── Seafloor depth and shading ──────────────────────────────────────────────
// The depth ramp of src/lib/seafloor.js (DEPTH_RAMP): depth in meters → color. Shading: 180 = flat.
const DEPTH_STOPS = [[0, [0, 0, 0, 0]], [0.3, [63, 143, 176, 0]], [0.6, [63, 143, 176, 0.8]], [10, [47, 122, 156, 0.85]], [30, [34, 98, 127, 0.9]],
  [60, [26, 78, 104, 0.92]], [120, [18, 60, 82, 0.92]], [250, [12, 44, 62, 0.92]], [400, [7, 28, 41, 0.92]]]
const depthLut = (() => {
  const lut = new Uint8ClampedArray(4001 * 4)             // one entry per 0.1 m, 0 to 400 m
  for (let i = 0; i <= 4000; i++) {
    const v = i / 10
    let k = 0
    while (k < DEPTH_STOPS.length - 2 && v > DEPTH_STOPS[k + 1][0]) k++
    const [v0, c0] = DEPTH_STOPS[k], [v1, c1] = DEPTH_STOPS[k + 1]
    const f = Math.min(1, Math.max(0, (v - v0) / (v1 - v0)))
    for (let ch = 0; ch < 3; ch++) lut[i * 4 + ch] = c0[ch] + (c1[ch] - c0[ch]) * f
    lut[i * 4 + 3] = (c0[3] + (c1[3] - c0[3]) * f) * 255
  }
  return lut
})()
let seafloorIndex = null
const loadSeafloor = () => (seafloorIndex ||= fetch(`${BLOB}/seafloor/index.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null))
let scratch = null
function scratchCtx(size) {
  if (!scratch) { scratch = document.createElement('canvas'); scratch.width = scratch.height = size }
  return scratch.getContext('2d', { willReadFrequently: true })
}
async function paintSeafloor(ctx, tile, size) {
  const index = await loadSeafloor()
  const g = index?.tiers?.g, m = index?.tiers?.m
  if (!g) return
  // the world tier, except the few tiles where the regional tier takes over
  const dz = Math.max(0, tile.z - g.maxzoom)
  const inHole = m && g.hole?.includes(`${tile.x >> dz}/${tile.y >> dz}`) && tile.z >= m.minzoom
  const tier = inHole ? m : g
  const url = (layer) => (z, x, y) => `/api/seafloor-tiles?l=${layer}&v=${tier.version}&z=${z}&x=${x}&y=${y}`
  // fetch both first; from here on nothing waits, because the scratch canvas is shared between tiles
  const [depth, shade] = await Promise.all([sourceFor(url(tier.depth), tier.maxzoom, tile), sourceFor(url(tier.shade), tier.maxzoom, tile)])
  const sc = scratchCtx(size)
  if (depth) {
    // each pixel holds tenths of a meter in its three color bytes, so it is read exactly (no smoothing) and colored here
    sc.clearRect(0, 0, size, size)
    drawSource(sc, depth, size, false)
    const img = sc.getImageData(0, 0, size, size), d = img.data
    for (let i = 0; i < d.length; i += 4) {
      const k = Math.min(4000, d[i] * 65536 + d[i + 1] * 256 + d[i + 2]) * 4
      d[i] = depthLut[k]; d[i + 1] = depthLut[k + 1]; d[i + 2] = depthLut[k + 2]; d[i + 3] = depthLut[k + 3]
    }
    sc.putImageData(img, 0, 0)
    ctx.drawImage(scratch, 0, 0)
  }
  if (shade) {
    // darker than 180 is a slope facing away from the light, brighter one facing it
    sc.clearRect(0, 0, size, size)
    drawSource(sc, shade, size, true)
    const img = sc.getImageData(0, 0, size, size), d = img.data
    for (let i = 0; i < d.length; i += 4) {
      const b = d[i]
      if (d[i + 3] === 0) continue
      if (b <= 180) { d[i] = 4; d[i + 1] = 18; d[i + 2] = 28; d[i + 3] = 0.75 * 255 * (1 - b / 180) }
      else { d[i] = 150; d[i + 1] = 210; d[i + 2] = 235; d[i + 3] = 0.28 * 255 * ((b - 181) / 74) }
    }
    sc.putImageData(img, 0, 0)
    ctx.drawImage(scratch, 0, 0)
  }
}

// ─── Ship tracks ─────────────────────────────────────────────────────────────
const TRACK_COLOR = '#fde047'                             // /ships' track color (src/ships/ShipsApp.jsx)
let tracksInfo = null
/** The newest month of US-wide tracks, and its tile address: the same one /ships asks for, so both share the cache. */
function loadTracks() {
  return (tracksInfo ||= fetch(`${BLOB}/ships/tracks/us-v2/index.json`).then((r) => r.json()).then((idx) => {
    const month = Object.keys(idx.months).sort().pop()
    const stamp = idx.months[month]?.classes?.rules?.replace(/^.*-(cls\d+)$/, '$1')
    return { month, url: (z, x, y) => `/api/ship-tracks?r=us&t=${month}&v=us-v2${stamp ? `.${stamp}` : ''}${import.meta.env.DEV ? '&dev=1' : ''}&z=${z}&x=${x}&y=${y}` }
  }).catch(() => null))
}
const TRACK_ZOOMS = [3, 10]
async function paintTracks(ctx, tile, size) {
  if (tile.z < TRACK_ZOOMS[0]) return
  const info = await loadTracks()
  if (!info) return
  const dz = Math.max(0, tile.z - TRACK_ZOOMS[1]), f = 2 ** dz
  const sx = tile.x >> dz, sy = tile.y >> dz
  const res = await fetch(info.url(tile.z - dz, sx, sy)).catch(() => null)
  if (!res || !res.ok || res.status === 204) return
  const buf = await res.arrayBuffer()
  if (!buf.byteLength) return
  const { extent, lines } = await readLines(buf, 'tracks')
  const k = (size * f) / extent, ox = (tile.x - sx * f) * size, oy = (tile.y - sy * f) * size
  ctx.save()
  ctx.strokeStyle = TRACK_COLOR
  ctx.globalAlpha = 0.7                                   // /ships' opacity for a single month
  ctx.lineWidth = Math.max(0.6, 0.35 + (Math.min(10, tile.z) - 5) * 0.1)
  ctx.lineJoin = 'round'
  // a few hundred lines to a stroke: overlapping tracks still build up, without a stroke call per line
  for (let i = 0; i < lines.length; i += 200) {
    ctx.beginPath()
    for (let j = i; j < Math.min(lines.length, i + 200); j++) {
      const l = lines[j]
      ctx.moveTo(l[0] * k - ox, l[1] * k - oy)
      for (let p = 2; p < l.length; p += 2) ctx.lineTo(l[p] * k - ox, l[p + 1] * k - oy)
    }
    ctx.stroke()
  }
  ctx.restore()
}

// ─── Sea temperature wash ────────────────────────────────────────────────────
function parseColor(css) {
  const m = /rgba?\(([^)]+)\)/.exec(css)
  return m[1].split(',').map(Number)
}
async function loadWash() {
  const [{ LAYERS }, { loadGridField }] = await Promise.all([import('../../systems/layerDefs.js'), import('../../systems/windField.js')])
  const def = LAYERS.find((l) => l.id === 'sst')
  const field = await loadGridField(def.dataset, def.expectKind)
  const m = field.meta, { min, max } = def.legend
  // value (0..1 across the legend) and coverage, as half floats so the graphics card can blend between cells
  const data = new Uint16Array(m.nLat * m.nLon * 2)
  const one = THREE.DataUtils.toHalfFloat(1)
  for (let row = 0, i = 0; row < m.nLat; row++) {
    for (let col = 0; col < m.nLon; col++, i += 2) {
      const raw = field._raw(0, row, col)
      if (raw === m.missing) continue
      data[i] = THREE.DataUtils.toHalfFloat(Math.min(1, Math.max(0, (raw / m.scale - min) / (max - min))))
      data[i + 1] = one
    }
  }
  const texture = new THREE.DataTexture(data, m.nLon, m.nLat, THREE.RGFormat, THREE.HalfFloatType)
  texture.minFilter = texture.magFilter = THREE.LinearFilter
  texture.wrapS = THREE.RepeatWrapping
  texture.needsUpdate = true
  const N = 256, px = new Uint8Array(N * 4), stops = def.stops.map(([v, c]) => [v, parseColor(c)])
  for (let i = 0; i < N; i++) {
    const v = min + ((max - min) * i) / (N - 1)
    let k = 0
    while (k < stops.length - 2 && v > stops[k + 1][0]) k++
    const f = Math.min(1, Math.max(0, (v - stops[k][0]) / (stops[k + 1][0] - stops[k][0])))
    for (let ch = 0; ch < 3; ch++) px[i * 4 + ch] = stops[k][1][ch] + (stops[k + 1][1][ch] - stops[k][1][ch]) * f
    px[i * 4 + 3] = 255
  }
  const lut = new THREE.DataTexture(px, N, 1, THREE.RGBAFormat, THREE.UnsignedByteType)
  lut.colorSpace = THREE.SRGBColorSpace
  lut.minFilter = lut.magFilter = THREE.LinearFilter
  lut.needsUpdate = true
  return { texture, lut, geo: m, opacity: def.scalar?.opacity ?? 0.6, def, validMs: m.valid_ms }
}

// ─── Switching it on from the address ────────────────────────────────────────
export const PROOF_LAYERS = {
  sst: { name: 'Sea temperature', credit: { text: 'NOAA Coral Reef Watch', url: 'https://coralreefwatch.noaa.gov/product/5km/index_5km_sst.php' } },
  tracks: { name: 'Ship tracks, US waters', credit: { text: 'MarineCadastre AIS', url: 'https://hub.marinecadastre.gov/pages/vesseltraffic' } },
  seafloor: { name: 'Seafloor depth', credit: { text: 'GEBCO 2026 Grid', url: 'https://www.gebco.net/data-products/gridded-bathymetry-data' } },
}

/** Read `earth` and `layers` from the address and, if asked, give the scene a tiled Earth. Returns what is on, or null. */
export function tilesFromUrl(scene) {
  const q = new URLSearchParams(window.location.search)
  if (q.get('earth') !== 'tiles') return null
  const on = (q.get('layers') || '').split(',').map((v) => v.trim()).filter((v) => PROOF_LAYERS[v])
  const painters = [paintImagery]
  if (on.includes('seafloor')) painters.push(paintSeafloor)
  if (on.includes('tracks')) painters.push(paintTracks)
  const earth = scene.enableTiles((opts) => new TileEarth({ ...opts, painters, maxZoom: 10 }))
  let alive = true
  if (on.includes('sst')) loadWash().then((w) => { if (alive) earth.setWash(w); else { w.texture.dispose(); w.lut.dispose() } }).catch(() => {})
  return {
    earth,
    layers: on,
    credits: [{ name: 'Earth image', ...IMAGERY.credit }, ...on.map((id) => ({ name: PROOF_LAYERS[id].name, ...PROOF_LAYERS[id].credit }))],
    dispose() { alive = false },
  }
}
