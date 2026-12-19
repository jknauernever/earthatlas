/**
 * /shoreline's Immersive Shoreline View (?wv=<sceneid>): EarthViews' boat-level 360° photos filling the page, with
 * Friends' shoreline layers drawn into the picture. Source notes and the math: ./earthviews.js.
 * The track and the view cone are drawn on the map, which shows through a window at the bottom left.
 */
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { EV, FACE_LEVELS, WV_LAYERS, tileUrl, sceneLink, loadManifest, loadTour, loadTours, toursIn, normPhotoId, tourNoOf, byStretch, nearbyShapes, nearbyStructures, projectShapes, projectPoint, groundAt, toLocal, shoreSegments, behindLand, visibleShapes, groundDisc, fadeAt, offset, compassOf } from './earthviews.js'
import { waterfrontParcels } from './parcels.js'
import FilmDive, { Dome } from './FilmDive.jsx'
import { FILM_REACH } from './films.js'
import { pinDataUri, HABITAT_PINS } from '../../friends/habitatOverlay.js'
import { fetchParcelDetail } from '../propertyPopup.js'
import { PIN_SPECS } from '../shorelineLayers.js'
import { levelCss } from './level.js'
import s from './WaterView.module.css'

const S = 1024   // cube face, CSS px
// krpano cube faces → where each sits around the viewer (CSS: x right, y down, z toward the viewer)
const FACES = [['f', ''], ['r', 'rotateY(-90deg)'], ['b', 'rotateY(180deg)'], ['l', 'rotateY(90deg)'], ['u', 'rotateX(-90deg)'], ['d', 'rotateX(90deg)']]
const range = (n) => Array.from({ length: n }, (_, i) => i + 1)
const norm = (d) => ((d % 360) + 360) % 360

function Tiles({ scene, face, level }) {
  const { size, tiles } = FACE_LEVELS[level]
  return (
    <div className={s.tiles} style={{ width: size, height: size, transform: `scale(${S / size})` }}>
      {range(tiles).flatMap((row) => range(tiles).map((col) => (
        <img key={`${row}-${col}`} alt="" draggable={false} src={tileUrl(scene, face, level, row, col)} style={{ left: (col - 1) * 512, top: (row - 1) * 512 }} />
      )))}
    </div>
  )
}
// The six faces of one scene; the sharp level is added once the viewer has rested on the scene
const Cube = memo(function Cube({ scene, sharp }) {
  return FACES.map(([face, turn]) => (
    <div key={face} className={s.face} style={{ width: S, height: S, left: -S / 2, top: -S / 2, transform: `${turn} translateZ(${-(S / 2 - 0.5)}px)` }}>
      <Tiles scene={scene} face={face} level="l2" />
      {sharp && <Tiles scene={scene} face={face} level="l3" />}
    </div>
  ))
})

const FOV_MIN = 28, FOV_MAX = 110   // degrees across the view; 28° is about as far as the sharpest tiles hold up
const RANGES = [100, 150, 200, 300, 450, 600, 800]   // meters of shoreline data drawn; 300 to start
// A line's outline in the photo: dark around a bright color, light around a dark one (rocky shoreline's slate gray
// vanished into its dark outline over dark water).
const casing = (hex) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return 'rgba(15,23,42,0.75)'
  const n = parseInt(m[1], 16), lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255
  return lum < 0.45 ? 'rgba(255,255,255,0.9)' : 'rgba(15,23,42,0.75)'
}
// The map marks these lines with a pin along them (shorelineLayers.js LINE_PINS); in the photo the same pin sits on the line's label.
const LINE_PIN = { geology: 'shoreform', armor: 'armor', fish: 'fish' }
const SPIN = <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M12.5 11 A5.5 5.5 0 1 1 12.5 5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /><path d="M13.5 8.5 L12.6 11.6 L9.6 10.6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
const INSET = { w: 300, h: 210 }   // the map window at the bottom left of the photo, CSS px
const INSET_PHONE = { w: 132, h: 110 }, NARROW = 640   // below this width the layout is the phone one
const GLIDE_MS = 480
const TRACK = 'wv-track', CONE = 'wv-cone'
// Arriving from the map at a film site (ShorelineApp's startDive; design: option A, with C as the repeat version):
// the photo fades up out of the tilted map, the view settles on the dome, then tips down as the water closes over it
// The turn toward the dome (intro.swing, degrees, signed) carries on from the map's own turn; its time grows with its size
const INTRO = { full: { arrive: 1100, plunge: 1500 }, quick: { arrive: 400, plunge: 550 } }
const sweepMs = (deg) => (deg ? 2000 + Math.abs(deg) * 20 : 0)
const easeOut = (t) => t * (1.5 - 0.5 * t)
const DIVE_MS = 800   // the plunge from a click on a dome inside the view
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2)
const WV_HIT_LAYER = 'wv-pts'
export default function WaterView({ mapRef, styleLoads, data, start, target, cardHtml, parcelColor = '#F97316', fishMode, parcelReport, films = [], film = null, onFilm, intro = null, onScene, onClose }) {
  const [scenes, setScenes] = useState(null)
  const [error, setError] = useState(null)
  const [idx, setIdx] = useState(0)
  const [look, setLook] = useState(null)        // compass bearing at the middle of the view
  const [pitch, setPitch] = useState(-4)
  const [hfov, setHfov] = useState(95)
  const [nudge, setNudge] = useState(0)         // degrees added to the track heading (prototype tuning)
  const [camH, setCamH] = useState(2.5)         // camera height above the water, meters (prototype tuning)
  const [far, setFar] = useState(300)           // view distance, meters: things fade out toward it (prototype tuning)
  const [off, setOff] = useState(() => new Set())
  const [sharp, setSharp] = useState(false)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [tip, setTip] = useState(null)
  const [tuning, setTuning] = useState(false)   // the prototype's heading and camera-height sliders
  const [report, setReport] = useState(null)    // a property's report shown in the card: { fid, html, mount }
  const reportRef = useRef(null)
  const [spot, setSpot] = useState(null)        // the click-to-move marker under the cursor: { x, y, r, to }
  const [picked, setPicked] = useState(null)    // the feature whose card is open: a shape's index, or 's' + a structure's index
  const [parcels, setParcels] = useState(() => new Map())   // fid → { fid, pin, lng, lat, address? }: waterfront parcels found so far
  // The arrival from the map: { film, at, quick } as the view opened, and where it has got to
  const introRef = useRef(intro)
  const [introOn, setIntroOn] = useState(!!intro)
  const [rise, setRise] = useState(DIVE_MS)   // how long the water takes to close over the view, ms
  const [startAt, setStartAt] = useState(intro?.at || 0)
  const tween = useRef(null)
  const stageRef = useRef(null)
  const panelRef = useRef(null)
  const drag = useRef(null)
  const touches = useRef(new Map())   // pointers down on the photo; two of them pinch-zoom
  const pinch = useRef(null)
  const [ghost, setGhost] = useState(null)   // the photo just left, shown over the new one while it glides away
  const [layersOpen, setLayersOpen] = useState(false)   // phone layout: the layer checkboxes are behind a button

  useEffect(() => {
    let live = true
    // The photo's own tour first (the view opens on it), then the other tours around it
    const id = normPhotoId(start)
    loadTour(tourNoOf(id)).then((list) => {
      if (!live) return
      const i = list.findIndex((x) => x.id === id)
      setScenes(list); setIdx(i >= 0 ? i : list.length >> 1)
    }).catch(() => { if (live) setError('The Immersive Shoreline View photos did not load.') })
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const scene = scenes?.[idx]
  // Other tours near this photo (the next outing along the shore, another year's photos of the same shore) are loaded
  // as the view moves: checked again once it is 200 m from where they were last gathered.
  const toursAt = useRef(null)
  useEffect(() => {
    if (!scene || (toursAt.current && Math.hypot(...toLocal(toursAt.current, scene.lng, scene.lat)) < 200)) return undefined
    toursAt.current = scene
    let live = true
    const dy = 400 / 110574, dx = 400 / (111320 * Math.cos(scene.lat * Math.PI / 180))
    loadManifest().then((m) => {
      const nos = [scene.no, ...toursIn(m, [scene.lng - dx, scene.lat - dy, scene.lng + dx, scene.lat + dy], 8).map((t) => t.no)]
      return loadTours(nos)
    }).then((list) => {
      if (!live || !list.length) return
      setScenes((was) => {
        if (was && was.length === list.length && was[0]?.id === list[0]?.id) return was
        setIdx((i) => { const at = list.findIndex((x) => x.id === (was?.[i] || scene).id); return at >= 0 ? at : i })
        return list
      })
    }).catch(() => {})
    return () => { live = false }
  }, [scene?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  // Shoreline data is gathered around an anchor photo, far enough out to cover the longest data range from any photo
  // within 200 m of it; the anchor moves on once the view is more than 200 m away.
  const anchorRef = useRef(null)
  if (scene && (!anchorRef.current || Math.hypot(...toLocal(anchorRef.current, scene.lng, scene.lat)) > 200)) anchorRef.current = scene
  const anchor = scene ? anchorRef.current : null
  const shapes = useMemo(() => nearbyShapes(data, anchor ? [anchor] : [], 1100, fishMode).map((sh, i) => ({ ...sh, i })), [data, anchor, fishMode])
  // A card open on a shape or pin is closed when the anchor moves: the lists it pointed into are rebuilt
  useEffect(() => { setPicked(null) }, [anchor?.id])

  const structures = useMemo(() => nearbyStructures(data, anchor ? [anchor] : [], 800), [data, anchor])
  const pickedOf = picked == null ? null : picked[0] === 's' ? structures[Number(picked.slice(1))] : shapes[Number(picked)]
  const pickedHit = pickedOf ? { row: pickedOf.row || pickedOf.layer, props: pickedOf.props } : null

  // First view: toward the nearest Friends shape (the shore), level with the horizon
  useEffect(() => {
    if (look != null || !scene) return
    // Opened from a popup: face the item it was opened for
    // Arriving from the map's flight (a surface open): start facing the other way, and turn half a circle onto the first
    // view. A film dive starts short of its dome by the turn it has left.
    const first = (b) => { const it = introRef.current; if (it?.half) { it.end = norm(b); setLook(norm(b - 180)) } else setLook(norm(b - (it?.swing || 0))) }
    if (target) { const [e, n] = toLocal(scene, target.lng, target.lat); first(Math.atan2(e, n) * 180 / Math.PI); return }
    if (!shapes.length) { if (data) first(scene.heading); return }
    let best = null
    for (const sh of shapes) for (const part of sh.parts) for (const [x, y] of part) {
      const e = (x - scene.lng) * 111320 * Math.cos(scene.lat * Math.PI / 180), n = (y - scene.lat) * 110574, d = Math.hypot(e, n)
      if (!best || d < best.d) best = { d, b: Math.atan2(e, n) * 180 / Math.PI }
    }
    first(best ? best.b : scene.heading)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene, shapes, data])

  useEffect(() => { if (scene) onScene?.(scene.id) }, [scene?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  // The glide between photos, as in Street View: the photo just left stays on top for a moment, growing toward the
  // spot we moved to (or shrinking away, for a move backward) as it fades, so the move reads as travel, not a cut.
  const last = useRef(null)
  useLayoutEffect(() => {
    const from = last.current
    last.current = scene || null
    if (!scene || !from || from.id === scene.id || from.year !== scene.year) return undefined
    const [e, n] = toLocal(from, scene.lng, scene.lat), dist = Math.hypot(e, n)
    if (dist > 400) return undefined
    setGhost({ scene: from, bearing: Math.atan2(e, n) * 180 / Math.PI, dist, key: `${from.id}>${scene.id}` })
    const t = setTimeout(() => setGhost(null), GLIDE_MS + 40)
    return () => clearTimeout(t)
  }, [scene?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  // Sharper tiles once the viewer has stayed on a scene
  useEffect(() => { setSharp(false); const t = setTimeout(() => setSharp(true), 700); return () => clearTimeout(t) }, [scene?.id])

  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [scenes])

  // Stepping stays inside the stretch; the view's compass direction and zoom carry over
  // The photo one step along (d = 1 forward, -1 back) as an index: the next in this run, or, at the run's end, the
  // nearest photo of another run of the same year within 45 m (the next outing along the shore).
  const neighbor = (d) => {
    const here = scenes?.[idx]
    if (!here) return -1
    if (scenes[idx + d]?.stretch === here.stretch) return idx + d
    let best = -1, bd = 45
    scenes.forEach((x, i) => {
      if (x.stretch === here.stretch || x.year !== here.year) return
      const m = Math.hypot(...toLocal(here, x.lng, x.lat))
      if (m < bd) { bd = m; best = i }
    })
    return best
  }
  // The same spot in another survey year: per other year, the nearest photo within 40 m, newest first
  const otherYears = useMemo(() => {
    const here = scenes?.[idx], near = new Map()
    if (!here) return []
    scenes.forEach((x, i) => {
      if (x.year === here.year || Math.abs(x.lat - here.lat) > 0.0005) return
      const m = Math.hypot(...toLocal(here, x.lng, x.lat))
      if (m <= 40 && (!near.has(x.year) || m < near.get(x.year).m)) near.set(x.year, { year: x.year, i, m })
    })
    return [...near.values()].sort((a, b) => b.year - a.year)
  }, [scenes, idx])
  const canStep = (d) => neighbor(d) >= 0
  const turn = (d) => setLook((l) => norm((l ?? scenes?.[idx]?.heading ?? 0) + d * hfov / 4))
  const zoom = (d) => setHfov((f) => Math.max(FOV_MIN, Math.min(FOV_MAX, f * d)))
  const reach = (d) => setFar((f) => RANGES[Math.max(0, Math.min(RANGES.length - 1, RANGES.indexOf(f) + d))])
  const step = (d) => { const to = neighbor(d); if (to >= 0) setIdx(to) }
  useEffect(() => {
    const onKey = (e) => {
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return
      const act = { ArrowUp: () => stepFacing(1), ArrowDown: () => stepFacing(-1), ArrowLeft: () => turn(-1), ArrowRight: () => turn(1), '+': () => zoom(1 / 1.3), '=': () => zoom(1 / 1.3), '-': () => zoom(1.3) }[e.key]
      if (e.key === 'Escape') { if (report || picked != null) { setReport(null); setPicked(null) } else onClose?.(); return }
      if (act) { e.preventDefault(); act() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })   // every render: the handlers read the current scene and zoom

  // ─── The track and the view cone on the map ───
  const lookNow = look ?? scene?.heading ?? 0
  const narrow = size.w > 0 && size.w < NARROW
  const inset = narrow ? INSET_PHONE : INSET
  useEffect(() => {
    const map = mapRef.current
    if (!map || !scenes) return
    const track = { type: 'FeatureCollection', features: [
      ...byStretch(scenes).map(({ own }) => ({ type: 'Feature', properties: { kind: 'line' }, geometry: { type: 'LineString', coordinates: own.map((x) => [x.lng, x.lat]) } })),
      ...scenes.map((x, i) => ({ type: 'Feature', properties: { kind: 'pt', i, id: x.id }, geometry: { type: 'Point', coordinates: [x.lng, x.lat] } })),
    ] }
    if (!map.getSource(TRACK)) {
      map.addSource(TRACK, { type: 'geojson', data: track })
      map.addSource(CONE, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      map.addLayer({ id: 'wv-line', type: 'line', source: TRACK, filter: ['==', ['get', 'kind'], 'line'], paint: { 'line-color': '#ffffff', 'line-width': 1.5, 'line-opacity': 0.7 } })
      map.addLayer({ id: 'wv-cone-fill', type: 'fill', source: CONE, paint: { 'fill-color': '#38bdf8', 'fill-opacity': 0.28 } })
      map.addLayer({ id: 'wv-cone-line', type: 'line', source: CONE, paint: { 'line-color': '#38bdf8', 'line-width': 1.5 } })
      map.addLayer({ id: WV_HIT_LAYER, type: 'circle', source: TRACK, filter: ['==', ['get', 'kind'], 'pt'],
        paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 13, 1.5, 17, 4.5], 'circle-color': '#ffffff', 'circle-stroke-color': '#0f172a', 'circle-stroke-width': 1 } })
      map.addLayer({ id: 'wv-here', type: 'circle', source: CONE, filter: ['==', ['geometry-type'], 'Point'],
        paint: { 'circle-radius': 6, 'circle-color': '#38bdf8', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2 } })
    }
    const click = (e) => { const f = e.features?.[0]; if (f) setIdx(f.properties.i) }
    const enter = () => { map.getCanvas().style.cursor = 'pointer' }
    const leave = () => { map.getCanvas().style.cursor = '' }
    map.on('click', WV_HIT_LAYER, click); map.on('mouseenter', WV_HIT_LAYER, enter); map.on('mouseleave', WV_HIT_LAYER, leave)
    return () => {
      map.off('click', WV_HIT_LAYER, click); map.off('mouseenter', WV_HIT_LAYER, enter); map.off('mouseleave', WV_HIT_LAYER, leave)
    }
  }, [mapRef, scenes, styleLoads])
  useEffect(() => () => {
    const map = mapRef.current
    if (!map?.getStyle?.()) return
    for (const id of ['wv-here', WV_HIT_LAYER, 'wv-cone-line', 'wv-cone-fill', 'wv-line']) if (map.getLayer(id)) map.removeLayer(id)
    for (const id of [TRACK, CONE]) if (map.getSource(id)) map.removeSource(id)
  }, [mapRef])
  useEffect(() => {
    const map = mapRef.current, src = map?.getSource(CONE)
    if (!src || !scene) return
    const arc = []
    for (let a = -hfov / 2; a <= hfov / 2 + 0.01; a += hfov / 12) arc.push(offset(scene, lookNow + a, 90))
    const here = [scene.lng, scene.lat]
    src.setData({ type: 'FeatureCollection', features: [
      { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[here, ...arc, here]] } },
      { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: here } },
    ] })
  }, [mapRef, scene, lookNow, hfov, styleLoads, scenes])
  // The inset map: the page's own map shows through a window at the bottom left of the photo, so the map is padded
  // to put the scene in the middle of that window. The padding is taken off again when the view closes.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !scene) return
    const box = map.getContainer().getBoundingClientRect()
    map.easeTo({ center: [scene.lng, scene.lat], zoom: map.getZoom() < 15 ? 16 : map.getZoom(), duration: 350,
      padding: { left: 0, bottom: 0, top: Math.max(0, box.height - inset.h), right: Math.max(0, box.width - inset.w) } })
  }, [mapRef, scene, inset.w]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { mapRef.current?.easeTo({ padding: { left: 0, right: 0, top: 0, bottom: 0 }, duration: 0 }) }, [mapRef])

  // ─── Waterfront parcels: found in the map's parcel tiles as they load; each one's street address from its detail shard ───
  const parcelsRef = useRef(parcels)
  parcelsRef.current = parcels
  useEffect(() => {
    const map = mapRef.current
    if (!map || !scenes || !shapes.length || !scene) return
    // Measured around the anchor photo
    const ref = anchor, shore = shapes.filter((sh) => sh.layer === 'geology').flatMap((sh) => sh.parts)
    const scan = () => {
      const found = waterfrontParcels(map, ref, shore, parcelsRef.current)
      if (!found.size) return
      setParcels((old) => new Map([...old, ...found]))
      for (const p of found.values()) {
        fetchParcelDetail(p.fid).then((rec) => {
          const address = rec?.ad?.[0]?.FULLADDR || null
          setParcels((old) => (old.has(p.fid) ? new Map(old).set(p.fid, { ...old.get(p.fid), address, loaded: true }) : old))
        })
      }
    }
    map.on('idle', scan)
    scan()
    return () => map.off('idle', scan)
  }, [mapRef, scenes, shapes, styleLoads, anchor?.id])

  // ─── Looking around ───
  const perPx = size.w ? hfov / size.w : 0.1
  const spread = () => { const [a, b] = [...touches.current.values()]; return Math.hypot(a.x - b.x, a.y - b.y) }
  const onDown = (e) => {
    if (introOn) { skipIntro(); return }   // any press skips the arrival and goes straight to the film
    touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    // A second finger: pinch to zoom, and the first finger's look-around or tap is called off
    if (touches.current.size === 2) { pinch.current = { d: spread(), hfov }; drag.current = null; e.currentTarget.setPointerCapture(e.pointerId); return }
    drag.current = { touch: e.pointerType === 'touch',  x: e.clientX, y: e.clientY, look: lookNow, pitch, key: e.target?.dataset?.k, parcel: e.target?.dataset?.p, film: e.target?.dataset?.f, go: e.target?.dataset?.go, moved: false }; e.currentTarget.setPointerCapture(e.pointerId); setTip(null); setSpot(null) }
  const onMove = (e) => {
    if (touches.current.has(e.pointerId)) touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pinch.current) { if (touches.current.size === 2) setHfov(Math.max(FOV_MIN, Math.min(FOV_MAX, pinch.current.hfov * pinch.current.d / Math.max(1, spread())))); return }
    const d = drag.current
    if (d && !d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < (d.touch ? 9 : 4)) return
    if (d) { d.moved = true; setLook(norm(d.look - (e.clientX - d.x) * perPx)); setPitch(Math.max(-75, Math.min(75, d.pitch + (e.clientY - d.y) * perPx))); return }
    const t = e.target?.dataset?.tip
    const box = stageRef.current.getBoundingClientRect()
    const xy = [e.clientX - box.left, e.clientY - box.top], j = t || e.target?.dataset?.f != null || e.target?.dataset?.k != null || e.target?.dataset?.p != null ? null : jumpAt(xy)
    setSpot(j ? (j.at ? { x: j.at.xy[0], y: j.at.xy[1], r: Math.max(9, Math.min(44, 1500 / j.at.dist)), to: j.to } : { x: xy[0], y: xy[1], r: Math.max(9, Math.min(44, 1500 / j.g.dist)), to: j.to }) : null)
    setTip(t ? { text: t, x: e.clientX - box.left, y: e.clientY - box.top } : null)
  }
  // A press that did not move is a click: on a shape it opens that feature's card, elsewhere it closes the card
  const onUp = (e) => { touches.current.delete(e.pointerId); if (pinch.current) { if (!touches.current.size) pinch.current = null; drag.current = null; return }
    const d = drag.current; drag.current = null; if (!d || d.moved) return
    if (d.go) { setPicked(null); step(Number(d.go)); return }
    if (d.film != null) { setPicked(null); setReport(null); plunge(Number(d.film), DIVE_MS); return }
    const p = d.parcel != null ? parcels.get(Number(d.parcel)) : null
    if (p) { setPicked(null); openReport(p); return }
    if (report) { setReport(null); if (d.key == null) return }
    if (d.key != null || picked != null) { setPicked(d.key ?? null); return }
    // Open water: go to the scene nearest the spot that was clicked
    const box = stageRef.current.getBoundingClientRect(), j = jumpAt([e.clientX - box.left, e.clientY - box.top])
    if (j?.to != null) setIdx(j.to)
  }
  const onCancel = (e) => { touches.current.delete(e.pointerId); if (!touches.current.size) pinch.current = null; drag.current = null }
  // A property tag opens that property's report in the card (the map's own popup would be hidden under the photo)
  const openReport = (p) => {
    setReport({ fid: p.fid, html: '<div class="fp"><div class="fp-body"><div class="fp-sub">Loading property report…</div></div></div>' })
    parcelReport?.(p.fid, { lng: p.lng, lat: p.lat }).then((r) => setReport((cur) => (cur?.fid === p.fid ? { fid: p.fid, ...r } : cur)))
  }
  useEffect(() => (report?.mount && reportRef.current ? report.mount(reportRef.current) : undefined), [report])
  // The wheel, handled before the map's own listener sees it (the panel sits inside the map): over the details card it
  // scrolls the card, elsewhere on the photo it zooms the photo, and the map underneath never zooms.
  const cardRef = useRef(null)
  useEffect(() => {
    const el = panelRef.current
    if (!el) return
    const onWheel = (e) => {
      e.stopPropagation()
      if (cardRef.current?.contains(e.target) || !stageRef.current?.contains(e.target)) return
      e.preventDefault()
      setHfov((f) => Math.max(FOV_MIN, Math.min(FOV_MAX, f * (e.deltaY > 0 ? 1.08 : 1 / 1.08))))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [scenes])

  const focal = size.w ? size.w / 2 / Math.tan((hfov * Math.PI) / 360) : 500
  // The shoreline around this scene, for hiding tags and pins that sit behind land from here
  const shore = useMemo(() => (scene ? shoreSegments(shapes.filter((sh) => sh.layer === 'geology').flatMap((sh) => sh.parts), scene, far + 60) : []), [shapes, scene, far])
  // How far the camera stands on a parcel's water side, in meters along the line running out from its shoreline
  // (negative: on the land side). A waterfront is in view only from its own water side.
  const seaward = (p) => { const [e, n] = toLocal(scene, p.lng, p.lat); return p.inland ? e * p.inland[0] + n * p.inland[1] : 0 }
  // A photo taken ashore: the camera is on the land side of the nearest waterfront lot (within 80 m)
  const onLand = useMemo(() => {
    if (!scene) return false
    let best = null
    for (const p of parcels.values()) { const d = Math.hypot(...toLocal(scene, p.lng, p.lat)); if (p.inland && d < 80 && (!best || d < best.d)) best = { d, p } }
    return !!best && seaward(best.p) < -4
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene, parcels])
  // Seen from behind: a spot on the shore is hidden when the nearest waterfront lot (within 60 m of it) has the camera
  // on its land side, as with the far shore of a peninsula. With no lot that close there is no verdict.
  const lots = useMemo(() => [...parcels.values()].filter((p) => p.inland), [parcels])
  const backside = (lng, lat) => {
    const mLng = 111320 * Math.cos(lat * Math.PI / 180)
    let best = null, bd = 60
    for (const p of lots) { const d = Math.hypot((p.lng - lng) * mLng, (p.lat - lat) * 110574); if (d < bd) { bd = d; best = p } }
    if (!best) return false
    const [e, n] = toLocal(scene, lng, lat)
    return e * best.inland[0] + n * best.inland[1] < -3
  }
  const hidden = (lng, lat) => backside(lng, lat) || behindLand(shore, ...toLocal(scene, lng, lat), 20, onLand)
  // A lot's tag shows when the camera is on its water side and not looking along its shoreline edge-on
  const faces = (p) => { const d = Math.hypot(...toLocal(scene, p.lng, p.lat)); return p.inland && seaward(p) > Math.max(3, d * 0.17) }

  // Lines and areas as seen from this scene: nothing behind a headland
  const inSight = useMemo(() => (scene ? visibleShapes(shapes, scene, shore, far, onLand, backside) : []), [shapes, scene, shore, far, onLand, lots]) // eslint-disable-line react-hooks/exhaustive-deps
  const drawn = useMemo(() => {
    if (!scene || !size.w) return []
    return projectShapes(inSight.filter((sh) => !off.has(sh.layer)), scene, { look: lookNow, pitch, camH, focal, w: size.w, h: size.h }, far)
  }, [inSight, off, scene, lookNow, pitch, camH, focal, size, far])
  // The distance fade for shapes: rings of water around the camera, each drawn a step fainter than the one inside it
  const fog = useMemo(() => {
    if (!scene || !size.w) return []
    const v = { look: lookNow, pitch, camH, focal, w: size.w, h: size.h }, steps = 10
    const rAt = (k) => far * (1 - (0.6 * k) / steps)
    return Array.from({ length: steps + 1 }, (_, k) => { const g = Math.round(255 * (k === steps ? 1 : fadeAt((rAt(k) + rAt(k + 1)) / 2, far))); return { r: rAt(k), d: groundDisc(rAt(k), v), fill: `rgb(${g},${g},${g})` } })
  }, [scene, lookNow, pitch, camH, focal, size, far])
  // One label per shape at its nearest point, nearest first, skipping any that would overlap
  const labels = useMemo(() => {
    const kept = []
    for (const sh of [...drawn].reverse()) {
      if (!sh.at || kept.length >= 8 || fadeAt(sh.dist, far) < 0.35) continue
      const pin = PIN_SPECS[LINE_PIN[sh.layer]] || HABITAT_PINS[sh.layer] || null
      const text = `${sh.title} · ${Math.round(sh.dist)} m`, w = text.length * 6.4 + 14 + (pin ? 20 : 0)
      const box = { x: sh.at[0] - w / 2, y: sh.at[1] - 30, w, h: 20 }
      if (kept.some((k) => box.x < k.x + k.w && box.x + box.w > k.x && box.y < k.y + k.h && box.y + box.h > k.y)) continue
      kept.push({ ...box, text, pin, color: sh.color, key: sh.key, at: sh.at, fade: fadeAt(sh.dist, far) })
    }
    return kept
  }, [drawn, far])

  // Parcel markers: a pole standing on each parcel's waterfront with its street address on a tag; tags that would
  // overlap are raised on taller poles, and a far one with no room left is left out. Nearest drawn last (on top).
  const markers = useMemo(() => {
    if (!scene || !size.w || off.has('parcels')) return []
    const v = { look: lookNow, pitch, camH, focal, w: size.w, h: size.h }, kept = []
    const near = [...parcels.values()].filter((p) => faces(p) && !hidden(p.lng, p.lat)).map((p) => ({ p, foot: projectPoint(scene, p.lng, p.lat, 0, v) }))
      .filter((m) => m.foot && fadeAt(m.foot.dist, far) > 0.12 && m.foot.xy[0] > -40 && m.foot.xy[0] < size.w + 40).sort((a, b) => a.foot.dist - b.foot.dist)
    for (const { p, foot } of near) {
      const text = p.address || (p.loaded ? `Parcel ${p.pin}` : '…'), w = Math.max(44, text.length * 6.6 + 18), h = 24
      for (let up = 10; up <= 46; up += 6) {
        const top = projectPoint(scene, p.lng, p.lat, up, v)
        if (!top) break
        const box = { x: top.xy[0] - w / 2, y: top.xy[1] - h, w, h }
        if (kept.some((k) => box.x < k.x + k.w + 4 && box.x + box.w + 4 > k.x && box.y < k.y + k.h + 3 && box.y + box.h + 3 > k.y)) continue
        if (box.y < 4) box.y = 4
        kept.push({ ...box, fid: p.fid, text, foot: foot.xy, top: top.xy, dist: foot.dist })
        break
      }
    }
    return kept.reverse()
  }, [parcels, off, scene, lookNow, pitch, camH, focal, size, far, shore, onLand])

  // Moving between views, as in Street View: chevrons on the water near the bottom of the picture point to the next
  // and the previous scene, and a click on open water goes to the scene nearest that spot. Direction and zoom carry over
  // (the view is held as a compass bearing, not as a turn from the boat's bow).
  const view = { look: lookNow, pitch, camH, focal, w: size.w, h: size.h }
  const moves = useMemo(() => {
    if (!scene || !size.w) return []
    return [[1, 'Next view'], [-1, 'Previous view']].map(([d, label]) => {
      const to = scenes[neighbor(d)]
      if (!to) return null
      const [e, n] = toLocal(scene, to.lng, to.lat), rel = Math.atan2(e, n) * 180 / Math.PI - lookNow, r = rel * Math.PI / 180
      return { d, label, rel, x: size.w / 2 + Math.sin(r) * 62, y: size.h - (narrow ? inset.h + 120 : Math.max(210, size.h * 0.28)) - Math.cos(r) * 24, dist: Math.hypot(e, n) }
    }).filter(Boolean)
  }, [scenes, idx, scene, lookNow, size, narrow])
  // Up and Down go forward and back the way the view faces: forward is whichever neighbor lies ahead of the view
  const stepFacing = (sign) => {
    const ranked = moves.map((m) => ({ d: m.d, ahead: Math.cos(m.rel * Math.PI / 180) * sign })).filter((m) => m.ahead > 0).sort((a, b) => b.ahead - a.ahead)
    if (ranked.length) step(ranked[0].d)
  }
  // The scene a click at this screen point would go to: the one in this stretch nearest the spot on the water
  const jumpAt = (xy) => {
    const g = scene && size.w ? groundAt(xy, view) : null
    if (!g || g.dist > 600) return null
    let best = null
    scenes.forEach((x, i) => {
      if (x.year !== scene.year || i === idx) return
      const [e, n] = toLocal(scene, x.lng, x.lat), m = Math.hypot(e - g.e, n - g.n)
      if (m < g.dist * 0.8 && (!best || m < best.m)) best = { i, m }
    })
    // Where that photo sits on screen: the ring is drawn there, so the view lands where the ring was
    const at = best ? projectPoint(scene, scenes[best.i].lng, scenes[best.i].lat, 0, view) : null
    return { g, to: best ? best.i : null, at: at && at.xy[0] > 0 && at.xy[0] < size.w && at.xy[1] > 0 && at.xy[1] < size.h ? at : null }
  }

  // Structure pins: the map's own pin on a short pole standing at the structure, nearest drawn last (on top)
  const pins = useMemo(() => {
    if (!scene || !size.w || off.has('structures')) return []
    const v = { look: lookNow, pitch, camH, focal, w: size.w, h: size.h }
    return structures.map((st, j) => (hidden(st.lng, st.lat) ? { st, j } : { st, j, foot: projectPoint(scene, st.lng, st.lat, 0, v), top: projectPoint(scene, st.lng, st.lat, 5, v) }))
      .filter((m) => m.foot && m.top && fadeAt(m.foot.dist, far) > 0.12 && m.foot.xy[0] > -30 && m.foot.xy[0] < size.w + 30)
      .sort((a, b) => b.foot.dist - a.foot.dist)
  }, [structures, off, scene, lookNow, pitch, camH, focal, size, far, shore, onLand, lots])

  // 360° film sites (films.js): a dome floating on the water where each film was shot, seen from up to 1.5 km and
  // larger as you near it; the nearest is drawn last (on top). A click dives under and plays the film.
  const domes = useMemo(() => {
    if (!scene || !size.w || !films.length) return []
    const v = { look: lookNow, pitch, camH, focal, w: size.w, h: size.h }
    return films.map((f) => ({ f, at: projectPoint(scene, f.lng, f.lat, 0, v) }))
      .filter((m) => m.at && m.at.dist < FILM_REACH && m.at.xy[0] > -80 && m.at.xy[0] < size.w + 80)
      .map((m) => ({ ...m, r: Math.max(18, Math.min(58, 4500 / Math.max(m.at.dist, 20))), y: Math.min(m.at.xy[1], size.h - 150) }))
      .sort((a, b) => b.at.dist - a.at.dist)
  }, [films, scene, lookNow, pitch, camH, focal, size])
  const diving = film != null ? films.find((f) => f.id === film) : null
  // ─── Going under: the view tips down toward the water and closes in while the film's water rises over it ───
  const animate = (ms, step, done, ease = easeInOut) => {
    cancelAnimationFrame(tween.current)
    if (ms <= 0 || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { step(1); done?.(); return }
    const t0 = performance.now()
    const tick = (now) => { const t = Math.min(1, (now - t0) / ms); step(ease(t)); if (t < 1) tween.current = requestAnimationFrame(tick); else done?.() }
    tween.current = requestAnimationFrame(tick)
  }
  const plunge = (id, ms, at = 0) => {
    const p0 = pitch, f0 = hfov
    setRise(ms); setStartAt(at); onFilm?.(id)
    animate(ms, (t) => { setPitch(p0 + (-44 - p0) * t); setHfov(f0 + (60 - f0) * t) }, () => { setPitch(-4); setHfov(95); setIntroOn(false) })
  }
  const skipIntro = () => {
    const it = introRef.current
    cancelAnimationFrame(tween.current); clearTimeout(tween.wait)
    if (it?.film == null) { if (it?.end != null) setLook(it.end); setIntroOn(false); return }   // a surface open: straight to its first view
    setIntroOn(false); setPitch(-4); setHfov(95); setRise(300); setStartAt(it?.at || 0); onFilm?.(it.film)
  }
  // The arrival's steps, once the photo and the first look direction are there
  const introReady = introOn && !!scene && look != null && size.w > 0
  useEffect(() => {
    if (!introReady) return undefined
    const it = introRef.current, T = INTRO[it.quick ? 'quick' : 'full'], from = look
    // A surface open turns half a circle onto its first view; a film dive turns to its dome and goes under
    const around = !!it.half
    const swing = around ? 180 : it.swing || 0
    const done = () => (it.film == null ? setIntroOn(false) : plunge(it.film, T.plunge, it.at || 0))
    // The full arrival starts turning at once (the map was already turning); the quick one waits for the photo, then goes under
    tween.wait = setTimeout(() => {
      animate(around ? 3800 : sweepMs(swing), (t) => setLook(norm(from + swing * t)), done, easeOut)
    }, it.quick ? T.arrive : 0)
    return () => { clearTimeout(tween.wait) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [introReady])
  useEffect(() => () => { cancelAnimationFrame(tween.current); clearTimeout(tween.wait) }, [])

  if (error) return <div className={s.panel}><div className={s.msg}>{error}</div></div>
  if (!scene) return introRef.current ? null : <div className={s.panel}><div className={s.msg}>Loading the view from the water…</div></div>
  const yaw = lookNow - scene.heading - nudge   // the view's turn from the panorama's front
  const run = scene.run
  const date = new Date(scene.ts).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' })
  return (
    <div className={`${s.panel} ${report || pickedHit ? s.hasCard : ''} ${diving ? s.diving : ''} ${introRef.current ? (introRef.current.quick ? s.arriveQuick : s.arrive) : ''} ${introOn ? s.intro : ''}`} ref={panelRef} style={{ '--iw': `${inset.w}px`, '--ih': `${inset.h}px` }}>
      <div className={s.stage} ref={stageRef} style={{ perspective: `${focal}px` }}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onCancel} onPointerLeave={() => { setTip(null); setSpot(null) }}>
        <div className={s.cube} style={{ transform: `translateZ(${focal}px) rotateX(${pitch}deg) rotateY(${yaw}deg)${scene.tilt ? ' ' + levelCss(scene.tilt[0], scene.tilt[1]) : ''}` }}>
          <Cube scene={scene} sharp={sharp} />
        </div>
        {ghost && (() => {
          // Where the place we moved to sat in the old view: the ghost grows toward it; behind the view, it shrinks away
          const rel = ((ghost.bearing - lookNow + 540) % 360) - 180, ahead = Math.abs(rel) < 90
          const ox = ahead ? Math.max(0, Math.min(100, 50 + (Math.tan(rel * Math.PI / 180) * focal / (size.w || 1)) * 100)) : 50
          const to = ahead ? 1 + Math.min(1.4, ghost.dist / 14) : 1 / (1 + Math.min(0.6, ghost.dist / 30))
          return (
            <div key={ghost.key} className={s.ghost} style={{ perspective: `${focal}px`, transformOrigin: `${ox}% 55%`, '--to': to, animationDuration: `${GLIDE_MS}ms` }}>
              <div className={s.cube} style={{ transform: `translateZ(${focal}px) rotateX(${pitch}deg) rotateY(${lookNow - ghost.scene.heading - nudge}deg)${ghost.scene.tilt ? ' ' + levelCss(ghost.scene.tilt[0], ghost.scene.tilt[1]) : ''}` }}>
                <Cube scene={ghost.scene} sharp={false} />
              </div>
            </div>
          )
        })()}
        <svg key={scene.id} className={s.overlay} width={size.w} height={size.h}>
          <defs>
            <mask id="wv-fog" maskUnits="userSpaceOnUse" x="0" y="0" width={size.w} height={size.h}>
              {fog.map((f) => <path key={f.r} d={f.d} fill={f.fill} />)}
            </mask>
          </defs>
          <g mask="url(#wv-fog)">
          {drawn.map((sh) => (sh.area
            ? <g key={sh.key}>
              {/* An area's inside lets clicks through to the water (click-to-move); its outline and label open its card */}
              <path d={sh.d} fill={sh.color} fillOpacity={picked === String(sh.key) ? 0.55 : 0.38} stroke={picked === String(sh.key) ? '#fff' : sh.color} strokeWidth={picked === String(sh.key) ? 2.5 : 1.5} style={{ pointerEvents: 'none' }} />
              <path className={s.hit} d={sh.d} fill="none" stroke="transparent" strokeWidth="14" data-k={sh.key} data-tip={`${sh.title} · ${Math.round(sh.dist)} m away · click for details`} />
            </g>
            : <g key={sh.key}>
              <path d={sh.d} fill="none" stroke={picked === String(sh.key) ? '#fff' : casing(sh.color)} strokeWidth={picked === String(sh.key) ? 8 : 6} strokeLinecap="round" strokeLinejoin="round" />
              <path d={sh.d} fill="none" stroke={sh.color} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" data-k={sh.key} data-tip={`${sh.title} · ${Math.round(sh.dist)} m away · click for details`} />
              <path className={s.hit} d={sh.d} fill="none" stroke="transparent" strokeWidth="16" data-k={sh.key} data-tip={`${sh.title} · ${Math.round(sh.dist)} m away · click for details`} />
            </g>))}
          </g>
          {labels.map((l) => (
            <g key={l.key} className={s.label} data-k={l.key} opacity={l.fade}>
              <line x1={l.at[0]} y1={l.at[1]} x2={l.at[0]} y2={l.y + l.h} stroke="#fff" strokeWidth="1" />
              <rect x={l.x} y={l.y} width={l.w} height={l.h} rx="4" fill="rgba(15,23,42,0.85)" stroke={l.color} data-k={l.key} />
              {l.pin && <image href={pinDataUri(l.pin)} x={l.x + 3} y={l.y - 3} width="22" height="24" data-k={l.key} />}
              <text x={l.x + (l.pin ? 20 : 0) + (l.w - (l.pin ? 20 : 0)) / 2} y={l.y + 14} textAnchor="middle" data-k={l.key}>{l.text}</text>
            </g>
          ))}
          {pins.map(({ st, j, foot, top }) => {
            const tipText = `${st.title} · ${Math.round(foot.dist)} m away · click for details`, on = picked === `s${j}`
            const ty = Math.min(top.xy[1], foot.xy[1] - 14)   // the pole never shrinks to nothing far away
            return (
              <g key={`s${j}`} opacity={fadeAt(foot.dist, far)}>
                <line x1={foot.xy[0]} y1={foot.xy[1]} x2={top.xy[0]} y2={ty} stroke="rgba(15,23,42,0.8)" strokeWidth="4" strokeLinecap="round" />
                <line x1={foot.xy[0]} y1={foot.xy[1]} x2={top.xy[0]} y2={ty} stroke={st.pin.color} strokeWidth="2" strokeLinecap="round" />
                <circle cx={top.xy[0]} cy={ty - 15} r={on ? 20 : 17} fill="#fff" fillOpacity={on ? 0.95 : 0.001} stroke={on ? st.pin.color : 'none'} strokeWidth="2" data-k={`s${j}`} data-tip={tipText} />
                <image href={pinDataUri(st.pin)} x={top.xy[0] - 14} y={ty - 31} width="28" height="31" data-k={`s${j}`} data-tip={tipText} />
              </g>
            )
          })}
          {markers.map((m) => {
            const tipText = `${m.text} · ${Math.round(m.dist)} m away · click for the property report`
            return (
              <g key={`p${m.fid}`} className={s.marker} opacity={fadeAt(m.dist, far)}>
                <line x1={m.foot[0]} y1={m.foot[1]} x2={m.top[0]} y2={m.y + m.h} stroke="rgba(15,23,42,0.8)" strokeWidth="5" strokeLinecap="round" />
                <line x1={m.foot[0]} y1={m.foot[1]} x2={m.top[0]} y2={m.y + m.h} stroke={parcelColor} strokeWidth="2.5" strokeLinecap="round" />
                <circle cx={m.foot[0]} cy={m.foot[1]} r="5" fill={parcelColor} stroke="#fff" strokeWidth="1.5" />
                <rect x={m.x} y={m.y} width={m.w} height={m.h} rx="6" fill="#fff" stroke={parcelColor} strokeWidth="2" data-p={m.fid} data-tip={tipText} />
                <text x={m.x + m.w / 2} y={m.y + 16} textAnchor="middle" data-p={m.fid} data-tip={tipText}>{m.text}</text>
                <line className={s.hit} x1={m.foot[0]} y1={m.foot[1]} x2={m.top[0]} y2={m.y + m.h} stroke="transparent" strokeWidth="16" data-p={m.fid} data-tip={tipText} />
              </g>
            )
          })}
          {spot && picked == null && (
            <g transform={`translate(${spot.x} ${spot.y})`} style={{ pointerEvents: 'none' }} opacity={spot.to != null ? 1 : 0.45}>
              <ellipse rx={spot.r} ry={spot.r * 0.42} fill="rgba(255,255,255,0.22)" stroke="#fff" strokeWidth="2" />
              {spot.to != null && <path d="M-7 4 L0 -5 L7 4" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" transform={`scale(${spot.r / 22} ${spot.r / 22 * 0.55})`} />}
            </g>
          )}
          {moves.map((m) => (
            <g key={m.d} className={s.go} transform={`translate(${m.x} ${m.y}) scale(1 0.5) rotate(${m.rel})`}>
              <path className={s.goShade} d="M-20 12 L0 -12 L20 12" fill="none" stroke="rgba(15,23,42,0.55)" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
              <path className={s.goMark} d="M-20 12 L0 -12 L20 12" fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
              <circle r="30" fill="transparent" data-go={m.d} data-tip={`${m.label} · ${Math.round(m.dist)} m ${m.d > 0 ? 'ahead' : 'back'} along the boat's track`} />
            </g>
          ))}
          {/* 360° film domes: drawn last, on top of every other layer */}
          {domes.map(({ f, at, r, y }) => {
            const n = f.films.length, tipText = `360° underwater film${n > 1 ? 's' : ''} · ${f.title} · ${Math.round(at.dist)} m away · click to dive in`
            const text = n > 1 ? `${n} films in 360°` : 'Film in 360°', w = text.length * 6.8 + 16
            return (
              <g key={`f${f.id}`} className={s.dome} transform={`translate(${at.xy[0]} ${y})`} opacity={at.dist > FILM_REACH * 0.7 ? 0.75 : 1}>
                <g className={introOn ? s.domePulse : undefined}><Dome r={r} color={f.color} /></g>
                <rect x={-w / 2} y={-r - 26} width={w} height="20" rx="10" fill="rgba(8,47,73,0.9)" stroke="#fff" strokeWidth="1.2" />
                <text x="0" y={-r - 12} textAnchor="middle">{text}</text>
                <rect x={-Math.max(r * 1.5, w / 2)} y={-r - 28} width={Math.max(r * 3, w)} height={r * 1.5 + 30} fill="transparent" data-f={f.id} data-tip={tipText} />
              </g>
            )
          })}
        </svg>
        {(report || (pickedHit && cardHtml)) && (
          <div className={s.card} ref={cardRef} onPointerDown={(e) => e.stopPropagation()} onPointerMove={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
            <button type="button" className={s.cardClose} onClick={() => { setPicked(null); setReport(null) }} aria-label="Close details">✕</button>
            <div ref={reportRef} dangerouslySetInnerHTML={{ __html: report ? report.html : cardHtml(pickedHit) }} />
          </div>
        )}
        <div className={s.tools} onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()} onPointerMove={(e) => e.stopPropagation()}>
          <div className={s.stack}>
            <button type="button" onClick={() => zoom(1 / 1.3)} disabled={hfov <= FOV_MIN} aria-label="Zoom in" title="Zoom in (+)">+</button>
            <button type="button" onClick={() => zoom(1.3)} disabled={hfov >= FOV_MAX} aria-label="Zoom out" title="Zoom out (−)">−</button>
          </div>
          <div className={s.compass}>
            <button type="button" className={s.spin} onClick={() => turn(-1)} aria-label="Turn left" title="Turn left (←)">{SPIN}</button>
            <button type="button" className={s.needle} onClick={() => { setLook(0); setPitch(-4) }} aria-label="Face north" title={`Looking ${compassOf(lookNow)} · click to face north`}>
              <svg viewBox="-16 -16 32 32" width="34" height="34" style={{ transform: `rotate(${-lookNow}deg)` }} aria-hidden="true">
                <path d="M0 -13 L5 0 L-5 0 Z" fill="#ef4444" /><path d="M0 13 L5 0 L-5 0 Z" fill="#e5e7eb" />
              </svg>
            </button>
            <button type="button" className={s.spin} onClick={() => turn(1)} aria-label="Turn right" title="Turn right (→)"><span style={{ transform: 'scaleX(-1)', display: 'grid' }}>{SPIN}</span></button>
          </div>
        </div>
        {diving && <FilmDive site={diving} rise={rise} startAt={startAt} onClose={() => onFilm?.(null)} />}
        {tip && <div className={s.tip} style={{ left: tip.x + 12, top: tip.y + 12 }}>{tip.text}</div>}
      </div>
      <div className={s.head} onPointerDown={(e) => e.stopPropagation()}>
        <b>Immersive Shoreline View</b>
        <span>looking {compassOf(lookNow)} ({Math.round(lookNow)}°)</span>
        <a href={sceneLink(scene)} target="_blank" rel="noopener noreferrer">Imagery: {EV.credit} (scene {scene.n})</a>
        <span className={s.grow} />
        <button type="button" onClick={() => step(-1)} disabled={!canStep(-1)} aria-label="Previous photo">‹</button>
        <span className={s.count} title="Photos in this unbroken run along the shore. Use the map to go to another one.">Photo {(scene.n - run.from + 1).toLocaleString('en-US')} of {run.n.toLocaleString('en-US')}</span>
        <button type="button" onClick={() => step(1)} disabled={!canStep(1)} aria-label="Next photo">›</button>
        <button type="button" onClick={onClose} aria-label="Close">✕</button>
      </div>
      <div className={`${s.foot} ${layersOpen ? s.footOpen : ''}`}>
        <button type="button" className={s.layersBtn} onClick={() => setLayersOpen((v) => !v)} aria-expanded={layersOpen}>Layers {layersOpen ? '▾' : '▸'}</button>
        <div className={s.range} title="How far out the shoreline data is drawn. It fades toward this distance.">
          <button type="button" onClick={() => reach(-1)} disabled={far <= RANGES[0]} aria-label="Show only nearer data">−</button>
          <span>Data to <b>{far} m</b></span>
          <button type="button" onClick={() => reach(1)} disabled={far >= RANGES[RANGES.length - 1]} aria-label="Show data farther away">+</button>
        </div>
        {WV_LAYERS.map((l) => (
          <label key={l.id} className={s.chip}>
            <input type="checkbox" checked={!off.has(l.id)} onChange={() => setOff((o) => { const n = new Set(o); n.has(l.id) ? n.delete(l.id) : n.add(l.id); return n })} />
            <i style={{ background: l.color }} /> {l.name}
          </label>
        ))}
        <label className={s.chip}><input type="checkbox" checked={tuning} onChange={() => setTuning((t) => !t)} /> Test tools</label>
        {tuning && <>
          <span className={s.tune}>Heading {Math.round(scene.heading)}° from {scene.sunHeading != null ? `the sun (track says ${Math.round(scene.trackHeading)}°)` : 'the track'}{scene.tilt ? ` · leveled ${Math.hypot(scene.tilt[0], scene.tilt[1]).toFixed(1)}°` : ''}</span>
          <label className={s.tune}>Heading offset {nudge > 0 ? '+' : ''}{nudge.toFixed(1)}°
            <input type="range" min="-30" max="30" step="0.5" value={nudge} onChange={(e) => setNudge(Number(e.target.value))} />
          </label>
          <label className={s.tune}>Camera height {camH.toFixed(1)} m
            <input type="range" min="1" max="6" step="0.1" value={camH} onChange={(e) => setCamH(Number(e.target.value))} />
          </label>
        </>}
      </div>
      <div className={s.taken} title={`This photo was taken on ${date}`} onPointerDown={(e) => e.stopPropagation()}>
        <div className={s.years}>
          <small>Photo taken</small>
          {[{ year: scene.year, here: true }, ...otherYears].sort((p, q) => p.year - q.year).map((o) => (
            <button key={o.year} type="button" className={`${s.yearBtn} ${o.here ? s.yearOn : ''}`} aria-pressed={!!o.here}
              onClick={() => { if (!o.here) { setPicked(null); setIdx(o.i) } }} title={o.here ? `This photo was taken on ${date}` : `The same spot as photographed in ${o.year}`}>{o.year}</button>
          ))}
        </div>
        <span>{new Date(scene.ts).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })}</span>
      </div>
      <div className={s.insetFrame} style={{ width: inset.w, height: inset.h }} />
    </div>
  )
}
