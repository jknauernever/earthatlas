/**
 * EarthViews boat-level 360° imagery for /shoreline's Immersive Shoreline View (WaterView.jsx, track.js).
 *
 * Source (studied 2026-12-17, all public, no key; public by law, EV.law):
 *   scenes  ArcGIS point layer SCENES_Puget_Sound_1014 (18,530 scenes: sceneid, latitude, longitude, timestamp).
 *           Its yaw / pitch / roll fields are 0 on every record.
 *   images  krpano cube tiles on S3: <cdn>/<tour>/panos/<sceneid>.tiles/<face>/l<level>/<row>/l<level>_<face>_<row>_<col>.jpg
 *           faces f r b l u d; levels l1 512 px, l2 1024 px, l3 1834 px per face; 512 px tiles. No CORS headers, so
 *           they are shown as <img> on a CSS 3D cube (WebGL textures would need a relay).
 *   index   the prepared photos, one file (scripts/shoreline/earthviews-orient.mjs writes it; its header has the
 *           format): each photo's position, time, stretch, and its orientation measured from the picture: heading
 *           from where the sun sits, tilt from the sea horizon (about 4–5° on the big boat). The viewer levels the
 *           picture with the tilt (level.js) before anything is drawn over it. A photo whose sun could not be placed
 *           falls back to the track: the bearing across the photos ~12 m either side, which is 5–10° off on straight
 *           runs and 30–40° off where the boat turns.
 * Localhost reads sample tours from public/dev-data/shoreline-immersive/v2 (git-ignored). Production reads what the
 * shoreline-immersive-tours workflow publishes to Blob. With no published tour the view and its map row do not appear.
 */
import { SHOREFORM_GROUPS, SHOREFORM_GROUP_OF, PIN_SPECS, MODIFICATIONS, FISH_TIERS, FORAGE, DEFAULT_FISH_MODE } from '../shorelineLayers.js'

export const EV = {
  tour: 'san-juan-islands-09-24-2024',
  cdn: 'https://s3-us-west-2.amazonaws.com/cdn.fishviews.com/tours/',
  page: 'https://arcgis.earthviews.com/public/',
  // The law that created the survey (Chapter 465, Laws of 2023): Ecology must keep the imagery available to the public
  law: 'https://app.leg.wa.gov/billsummary?billnumber=5104&year=2023',
  credit: 'EarthViews Conservation Society and Washington Department of Ecology',
}
export const FACE_LEVELS = { l2: { size: 1024, tiles: 2 }, l3: { size: 1834, tiles: 4 } }
/** A photo's image tile; `scene` carries its tour's name and its number within the tour (n). */
export const tileUrl = (scene, face, level, row, col) =>
  `${EV.cdn}${scene.tour}/panos/${String(scene.n).padStart(5, '0')}.tiles/${face}/${level}/${row}/${level}_${face}_${row}_${col}.jpg`
export const sceneLink = (scene) => `${EV.page}${scene.tour}#${scene.n}`

const RAD = Math.PI / 180
const M_LAT = 110574
const mLng = (lat) => 111320 * Math.cos(lat * RAD)
/** [east, north] in meters from a scene to a lng/lat. */
export const toLocal = (s, lng, lat) => [(lng - s.lng) * mLng(s.lat), (lat - s.lat) * M_LAT]
const distM = (a, b) => Math.hypot(...toLocal(a, b.lng, b.lat))
const bearing = (a, b) => { const [e, n] = toLocal(a, b.lng, b.lat); return (Math.atan2(e, n) / RAD + 360) % 360 }
/** [lng, lat] `m` meters from a scene on compass bearing `deg`. */
export const offset = (s, deg, m) => [s.lng + (Math.sin(deg * RAD) * m) / mLng(s.lat), s.lat + (Math.cos(deg * RAD) * m) / M_LAT]

// ─── Tours ───
// EarthViews publishes the survey as many tours (one per outing; the survey is re-flown every two years). The site
// reads a manifest of the published tours and then only the tours near the view (scripts/shoreline/earthviews-publish.mjs
// writes both), so a newly published tour or year shows up with no code change.
//   A photo's id on the site = its tour's number × 100,000 + its number within the tour (tour 1014, photo 14578 →
//   101414578). It is what ?wv= carries. A bare photo number (under 100,000) is the first tour published, 1014.
const PROD = 'https://fxj3imydg9misw9w.public.blob.vercel-storage.com/shoreline/immersive/'
const BASE = import.meta.env.DEV ? '/dev-data/shoreline-immersive/v2/' : `${PROD}v2/`
const FIRST_TOUR = 1014
export const photoId = (no, n) => no * 100000 + n
export const normPhotoId = (id) => { const x = Number(id); return Number.isFinite(x) ? (x < 100000 ? photoId(FIRST_TOUR, x) : x) : null }
export const tourNoOf = (id) => Math.floor(normPhotoId(id) / 100000)

let manifestOnce = null
/** The published tours: { tours: [{ no, tour, year, from, to, photos, stretches, good, bbox: [w, s, e, n], file }], byNo: Map }. */
export function loadManifest() {
  return (manifestOnce ||= (async () => {
    const r = await fetch(`${BASE}manifest.json`)
    let m
    if (r.ok) m = await r.json()
    // Before the first many-tour publish, production has only the first tour's index
    else if (r.status === 404 && !import.meta.env.DEV) m = { tours: [{ no: FIRST_TOUR, tour: EV.tour, year: 2024, from: '2024-08-21', to: '2024-08-31', photos: 18530, bbox: [-123.1771, 48.4495, -122.9565, 48.6245], file: '../index.json' }] }
    else throw new Error(`Immersive Shoreline View manifest: ${r.status}`)
    m.byNo = new Map(m.tours.map((t) => [t.no, t]))
    return m
  })().catch((e) => { manifestOnce = null; throw e }))
}
export const loadOverview = () => fetch(`${BASE}overview.json`).then((r) => (r.ok ? r.json() : { type: 'FeatureCollection', features: [] }))

const tourCache = new Map()   // tour number → Promise of its photos
/**
 * One tour's photos, in order: [{ id, n, no, tour, year, lng, lat, ts, stretch, run, heading, sunHeading, trackHeading, tilt, q }].
 * `stretch` is unique across tours ("1014:9"); `run` is its unbroken run along the shore, { from, n } in tour numbers.
 */
export function loadTour(no) {
  if (!tourCache.has(no)) tourCache.set(no, (async () => {
    const t = (await loadManifest()).byNo.get(no)
    if (!t) throw new Error(`Immersive Shoreline View: no tour ${no}`)
    const r = await fetch(`${BASE}${t.file}`)
    if (!r.ok) throw new Error(`Immersive Shoreline View tour ${t.tour}: ${r.status}`)
    const x = await r.json()
    const scenes = []
    x.id.forEach((n, i) => {
      if (x.q[i] === 4) return   // its tiles did not load when the index was made
      scenes.push({ id: photoId(no, n), n, no, tour: t.tour, year: t.year, lng: x.lng[i], lat: x.lat[i], ts: x.t[i] * 1000, stretch: `${no}:${x.st[i]}`, run: x.stretches[x.st[i]] || { from: n, n: 1 },
        q: x.q[i], sunHeading: x.h[i] ?? null, tilt: x.a[i] != null ? [x.a[i], x.b[i]] : null })
    })
    // Course over ground at each photo: the bearing across the photos at least 12 m behind and ahead
    scenes.forEach((s, i) => {
      let a = i, b = i
      while (a > 0 && scenes[a - 1].stretch === s.stretch && distM(scenes[a], s) < 12) a--
      while (b < scenes.length - 1 && scenes[b + 1].stretch === s.stretch && distM(scenes[b], s) < 12) b++
      s.trackHeading = a === b ? 0 : bearing(scenes[a], scenes[b])
      s.heading = s.sunHeading ?? s.trackHeading
    })
    return scenes
  })().catch((e) => { tourCache.delete(no); throw e }))
  return tourCache.get(no)
}
const PAD = 0.004   // degrees, about 300–450 m: a tour this close to a box counts as in it
/** The published tours whose extent touches a box [w, s, e, n], nearest its middle first, at most `max`. */
export function toursIn(manifest, [w, s, e, n], max = 16) {
  const cx = (w + e) / 2, cy = (s + n) / 2
  return manifest.tours.filter((t) => t.bbox[0] - PAD < e && t.bbox[2] + PAD > w && t.bbox[1] - PAD < n && t.bbox[3] + PAD > s)
    .map((t) => ({ t, d: Math.hypot(Math.max(t.bbox[0] - cx, 0, cx - t.bbox[2]), Math.max(t.bbox[1] - cy, 0, cy - t.bbox[3])) }))
    .sort((a, b) => a.d - b.d || b.t.year - a.t.year).slice(0, max).map((x) => x.t)
}
/** Photos of several tours as one list, tours in number order (photos keep their order within a tour). */
export async function loadTours(nos) {
  const lists = await Promise.all([...new Set(nos)].sort((a, b) => a - b).map((no) => loadTour(no).catch(() => [])))
  return lists.flat()
}
/** One entry per stretch that has photos: { k, own: its photos in order }. */
export function byStretch(scenes) {
  const m = new Map()
  for (const s of scenes) { if (!m.has(s.stretch)) m.set(s.stretch, []); m.get(s.stretch).push(s) }
  return [...m.entries()].map(([k, own]) => ({ k, own }))
}

// ─── Friends layers drawn into the panorama (colors are the map's own) ───
export const WV_LAYERS = [
  { id: 'kelp', name: 'Bull kelp', color: '#B89A3A', area: true },
  { id: 'eelgrass', name: 'Eelgrass deep edge', color: '#12A38E' },
  { id: 'fish', name: 'Priority shorelines for fish', color: FISH_TIERS[2].color },
  ...FORAGE.map((f) => ({ id: f.id, name: f.name.replace('Smelt & sand lance — ', 'Forage fish: '), color: f.color, area: f.id === 'herring' })),
  { id: 'geology', name: 'Shoreline geology', color: SHOREFORM_GROUPS.pocket.color },
  { id: 'armor', name: 'Shoreline armoring', color: PIN_SPECS.armor.color },
  { id: 'structures', name: 'Docks, buoys and other structures', color: PIN_SPECS.dock.color },
  { id: 'parcels', name: 'Properties', color: '#F97316' },
]

const linesOf = (g) => (g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [])
const ringsOf = (g) => (g.type === 'Polygon' ? [g.coordinates[0]] : g.type === 'MultiPolygon' ? g.coordinates.map((p) => p[0]) : [])
/** Every Friends shape within `pad` meters of the scenes, as { layer, title, color, area, parts: [[lng,lat]…] }. */
// Several layers run along the same shoreline, so each is drawn as its own stripe a little above the last (meters above
// the water), the way the map gives each its own width: geology on the waterline, then armoring, fish, forage fish.
const LIFT = { geology: 0, armor: 0.5, fish: 1, fdoc: 1.5, fpot: 1.5 }
const FORAGE_OF = Object.fromEntries(FORAGE.map((f) => [f.h, f]))
export function nearbyShapes(data, scenes, pad = 500, fishMode = DEFAULT_FISH_MODE) {
  if (!data || !scenes.length) return []
  const lats = scenes.map((s) => s.lat), lngs = scenes.map((s) => s.lng), mid = scenes[scenes.length >> 1]
  const dLat = pad / M_LAT, dLng = pad / mLng(mid.lat)
  const box = [Math.min(...lngs) - dLng, Math.min(...lats) - dLat, Math.max(...lngs) + dLng, Math.max(...lats) + dLat]
  const inBox = (parts) => parts.some((p) => p.some(([x, y]) => x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3]))
  const out = []
  // layer doubles as the map's row id ('kelp', 'eelgrass', 'geology', 'armor'), which with props opens the feature's card
  const add = (layer, title, color, area, parts, props) => { if (parts.length && inBox(parts)) out.push({ layer, title, color, area, parts, props, up: LIFT[layer] || 0 }) }
  for (const f of data.habitat?.features || []) {
    if (!f.geometry) continue
    if (f.properties.h === 'hkb') add('kelp', 'Bull kelp', '#B89A3A', true, ringsOf(f.geometry), f.properties)
    else if (f.properties.h === 'hee') add('eelgrass', 'Eelgrass deep edge', '#12A38E', false, linesOf(f.geometry), f.properties)
    else if (FORAGE_OF[f.properties.h]) { const g = FORAGE_OF[f.properties.h], area = g.id === 'herring'; add(g.id, g.name, g.color, area, area ? ringsOf(f.geometry) : linesOf(f.geometry), f.properties) }
  }
  for (const f of data.geology?.features || []) {
    if (!f.geometry) continue
    const g = SHOREFORM_GROUPS[SHOREFORM_GROUP_OF[f.properties.PIAT_shoreforms]]
    add('geology', g ? g.label : 'Shoreline geology', g ? g.color : '#708090', false, linesOf(f.geometry), f.properties)
  }
  // Priority Shorelines for Fish, in the level and color of the map's current "Color by" choice
  for (const f of data.fish?.features || []) {
    if (!f.geometry) continue
    const t = FISH_TIERS[f.properties[`t_${fishMode}`]] || FISH_TIERS[1]
    add('fish', `Fish: ${t.label.toLowerCase()}`, t.color, false, linesOf(f.geometry), f.properties)
  }
  for (const f of data.armor?.features || []) if (f.geometry) add('armor', 'Shoreline armoring', PIN_SPECS.armor.color, false, linesOf(f.geometry), f.properties)
  return out
}

// Shoreline Modifications' point structures (the armor line is a shape above), each drawn as its map pin on a pole
const STRUCTURE_TITLES = { docks: 'Dock', buoys: 'Mooring buoy or float', ramps: 'Boat ramp', railway: 'Marine railway', groins: 'Groin', pilings: 'Pilings' }
/** Every point structure within `pad` meters of the scenes: { row, title, pin, lng, lat, props }. */
export function nearbyStructures(data, scenes, pad = 600) {
  if (!data || !scenes.length) return []
  const out = []
  for (const m of MODIFICATIONS) {
    if (m.line) continue
    for (const f of data[m.id]?.features || []) {
      if (f.geometry?.type !== 'Point') continue
      const [lng, lat] = f.geometry.coordinates
      if (scenes.some((s) => Math.hypot(...toLocal(s, lng, lat)) <= pad)) out.push({ row: m.id, title: STRUCTURE_TITLES[m.id] || m.name, pin: PIN_SPECS[m.pin], lng, lat, props: f.properties })
    }
  }
  return out
}

// ─── Projection: a point on the water, seen from `camH` meters above it, into the view ───
// look: compass bearing at the middle of the view (degrees); pitch: degrees above the horizon; focal: pixels.
// Camera space is [right, up, forward] in meters.
const NEAR = 1
function camSpace(e, n, v, up = 0) {
  const d = Math.hypot(e, n), th = Math.atan2(e, n) - v.look * RAD
  const x = Math.sin(th) * d, f1 = Math.cos(th) * d, y = up - v.camH
  const c = Math.cos(v.pitch * RAD), s = Math.sin(v.pitch * RAD)
  return [x, y * c - f1 * s, f1 * c + y * s]
}
const screen = (p, v) => [v.w / 2 + (v.focal * p[0]) / p[2], v.h / 2 - (v.focal * p[1]) / p[2]]
const cut = (a, b) => { const t = (NEAR - a[2]) / (b[2] - a[2]); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, NEAR] }
/** A line's visible runs as screen points (clipped where it passes behind the camera). */
function clipLine(cam) {
  const runs = []; let run = null
  for (let i = 0; i < cam.length; i++) {
    const p = cam[i], inP = p[2] >= NEAR, prev = cam[i - 1]
    if (i && (prev[2] >= NEAR) !== inP) { const c = cut(prev, p); if (inP) run = [c]; else { run.push(c); runs.push(run); run = null } }
    if (inP) { run ??= []; run.push(p) }
  }
  if (run?.length > 1) runs.push(run)
  return runs
}
function clipRing(cam) {
  const out = []
  for (let i = 0; i < cam.length; i++) {
    const a = cam[i], b = cam[(i + 1) % cam.length], inA = a[2] >= NEAR, inB = b[2] >= NEAR
    if (inA) out.push(a)
    if (inA !== inB) out.push(cut(a, b))
  }
  return out.length > 2 ? [out] : []
}
const LABEL_ALONG = { fdoc: 0.14, fish: 0.32, armor: 0.5, geology: 0.68, fpot: 0.86 }
const path = (pts, close) => pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('') + (close ? 'Z' : '')

/**
 * What to draw for one scene and view: [{ key, layer, title, color, area, d, dist, at }] nearest last.
 * d: SVG path; dist: meters to the shape's nearest point; at: where its label goes, on the part of it in view (or null).
 */
export function projectShapes(shapes, scene, v, maxDist = 400) {
  const out = []
  shapes.forEach((sh, k) => {
    let d = '', dist = Infinity, nearest = null
    const drawnRuns = []
    for (const part of sh.parts) {
      const local = part.map(([x, y]) => toLocal(scene, x, y))
      let any = false
      for (const [e, n] of local) { const m = Math.hypot(e, n); if (m <= maxDist) any = true; if (m < dist) { dist = m; nearest = [e, n] } }
      if (!any) continue
      const cam = local.map(([e, n]) => camSpace(e, n, v, sh.up || 0))
      for (const run of sh.area ? clipRing(cam) : clipLine(cam)) { const pts = run.map((p) => screen(p, v)); d += path(pts, sh.area); drawnRuns.push(pts) }
    }
    if (!d) return
    let at = null
    // The label follows the view: it sits on the part of the shape that is on screen, not at the shape's nearest point
    // (which is under the camera, out of view, whenever the boat is inside a kelp bed).
    // Lines that share a shoreline (geology, armoring, fish, forage fish) would all be labeled at the same spot, so,
    // like the map's pins (fish a third along, geology two thirds), each layer takes its own share of the way across.
    const L = 60, T = 70, Rt = v.w - 60, B = v.h - (v.labelFloor ?? 150)
    if (sh.area) {
      // Widest stretch of the area along a level a little below its top edge in view: always inside the shape
      let top = Infinity, bot = -Infinity
      for (const r of drawnRuns) for (const [, y] of r) { top = Math.min(top, y); bot = Math.max(bot, y) }
      top = Math.max(top, T); bot = Math.min(bot, B)
      let best = null
      if (bot - top > 6) for (const f of [0.3, 0.5, 0.7, 0.12]) {
        const y = top + f * (bot - top), xs = []
        for (const r of drawnRuns) for (let i = 0; i < r.length; i++) {
          const [x0, y0] = r[i], [x1, y1] = r[(i + 1) % r.length]
          if ((y0 > y) !== (y1 > y)) xs.push(x0 + (x1 - x0) * (y - y0) / (y1 - y0))
        }
        xs.sort((p, q) => p - q)
        for (let i = 0; i + 1 < xs.length; i += 2) {
          const x0 = Math.max(xs[i], L), x1 = Math.min(xs[i + 1], Rt)
          if (x1 - x0 > 40 && (!best || x1 - x0 > best.w)) best = { w: x1 - x0, at: [(x0 + x1) / 2, y] }
        }
        if (best) break
      }
      at = best ? best.at : null
    } else if (drawnRuns.length) {
      const share = LABEL_ALONG[sh.layer] ?? 0.5
      let lo = Infinity, hi = -Infinity
      const span = (x, y) => { if (x >= L && x <= Rt && y > 8 && y < B) { lo = Math.min(lo, x); hi = Math.max(hi, x) } }
      for (const r of drawnRuns) for (let i = 0; i < r.length; i++) {
        span(r[i][0], r[i][1])
        if (i) for (const ex of [L, Rt]) {   // where the line crosses the edges of the label area
          const [x0, y0] = r[i - 1], [x1, y1] = r[i]
          if ((x0 - ex) * (x1 - ex) < 0) span(ex, y0 + (y1 - y0) * (ex - x0) / (x1 - x0))
        }
      }
      at = null
      if (hi >= lo) {
        const tx = hi - lo > 120 ? lo + share * (hi - lo) : (lo + hi) / 2; let best = null
        for (const r of drawnRuns) for (let i = 1; i < r.length; i++) {
          const [x0, y0] = r[i - 1], [x1, y1] = r[i]
          if ((x0 - tx) * (x1 - tx) > 0 || x0 === x1) continue
          const y = y0 + (y1 - y0) * (tx - x0) / (x1 - x0)
          if (y > 8 && y < B && (!best || y > best[1])) best = [tx, y]   // the lowest crossing is the nearest stretch
        }
        at = best
      }
    }
    out.push({ key: sh.i ?? k, layer: sh.layer, title: sh.title, color: sh.color, area: sh.area, d, dist, at })
  })
  return out.sort((a, b) => b.dist - a.dist)
}
/**
 * Line of sight over the water. `shoreSegments` turns the shoreline (Friends' geology lines) into segments in meters
 * around a scene; `behindLand` says whether the straight line from the camera to a point crosses the shoreline more
 * than `slack` meters before reaching it, i.e. the point is on the far side of a headland or across a neck of land.
 */
export function shoreSegments(lines, scene, reach) {
  const segs = []
  for (const line of lines) {
    let prev = null
    for (const [lng, lat] of line) {
      const p = toLocal(scene, lng, lat)
      if (prev && (Math.hypot(...p) <= reach || Math.hypot(...prev) <= reach)) segs.push([prev[0], prev[1], p[0], p[1]])
      prev = p
    }
  }
  return segs
}
export function behindLand(segs, e, n, slack = 20, onLand = false) {
  const d = Math.hypot(e, n)
  if (d <= slack) return false
  const tMax = 1 - slack / d
  if (onLand) {
    // A photo taken ashore: the line of sight starts over land, so it must reach the water exactly once (the shore in
    // front of the camera) to end somewhere in view; with no crossing it only reaches that same shore close by.
    let count = 0
    for (const [x1, y1, x2, y2] of segs) {
      const rx = x2 - x1, ry = y2 - y1, den = e * ry - n * rx
      if (Math.abs(den) < 1e-9) continue
      const t = (x1 * ry - y1 * rx) / den, u = (x1 * n - y1 * e) / den
      if (t > 0 && t < tMax && u >= 0 && u <= 1) count++
    }
    return !(count === 1 || (count === 0 && d <= 60))
  }
  for (const [x1, y1, x2, y2] of segs) {
    const rx = x2 - x1, ry = y2 - y1, den = e * ry - n * rx
    if (Math.abs(den) < 1e-9) continue
    const t = (x1 * ry - y1 * rx) / den, u = (x1 * n - y1 * e) / den
    if (t > 0.02 && t < tMax && u >= 0 && u <= 1) return true
  }
  return false
}
/**
 * The shapes as seen from one scene: a line keeps only its runs with a clear line of sight (cut every 10 m or so), and
 * an area is dropped when most of its outline is behind land. Shapes wholly out of `reach` are dropped too.
 */
export function visibleShapes(shapes, scene, segs, reach, onLand = false, backside = null) {
  let onShore = false   // the shape being cut lies along the shore, so `backside` (seen from its land side) applies
  const seen = ([lng, lat]) => {
    if (onShore && backside?.(lng, lat)) return false
    const [e, n] = toLocal(scene, lng, lat); return Math.hypot(e, n) <= reach + 60 && !behindLand(segs, e, n, 20, onLand) }
  const out = []
  for (const sh of shapes) {
    const parts = []
    onShore = sh.layer in LIFT
    for (const part of sh.parts) {
      if (sh.area) { if (part.filter(seen).length * 2 >= part.length) parts.push(part); continue }
      let run = []
      const end = () => { if (run.length > 1) parts.push(run); run = [] }
      for (let i = 0; i < part.length; i++) {
        const a = part[i - 1], b = part[i]
        if (a) {   // points along the segment, so a long straight piece is cut where it goes behind land
          const [e1, n1] = toLocal(scene, a[0], a[1]), [e2, n2] = toLocal(scene, b[0], b[1]), k = Math.min(40, Math.ceil(Math.hypot(e2 - e1, n2 - n1) / 10))
          for (let j = 1; j < k; j++) { const p = [a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k]; if (seen(p)) run.push(p); else end() }
        }
        if (seen(b)) run.push(b); else end()
      }
      end()
    }
    if (parts.length) out.push({ ...sh, parts })
  }
  return out
}
/** The spot on the water under a screen point, in meters east/north of the camera: { e, n, dist }, or null for sky. */
export function groundAt([x, y], v) {
  const cx = (x - v.w / 2) / v.focal, cy = -(y - v.h / 2) / v.focal
  const c = Math.cos(v.pitch * RAD), s = Math.sin(v.pitch * RAD)
  const up = cy * c + s, fwd = -cy * s + c
  if (up > -0.004) return null   // within a quarter degree of the horizon: no usable distance
  const t = v.camH / -up, th = Math.atan2(cx * t, fwd * t) + v.look * RAD, dist = Math.hypot(cx * t, fwd * t)
  return { e: Math.sin(th) * dist, n: Math.cos(th) * dist, dist }
}
/** A point `up` meters above the water, on screen: { xy, dist } or null when it is behind the camera. */
export function projectPoint(scene, lng, lat, up, v) {
  const [e, n] = toLocal(scene, lng, lat), c = camSpace(e, n, v, up)
  return c[2] >= NEAR ? { xy: screen(c, v), dist: Math.hypot(e, n) } : null
}
/** The water within `r` meters of the camera, as an SVG path on screen (the distance fade's mask is built from these). */
export function groundDisc(r, v) {
  const cam = []
  for (let t = 0; t < 360; t += 4) cam.push(camSpace(Math.sin(t * RAD) * r, Math.cos(t * RAD) * r, v))
  return clipRing(cam).map((run) => path(run.map((p) => screen(p, v)), true)).join('')
}
/** How strongly something `d` meters away is drawn, for a view distance `far`: full to 40% of it, gone at `far`. */
export function fadeAt(d, far) {
  const t = Math.max(0, Math.min(1, (d - far * 0.4) / (far * 0.6)))
  return 1 - t * t * (3 - 2 * t)
}
export const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
export const compassOf = (deg) => COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8]
