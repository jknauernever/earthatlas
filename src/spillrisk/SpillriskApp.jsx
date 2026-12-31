/**
 * EarthAtlas /spillrisk: prebaked oil spill scenarios along the Salish Sea tanker routes.
 *
 * Ten approved release points (scripts/spillrisk/points.json) × two real past 72-hour weather periods. Each scenario is a
 * 10-run PyGNOME ensemble on SSCOFS nowcast currents and wind (scripts/spillrisk/bake_scenarios.py), baked to
 * public/spillrisk-data/v2/ (formats: scenarioData.js). Pacific Link route points (set 'pacific-link', letters from the Trans
 * Mountain filing) come at several volumes and run 15 days. The page plays a scenario hour by hour: where oil is in how many runs,
 * where it has come ashore, the oil budget, the habitats and protected areas reached so far, and the
 * response-time milestones (responseTimes.js) on the time bar.
 *
 * Follows docs/MAP_TOOL_CONVENTIONS.md: URL state (p, w, v, h, camera, basemap), satellite default, zoom badge, share,
 * place search, basemap menu, style.load readiness, the /inmotion icon bar and panel (DockedPanel), hover readouts, shared left panel + sources.
 */
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import mapboxgl from 'mapbox-gl'
import 'mapbox-gl/dist/mapbox-gl.css'
import { ensureWebGLSupport } from '../utils/webglSupport'
import { installPopupSheet } from '../lib/popupSheet.js'
import { installHoverTip } from '../lib/mapHoverTip.js'
import { ChartTipProvider, useChartTip } from '../components/ChartTip.jsx'
import { flyToSearchResult } from '../lib/eaGeoSearch.js'
import { scheduleViewCard, captureMapImage } from '../lib/shareCard.js'
import GeoSearch from '../components/GeoSearch.jsx'
import MapSearch from '../components/MapSearch.jsx'
import { useIsMobile } from '../hooks/useMediaQuery'
import DockedPanel, { DockIcon } from '../components/panel/DockedPanel.jsx'
import ZoomIndicator from '../components/ZoomIndicator.jsx'
import ShareControl from '../components/ShareControl.jsx'
import MapClip from '../components/clip/MapClip.jsx'
import SiteBrand from '../components/SiteBrand.jsx'
import { BasemapMenu, ImageryLine, useMapPhotos, writePhoto, useSeafloor, writeSeafloor, SeafloorRow } from '../components/basemap/index.js'
import { SEAFLOOR_HUE, seafloorSourcesSection } from '../lib/seafloor.js'
import { DatasetRow, InfoLine, LegendSwatchRow, LegendTurndown, SourcesFooter } from '../components/panel/index.js'
import { PACIFIC_LINK_SOURCES, PACLINK_INTRO, PACLINK_SOURCES, ROUTE_SOURCES, TMX_MODEL_URL, SPILLRISK_SOURCES, SPILLRISK_SOURCES_INTRO, SPILLRISK_SOURCES_NOTES, PYGNOME_URL, SSCOFS_ARCHIVE_URL, MARINECADASTRE_URL } from './spillriskSources.js'
import { amountAt, DATA, barrelsNear, GALLONS, cellsGeojson, coastGeojson, firstAshore, reachedGeojson, testsNear } from './scenarioData.js'
import ShorelineImpacts from './ShorelineImpacts.jsx'
import { plainIndex, RIGHTS } from './plainWords.js'
import { RESPONSE_MARKS, RECOVERY_NOTE } from './responseTimes.js'
import q from '../quakes/QuakesApp.module.css'
import p from '../speciesOfConcern/SpeciesOfConcernApp.module.css'
import TimeBar, { speedGroup } from '../components/timebar/TimeBar.jsx'
import { usePlayback } from '../components/timebar/usePlayback.js'
import { circle, placeFrom } from './placePicker.js'
import MeasureControl, { lineToParam, paramToLine } from '../components/MeasureControl.jsx'
import { lotTip, SPOT_NAME, usePlaceCard } from './placeCard.js'
import { after, elapsed } from './elapsed.js'
import { isLand, LIT_HITS, litAt, syncLit, useLitNow } from './habitatShapes.js'
import { EDGE, FAR_EDGE, FAR_OPACITY, NEAR, syncBands } from './landBands.js'
import { addPropertyLayers, LOT_HITS, syncProperty } from './propertyLayers.js'
import { WA_PARCELS } from './waLots.js'
import { BC_PARCELS } from './bcLots.js'
import { syncTracks, trackTip } from './tankerTracks.js'
import { addRouteLabels, addRouteLayers, PLANNED, ROUTE_COLOR, ROUTE_LAYERS, routeTip, syncRoute, terminalTip } from './tankerRoutes.js'
import { OIL, OIL_MAP, OIL_STEPS, ASHORE, SHADES_ON_DARK, SHADES_ON_LIGHT } from './shoreColors.js'
import styles from './SpillriskApp.module.css'

installPopupSheet()
// Five ways to show the impacts, all public so partners can weigh in (Josh 2026-12-27): ?design=1…5
const ImpactDesigns = lazy(() => import('./impactDesigns/ImpactDesigns.jsx'))

const MAPBOX_TOKEN = import.meta.env.VITE_MAPBOX_TOKEN
// Scenario files: public/spillrisk-data/v2 on localhost; Vercel Blob in production (scripts/spillrisk/upload.mjs <stamp>).
const DEFAULT_VIEW = { center: [-123.9981, 48.6614], zoom: 7.4 }   // the whole route, port to ocean (Josh 2026-12-27)
const BASEMAPS = [
  { id: 'satellite', label: 'Satellite', style: 'mapbox://styles/mapbox/satellite-streets-v12' },
  { id: 'dark', label: 'Dark', style: 'mapbox://styles/mapbox/dark-v11' },
  { id: 'light', label: 'Light', style: 'mapbox://styles/mapbox/light-v11' },
  { id: 'outdoors', label: 'Outdoors', style: 'mapbox://styles/mapbox/outdoors-v12' },
]
const basemapStyleFor = (id) => (BASEMAPS.find((b) => b.id === id) || BASEMAPS[0]).style
const DEFAULT_POINT = 'pl-arachne'   // the page opens on the Pacific Link route (Josh 2026-12-27)
const TODAY_POINT = 'haro'           // first shown for today's routes; also what a link saved before then means when it names no spill
const DEFAULT_WINDOW = 'winter-storm'
// Oil ashore: any color = oiled; the shade = gallons in the ~550 m spot, under 500 up to 500,000+ gallons (BARREL_STEPS).
// Squares and outlines overlap, so see-through shades add up a little where they meet. More oil = deeper.
const shadesFor = (basemap) => (basemap === 'light' || basemap === 'outdoors' ? SHADES_ON_LIGHT : SHADES_ON_DARK)
const COAST_LABELS = ['<500', '500+', '5,000+', '50,000+', '500,000+']
const byBarrels = (h, shades) => ['case', ...[3, 2, 1, 0].flatMap((k) => [['<=', ['get', `t${k}`], h], shades[k + 1]]), shades[0]]
const SPEEDS = [{ id: 1, label: '1×', ms: 700 }, { id: 2, label: '2×', ms: 350 }, { id: 4, label: '4×', ms: 160 }]
// The icon bar and the panel rows share these
const ICONS = {
  spill: <><path d="M2 20c1.7 1.3 3.3 1.3 5 0s3.3-1.3 5 0 3.3 1.3 5 0 3.3-1.3 5 0" /><path d="M4 16l-1.5-5h19L20 16" /><path d="M6 11V7h7v4M16 11V8" /></>,
  oil: <path d="M12 3s6.5 7 6.5 11.5a6.5 6.5 0 0 1-13 0C5.5 10 12 3 12 3Z" />,
  coast: <><path d="M3 9c3-4 6-5 9-5s6 1 9 5" /><path d="M3 14c2-1.5 4-1.5 6 0s4 1.5 6 0 4-1.5 6 0" /><path d="M3 19c2-1.5 4-1.5 6 0s4 1.5 6 0 4-1.5 6 0" /></>,
  place: <><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" /><circle cx="12" cy="10" r="3" /></>,
  route: <><path d="M4 17C8 7 16 17 20 7" /><path d="M15.500 6.500L20 7l.5 4.500" /><path d="M3.500 12.500L4 17l4.500.5" /></>,
  sites: <><circle cx="12" cy="12" r="9" /><path d="M8.500 16.500L12 7l3.500 9.500" /><path d="M9.700 13.500h4.600" /></>,
  docks: <><path d="M3 20h18" /><path d="M4 20V9h7v11" /><path d="M4 13h7" /><path d="M14 20v-6h6v6" /><path d="M4 9c0-3 7-3 7 0" /></>,
  near: <><path d="M3 11l9-7 9 7" /><path d="M6 10v10h12V10" /><path d="M10 20v-6h4v6" /></>,
  seafloor: <><path d="M2 7c2.5-2 5-2 7.5 0s5 2 7.5 0 3.5-1.6 5-1.6" /><path d="M2 20l5-6 4 3 5-7 6 10" /></>,
}
const SITES = '#f1f5f9'   // the lettered spill sites are white circles on the map
const GROUP_GROUPS = [
  { layer: 'crithab', label: 'Places at-risk animals need (critical habitat)' },
  { layer: 'padus', label: 'Protected areas' },
]

function readUrlState() {
  const sp = new URLSearchParams(window.location.search)
  const num = (k) => { const v = sp.get(k); const n = v == null ? NaN : Number(v); return Number.isFinite(n) ? n : null }
  return { bm: sp.get('bm'), lat: num('lat'), lng: num('lng'), z: num('z'), p: sp.get('p') || (['lat', 'h', 'w', 'v', 'at'].some((k) => sp.has(k)) ? TODAY_POINT : null), w: sp.get('w'), v: sp.get('v'), h: num('h'), ones: sp.get('ones') === '1', near: sp.get('near') !== '0', route: !['0', 'docks'].includes(sp.get('route')), docks: !['0', 'lane'].includes(sp.get('route')),   sites: sp.has('sites') ? sp.get('sites') === '1' : sp.get('route') !== '0',   // route=0: neither, =docks or =lane: only that one
     place: num('at') != null && num('on') != null ? { lat: num('at'), lng: num('on'), miles: [0.5, 2, 5].includes(num('r')) ? num('r') : 0.5, name: sp.get('pn') || 'The spot you picked' } : null, design: num('design') ?? 4 }   // the Scoreboard opens first (Josh 2026-12-27)
}
function writeUrlQuery(qs) {
  const url = window.location.pathname + (qs ? '?' + qs : '') + window.location.hash
  if (url === window.location.pathname + window.location.search + window.location.hash) return
  window.history.replaceState(window.history.state, '', url)
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const fmt = (n) => n.toLocaleString('en-US')
const pct = (x) => `${Math.round(x * 100)}%`
// rounded to 2 significant figures (model output, not a measurement)
const round2 = (x) => { if (x < 1) return '0'; const d = 10 ** Math.max(0, Math.floor(Math.log10(x)) - 1); return fmt(Math.round(x / d) * d) }
const countUpTo = (sorted, h) => { let n = 0; for (const v of sorted) { if (v > h) break; n++ } return n }
const gallons = (bbl) => { const x = bbl * GALLONS; return x >= 999500 ? `${+(x / 1e6).toFixed(1)} million` : round2(x) }   // from the files' barrels
// where the oil is: [name, share, color, short name]; parts too small to see are left out
const budgetParts = (b) => [
  ['Floating', b.floating, OIL, 'floating'], ['On shore', b.ashore, ASHORE, 'on shore'], ['Turned to gas in the air', b.evaporated, '#94a3b8', 'in the air'],
  ['Mixed into the water', b.dispersed, '#38bdf8', 'mixed in water'], ['Drifted off our map', b.off_map, '#64748b', 'off our map'],
].filter((x) => x[1] >= 0.005)
// Time is always time since the spill (Josh 2026-12-27): the real dates of the wind and currents read as a forecast. They are in the spill's (i).

const setOf = (pt) => pt?.set || 'today'
const EMPTY = { type: 'FeatureCollection', features: [] }

/** only: one route set and nothing else ('pacific-link' on /paclink, Josh 2026-12-28); without it, /spillrisk with both. */
export default function SpillriskApp({ only = null }) {
  const containerRef = useRef(null)
  const mapRef = useRef(null)
  const [mapReady, setMapReady] = useState(false)
  const captureShareImage = () => (mapRef.current ? captureMapImage(mapRef.current) : Promise.resolve(null))
  const initial = useMemo(() => readUrlState(), [])
  const initialCamera = Number.isFinite(initial.lat) && Number.isFinite(initial.lng) && Number.isFinite(initial.z)
    ? { lat: initial.lat, lng: initial.lng, zoom: initial.z } : null

  const [basemap, setBasemap] = useState(() => (BASEMAPS.some((b) => b.id === initial.bm) ? initial.bm : 'satellite'))
  const photos = useMapPhotos(mapRef, { mapReady, basemap })
  const seafloor = useSeafloor(mapRef, { mapReady, photo: photos.photo })   // seafloor depth, shared by every site (lib/seafloor.js)
  const [mapView, setMapView] = useState(initialCamera)
  const rulerRef = useRef(null), [ruler, setRuler] = useState(() => paramToLine(new URLSearchParams(window.location.search).get('ml')))
  const [index, setIndex] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [pointId, setPointId] = useState(only ? (initial.p?.startsWith('pl-') ? initial.p : DEFAULT_POINT) : initial.p || DEFAULT_POINT)
  const [windowId, setWindowId] = useState(initial.w || DEFAULT_WINDOW)
  const [volumeId, setVolumeId] = useState(initial.v || null)   // null = the point's first volume
  const [hour, setHour] = useState(initial.h != null ? Math.max(0, Math.round(initial.h)) : 0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [move, setMove] = useState(null)      // where the oil goes (any volume)
  const [volData, setVolData] = useState(null)   // the gallons at the chosen volume
  const [design, setDesign] = useState(initial.design)   // null = the page as it is
  const [place, setPlace] = useState(initial.place)   // the visitor's own place { lat, lng, miles, name }
  const [navEdge, setNavEdge] = useState(null)        // right edge of the left panel or icon bar; the time bar and designs start there
  const searchRef = useRef(null), isMobile = useIsMobile()
  // the place question folds to its pin and stays folded on the next visit (Josh 2026-12-27)
  const [askSmall, setAskSmall] = useState(() => { try { return localStorage.getItem('ea-spill-ask') === 'small' } catch { return false } })
  const foldAsk = (v) => { setAskSmall(v); try { localStorage.setItem('ea-spill-ask', v ? 'small' : 'full') } catch { /* private window */ } }
  const [show, setShow] = useState({ oil: true, coast: true, reached: true, ones: initial.ones, near: initial.near, lots: true, route: initial.route, docks: initial.docks, sites: initial.sites })   // ones: floating squares only one test reached

  useEffect(() => {
    fetch(DATA + 'scenarios.json').then((r) => { if (!r.ok) throw new Error(r.status); return r.json() })
      .then((j) => setIndex(plainIndex(only ? { ...j, points: j.points.filter((x) => setOf(x) === only) } : j))).catch(() => setLoadError('The list of spills did not load. Reload the page to try again.'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const point = index?.points.find((x) => x.id === pointId)
  const volKey = point?.volumes ? (point.volumes.includes(volumeId) ? volumeId : point.volumes[0]) : point?.volume
  // A point lists its own weather periods, or has the two standard ones; moving between the two keeps the season
  const windowsOf = (pt) => (index?.windows || []).filter((w) => (pt?.windows || ['winter-storm', 'summer']).includes(w.id))
  const season = (id) => id.split('-')[0]
  const win = windowsOf(point).find((w) => w.id === windowId) || windowsOf(point).find((w) => season(w.id) === season(windowId)) || windowsOf(point)[0]
  const moveId = point && win ? `${pointId}--${win.id}` : null
  const volId = moveId ? `${moveId}--${volKey}` : null
  const baked = !!index?.files?.includes(moveId) && index.files.includes(volId)
  useEffect(() => {
    if (!baked) return
    const ac = new AbortController()
    const get = (id, set) => fetch(`${DATA}${id}.json`, { signal: ac.signal }).then((r) => { if (!r.ok) throw new Error(r.status); return r.json() }).then(set)
      .catch((e) => { if (e.name !== 'AbortError') setLoadError('This spill did not load. Reload the page to try again.') })
    if (move?.id !== moveId) get(moveId, setMove)
    if (volData?.id !== volId) get(volId, setVolData)
    return () => ac.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baked, moveId, volId])
  const sc = useMemo(() => (baked && move?.id === moveId && volData?.id === volId ? { ...volData, ...move } : null), [baked, move, volData, moveId, volId])
  const scLoading = baked && !sc && !loadError

  const shownPoints = index ? index.points.filter((x) => setOf(x) === setOf(point)) : []
  const maxH = sc ? sc.hours.length - 1 : (win?.hours || 72)
  const h = Math.min(hour, maxH)

  // ─── Play ────────────────────────────────────────────────────────────────
  // The model has one frame per hour, so the map moves an hour at a time; the shared clock (components/timebar/usePlayback)
  // times the steps and the bar slides between them (`glide`).
  const { glide } = usePlayback({ playing: playing && !!sc, step: 1, rate: 1000 / (SPEEDS.find((s) => s.id === speed)?.ms || 700),
    onAdvance: () => setHour((x) => { if (x >= maxH) { setPlaying(false); return x } return x + 1 }) })

  // ─── Map ─────────────────────────────────────────────────────────────────
  const clickRef = useRef(null)
  const hoverRef = useRef(null)
  useEffect(() => {
    if (!MAPBOX_TOKEN || !containerRef.current || mapRef.current) return
    if (!ensureWebGLSupport(containerRef.current)) return
    mapboxgl.accessToken = MAPBOX_TOKEN
    const map = new mapboxgl.Map({
      container: containerRef.current, style: basemapStyleFor(basemap),
      center: initialCamera ? [initialCamera.lng, initialCamera.lat] : DEFAULT_VIEW.center,
      zoom: initialCamera ? initialCamera.zoom : DEFAULT_VIEW.zoom, preserveDrawingBuffer: true,
    })
    mapRef.current = map
    map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'top-right')
    map.on('moveend', () => { const c = map.getCenter(); setMapView({ lat: c.lat, lng: c.lng, zoom: map.getZoom() }) })
    map.on('style.load', () => { addLayers(map); setMapReady(true); syncRef.current?.() })
    map.on('click', (e) => clickRef.current?.(e))
    const off = installHoverTip(map, { layers: ['sr-points', 'sr-coast', 'sr-oil', 'sr-reached', 'sr-tracks', ...ROUTE_LAYERS, ...LOT_HITS, ...LIT_HITS], html: (f, at) => hoverRef.current?.(f, at) || null })
    return () => { off(); map.remove(); mapRef.current = null; setMapReady(false) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function addLayers(map) {
    if (map.getSource('sr-oil')) return
    // tolerance 0: by default Mapbox drops shapes this small when zoomed out (oil ashore vanished below zoom 8)
    for (const id of ['sr-reached', 'sr-oil', 'sr-coast', 'sr-points', 'sr-place']) map.addSource(id, { type: 'geojson', data: EMPTY, tolerance: 0 })
    addRouteLayers(map)
    map.addLayer({ id: 'sr-reached', type: 'fill', source: 'sr-reached', paint: { 'fill-antialias': false, 'fill-color': OIL_MAP, 'fill-opacity': 0.2 } })
    // share of runs → opacity of one hue: less likely (1–3 of 10) faint, possible (4–6), likely (7+) deep
    map.addLayer({ id: 'sr-oil', type: 'fill', source: 'sr-oil', paint: { 'fill-antialias': false,
      'fill-color': OIL_MAP,
      'fill-opacity': ['step', ['/', ['get', 'k'], ['get', 'n']], OIL_STEPS[0], 0.34, OIL_STEPS[1], 0.67, OIL_STEPS[2]],
    } })
    // oil ashore, all runs, cumulative; the hour moves its filter and shades (sync). The outline keeps ~140 m squares visible zoomed out.
    map.addLayer({ id: 'sr-coast', type: 'fill', source: 'sr-coast', layout: { 'fill-sort-key': ['get', 'top'] }, paint: { 'fill-color': ASHORE, 'fill-antialias': false, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 13, 1, 15, 0.45] } })   // see-through up close, so homes show
    map.addLayer({ id: 'sr-coast-line', type: 'line', source: 'sr-coast', maxzoom: 12, layout: { 'line-sort-key': ['get', 'top'] }, paint: {
      'line-color': ASHORE, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 2, 10, 1.2, 12, 0] } })
    addPropertyLayers(map, 'sr-coast', `${DATA}addresses.json`)
    map.addLayer({ id: 'sr-place', type: 'line', source: 'sr-place', paint: { 'line-color': '#38bdf8', 'line-width': 2, 'line-dasharray': [2, 1.5] } })
    addRouteLabels(map)
    map.addLayer({ id: 'sr-points', type: 'circle', source: 'sr-points', paint: {
      'circle-color': ['case', ['get', 'sel'], '#ef4444', '#ffffff'], 'circle-radius': ['case', ['get', 'sel'], 11, 9],
      'circle-stroke-color': ['case', ['get', 'sel'], '#ffffff', '#0f172a'], 'circle-stroke-width': 1.6 } })
    map.addLayer({ id: 'sr-points-n', type: 'symbol', source: 'sr-points', layout: {
      'text-field': ['to-string', ['get', 'n']], 'text-size': 11, 'text-font': ['DIN Pro Bold', 'Arial Unicode MS Bold'], 'text-allow-overlap': true },
      paint: { 'text-color': ['case', ['get', 'sel'], '#ffffff', '#0f172a'] } })
  }

  const sync = () => {
    const map = mapRef.current
    if (!map || !map.getSource('sr-oil') || !index) return
    map.getSource('sr-points').setData({ type: 'FeatureCollection', features: (show.sites ? shownPoints : []).map((pt, i) => ({
      type: 'Feature', properties: { id: pt.id, n: pt.letter || i + 1, name: pt.name, sel: pt.id === pointId, td: pt.ships || 0, vol: (pt.volumes || [pt.volume]).map((v) => index.volumes?.[v]?.short).filter(Boolean).join(' or ') },
      geometry: { type: 'Point', coordinates: [pt.lon, pt.lat] } })) })
    map.getSource('sr-place').setData(circle(place))
    const set = point && setOf(point), pale = basemap === 'light' || basemap === 'outdoors', rs = map.getSource('sr-lane')
    if (routeRef.current.rs !== rs || routeRef.current.set !== set || routeRef.current.pale !== pale || routeRef.current.lane !== show.route || routeRef.current.docks !== show.docks) { routeRef.current = { rs, set, pale, lane: show.route, docks: show.docks }; syncRoute(map, set, pale, { lane: show.route, docks: show.docks }) }
    syncTracks(map, show.route, pale, set || 'today')   // the real trips come and go with the lanes (Josh 2026-12-28)
    map.getSource('sr-oil').setData(sc && show.oil ? cellsGeojson(sc, h, show.ones ? 1 : 2) : EMPTY)
    // everywhere it goes is loaded once per scenario; the hour only moves the filter
    const rch = map.getSource('sr-reached'), want = show.oil && show.reached ? sc : null   // its checkbox sits inside the "Oil in the water" row
    if (reachedRef.current.src !== rch || reachedRef.current.sc !== want || reachedRef.current.ones !== show.ones) { reachedRef.current = { src: rch, sc: want, ones: show.ones }; rch.setData(want ? reachedGeojson(want, show.ones ? 1 : 2) : EMPTY) }
    map.setFilter('sr-reached', ['<=', ['get', 'fh'], h])
    const cst = map.getSource('sr-coast'), wantC = show.coast ? sc : null
    if (coastRef.current.src !== cst || coastRef.current.sc !== wantC) { coastRef.current = { src: cst, sc: wantC }; cst.setData(wantC ? coastGeojson(wantC) : EMPTY) }
    for (const [id, kind] of [['sr-coast', 'fill'], ['sr-coast-line', 'line']]) {
      map.setFilter(id, ['<=', ['get', 'f1'], h])
      map.setPaintProperty(id, `${kind}-color`, byBarrels(h, shadesFor(basemap)))
    }
    syncProperty(map, show.lots, pale)
    syncBands(map, { url: sc && `${DATA}${sc.id}--bands.png`, bands: sc?.bands, h, on: show.near, pale, dim: !!lit && !isLand(lit) })
    syncLit(map, lit, pale)
    // zoomed out, outlines of neighboring squares pile up; thin the see-through shades so they stay faint
    map.setPaintProperty('sr-coast-line', 'line-opacity', ['interpolate', ['linear'], ['zoom'], 8, byBarrels(h, [0.2, 0.35, 1, 1, 1]), 11, 1])
  }
  const routeRef = useRef({})
  const routeLit = show.route || show.docks || show.sites
  const reachedRef = useRef({})
  const coastRef = useRef({})
  const lit = useLitNow()   // the habitat that is open, drawn on the map
  const syncRef = useRef(null)
  syncRef.current = sync
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (mapReady) sync() }, [mapReady, index, sc, h, show, pointId, basemap, place, lit])

  usePlaceCard({ mapRef, mapReady, place, setPlace, sc, h, onSeek: (v) => { setHour(v); setPlaying(false) }, esc, gallons })

  clickRef.current = (e) => {
    if (rulerRef.current?.isArmed()) return
    const f = mapRef.current.queryRenderedFeatures(e.point, { layers: ['sr-points'] })[0]
    if (f) { pickPoint(f.properties.id); return }
    if (sc) setPlace({ lat: e.lngLat.lat, lng: e.lngLat.lng, miles: 0.5, name: SPOT_NAME })   // one click anywhere opens the card (Josh 2026-12-27: too many clicks)
  }
  hoverRef.current = (feats, at) => {
    if (rulerRef.current?.isArmed()) return null
    const pt = feats.find((f) => f.layer.id === 'sr-points')
    if (pt) return `<div class="${styles.tip}"><b>${pt.properties.n}. ${esc(pt.properties.name)}</b><div>${esc(pt.properties.vol)} spilled</div>${pt.properties.td ? `<div>${fmt(pt.properties.td)} large tankers passed here in 2025</div>` : ''}<div class="${styles.dim}">Click to see this spill</div></div>`
    const term = terminalTip(feats, esc, styles)
    if (term) return term
    const at1 = lit && litAt(feats), named = at1 ? `<div class="${styles.tip}"><b>${esc(at1[0])}</b>${at1[1] ? `<div>${esc(at1[1])}</div>` : ''}</div>` : ''
    const oil = feats.find((f) => f.layer.id === 'sr-oil')
    const cst = sc && feats.find((f) => f.layer.id === 'sr-coast')
    const when = after(h)
    // Oil on shore: our best estimate leads, everything that qualifies it follows in very small text (Josh 2026-12-27).
    const ashore = (where) => {
      const r = barrelsNear(sc, cst.properties.n, h), got = r?.b >= 1, { tests, first } = testsNear(sc, cst.properties.n, h)
      return { lead: got ? `About ${gallons(r.b)} gallons` : 'Probably no oil here yet', where: got ? `on shore around ${where} by ${when}` : `by ${when}`,
        fine: `<div class="${styles.fine}">Our best estimate. ${r?.hi >= 1 && r.lo !== r.hi ? `Could be ${got ? `${gallons(r.lo)} to ${gallons(r.hi)}` : `up to ${gallons(r.hi)} gallons`}. ` : ''}Oil got here in ${tests} of our ${sc.members} tests, as early as ${after(first)}.</div>` }
    }
    // a property goes first (waterfront homes sit inside the oil squares)
    const lot = lotTip(feats, at, sc, h, esc)
    if (lot) return lot
    if (cst) { const { lead, where, fine } = ashore('this spot'); return `${named}<div class="${styles.tip}"><b class="${styles.tipLead}">${lead}</b><div>${where}</div>${fine}</div>` }
    if (oil) return `${named}<div class="${styles.tip}"><b>Oil floated here in ${oil.properties.k} of our ${oil.properties.n} tests</b><div>at ${when}</div></div>`
    const rch = feats.find((f) => f.layer.id === 'sr-reached')
    if (rch) return `${named}<div class="${styles.tip}"><b>Floating oil has been here</b><div>${show.ones ? 'Could get here as early as' : 'First here in 2 or more tests'} ${after(rch.properties.fh)}</div></div>`
    return named || routeTip(feats, styles) || trackTip(feats, styles)
  }

  // Fly to a newly picked point
  // only when the user picks another point (never on load, so a shared camera stays put)
  const shownPointRef = useRef(pointId)
  useEffect(() => {
    if (!mapReady || !point || shownPointRef.current === pointId) return
    shownPointRef.current = pointId
    const cam = { center: [point.lon, point.lat], zoom: Math.max(mapRef.current.getZoom(), 9.2) }
    if (document.hidden) mapRef.current.jumpTo(cam)   // no animation frames in a background tab
    else mapRef.current.flyTo({ ...cam, duration: 1600, essential: true })
  }, [pointId, mapReady, point])

  const appliedBasemapRef = useRef(basemap)
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady || appliedBasemapRef.current === basemap) return
    appliedBasemapRef.current = basemap
    map.setStyle(basemapStyleFor(basemap))
  }, [basemap, mapReady])

  useEffect(() => {
    const sp = new URLSearchParams()
    if (basemap !== 'satellite') sp.set('bm', basemap)
    writePhoto(sp, photos.photo)
    writeSeafloor(sp, seafloor)
    if (mapView) { sp.set('lat', mapView.lat.toFixed(4)); sp.set('lng', mapView.lng.toFixed(4)); sp.set('z', mapView.zoom.toFixed(1)) }
    sp.set('p', pointId)   // always named, so a link keeps its spill if the opening one changes
    if (win && win.id !== windowsOf(point)[0].id) sp.set('w', win.id)
    if (point?.volumes && volKey !== point.volumes[0]) sp.set('v', volKey)
    if (h) sp.set('h', String(h))
    if (ruler) sp.set('ml', lineToParam(ruler))
    if (place) { sp.set('at', place.lat.toFixed(5)); sp.set('on', place.lng.toFixed(5)); sp.set('r', String(place.miles)); sp.set('pn', place.name) }
    if (show.ones) sp.set('ones', '1')
    if (!show.near) sp.set('near', '0')   // on unless turned off (Josh 2026-12-27)
    if (show.sites !== (show.route || show.docks)) sp.set('sites', show.sites ? '1' : '0')
    if (!show.route || !show.docks) sp.set('route', show.route ? 'lane' : show.docks ? 'docks' : '0')
    if (design) sp.set('design', String(design))
    writeUrlQuery(sp.toString())
    if (mapReady && !playing) scheduleViewCard(captureShareImage)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [basemap, photos.photo, seafloor.on, seafloor.available, mapView, pointId, win?.id, volKey, h, mapReady, playing, design, place, ruler, show.ones, show.near, show.route, show.docks, show.sites])

  useEffect(() => {
    const prev = document.title
    document.title = only ? 'Pacific Link Oil Spill Scenarios · EarthAtlas' : 'Oil Spill Scenarios — Salish Sea tanker routes · EarthAtlas'
    return () => { document.title = prev }
  }, [])

  if (!MAPBOX_TOKEN) return <div className={q.container}><div className={q.tokenError}>Missing <code>VITE_MAPBOX_TOKEN</code>.</div></div>

  const ext = (href, text) => <a className={p.src} href={href} target="_blank" rel="noopener noreferrer">{text}</a>
  const [floating, evaporated, dispersed, ashore, off_map] = sc?.budget[h] || []
  const [mostAshore, mostLo, mostHi] = sc?.ashore_most[h] || []   // over the ten runs; never falls
  const bud = sc?.budget[h] && { floating, evaporated, dispersed, ashore, off_map }
  const reachedGroups = sc ? sc.impacts.map((g) => ({ ...g, n: countUpTo(g.first, h), nl: countUpTo(g.first_likely, h) })).filter((g) => g.n > 0) : []
  const shore = sc?.shore
  const vol = point && index?.volumes?.[volKey]
  const oil = (sc?.oil && index?.oils?.[sc.oil]) || index?.oil
  const hasSets = index?.points.some((x) => x.set)
  const siteName = only ? 'Pacific Link Oil Spill Scenarios' : 'Oil Spill Scenarios'
  const marks = RESPONSE_MARKS.filter((m) => m.h <= maxH)
  const lastMark = [...marks].reverse().find((m) => m.h <= h)
  const nextMark = marks.find((m) => m.h > h)
  // The state's 100 workers against this spill's oiled Washington shore after one day (Lovel 2026-12-30)
  const workers = (() => {
    const row = sc?.shoreline?.find((x) => x.id === 'wa-shore-all'), a = row && amountAt(row.by_hour, 24)
    if (!a || a.mid < 1) return null
    const each = Math.round(100 / a.mid)
    return <> This spill oils about {Math.round(a.mid)} miles of Washington shore in its first 24 hours{a.hi >= a.mid + 1 ? ` (could be ${Math.round(a.lo)} to ${Math.round(a.hi)})` : ''}. That is {each < 1 ? 'less than 1 worker' : `about ${each} worker${each === 1 ? '' : 's'}`} per mile.</>
  })()
  // the pill's "Search by name": the search box on a computer, its magnifier button on a phone
  const openSearch = () => { const el = searchRef.current; (el.querySelector('input') || el.querySelector('button'))?.[el.querySelector('input') ? 'focus' : 'click']() }
  const pickPoint = (id) => {
    setPointId(id); setHour(0); setPlaying(false)
  }

  return (
    <ChartTipProvider>
    <div className={q.container} style={navEdge ? { '--nav-edge': `${navEdge}px` } : undefined}>
      <div className={q.mapWrap} ref={containerRef} />
      {mapReady && <div className={styles.zoomSpot}><ZoomIndicator map={mapRef.current} /></div>}
      {mapReady && <ShareControl capture={captureShareImage} className={q.shareCtl} />}
      {/* Record a clip of this view: pans, zooms, clicks and popups (components/clip) */}
      {mapReady && <MapClip mapRef={mapRef} label={siteName} photos={photos} sources={['Spill model: NOAA Office of Response and Restoration', 'Habitat: Friends of the San Juans, Washington DNR, WDFW, B.C. government, Islands Trust Conservancy']} />}

      <SiteBrand styles={q}><span className={q.subBadge}>{siteName}</span></SiteBrand>
      <div className={styles.searchWrap} ref={searchRef}><MapSearch className={q.searchBox}>
        <GeoSearch placeholder="Search a place in the Salish Sea…"
          proximity={() => { const c = mapRef.current?.getCenter(); return c ? { lng: c.lng, lat: c.lat } : undefined }}
          onSelect={(r) => { setPlace(placeFrom(r)); flyToSearchResult(mapRef.current, r) }} />
      </MapSearch></div>
      {/* Always on the map (Josh 2026-12-27): it was too easy to miss in the left panel */}
      {sc && askSmall && (
        <button type="button" className={`${styles.ask} ${styles.askMin}`} aria-label="Would oil reach a place you love? Open" title="Would oil reach a place you love?" onClick={() => foldAsk(false)}>
          <svg className={styles.askIcon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS.place}</svg>
        </button>
      )}
      {sc && !askSmall && (
        <section className={styles.ask} style={{ '--ask-right': `${{ 2: 552, 3: 552, 4: 390, 5: 390 }[design] || 84}px` }} aria-label="Would oil reach a place you love?">
          <svg className={styles.askIcon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS.place}</svg>
          <span className={styles.askText}>
            <b>Would oil reach a place you love?</b>
            <span>{place ? 'Drag the pin, or ' : ''}{place ? (isMobile ? 'tap' : 'click') : isMobile ? 'Tap' : 'Click'} any home, beach or island{isMobile ? '' : ' on the map'}.</span>
          </span>
          <span className={styles.askBtns}><button type="button" onClick={openSearch}>Search by name</button></span>
          <button type="button" className={styles.askFold} aria-label="Shrink to a pin" title="Shrink to a pin" onClick={() => foldAsk(true)}>
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </section>
      )}
      <BasemapMenu basemaps={BASEMAPS} basemap={basemap} onBasemap={setBasemap} photos={photos} className={`${q.basemapMenu} ea-below-clip ${styles.overPanels}`} />
      <MeasureControl {...{ mapRef, mapReady }} toolRef={rulerRef} initialLine={ruler} onLine={setRuler} className={styles.ruler} />
      <div className={styles.credits}><ImageryLine photos={photos} mapRef={mapRef} raise={-4} /></div>

      {ImpactDesigns && design && <Suspense fallback={null}><ImpactDesigns {...{ design, setDesign, index, sc, h, maxH, point }} nearOn={show.near} onNear={() => setShow((s) => ({ ...s, near: !s.near }))} map={mapRef.current}
        onSeek={(v) => { setHour(v); setPlaying(false) }} /></Suspense>}

      {/* Time bar: play the scenario hour by hour; response milestones marked on the track */}
      {sc && (
        <TimeBar dense className={styles.timebarPos} glide={glide}
          label={elapsed(h)} sub="after the spill"
          playing={playing} onToggle={() => { if (h >= maxH) setHour(0); setPlaying((v) => !v) }}
          onStep={(dir, big) => { setPlaying(false); setHour(Math.max(0, Math.min(maxH, h + dir * (big ? 6 : 1)))) }} stepTitle="one hour"
          min={0} max={maxH} step={1} value={h} onSeek={(v) => { setHour(v); setPlaying(false) }}
          ticks={maxH > 96
            ? Array.from({ length: Math.floor(maxH / 72) + 1 }, (_, k) => ({ pct: ((k * 72) / maxH) * 100, label: k ? elapsed(k * 72) : '0' }))
            : Array.from({ length: Math.floor(maxH / 24) + 1 }, (_, k) => ({ pct: ((k * 24) / maxH) * 100, label: k ? elapsed(k * 24) : '0' }))}
          formatHover={(v) => elapsed(Math.round(v))}
          markers={marks.map((m) => ({ pct: (m.h / maxH) * 100, past: h >= m.h, color: m.kind === 'rule' ? '#38bdf8' : '#f87171',
            title: `${elapsed(m.h)}: ${m.label} (${m.src})`, onClick: () => { setHour(m.h); setPlaying(false) } }))}
          note={lastMark
            ? <><span className={lastMark.kind === 'rule' ? styles.kRule : styles.kRecord}>{lastMark.kind === 'rule' ? 'Within' : 'In a real spill, after'} {elapsed(lastMark.h)}:</span> {lastMark.label}</>
            : <><span className={styles.kNone}>No spill response gear has to be here yet.</span>{nextMark ? <> The first is due within {elapsed(nextMark.h)}.</> : null}</>}
          groups={[speedGroup(speed, setSpeed)]}
        />
      )}

      <DockedPanel title="Potential Oil Spills" summary={point ? `${point.name} · ${win?.label.split(':')[0] || ''}` : 'Salish Sea'} className={`${p.panel} ${styles.navPanel}`} onEdge={setNavEdge}
        items={[
          { id: 'spill', name: 'Choose a spill', sub: point?.name, icon: ICONS.spill, opensPanel: true },
          { id: 'oil', name: 'Oil in the water', icon: ICONS.oil, hue: OIL, on: show.oil, onClick: () => setShow((s) => ({ ...s, oil: !s.oil })) },
          { id: 'coast', name: 'Oil on shore', icon: ICONS.coast, hue: ASHORE, on: show.coast, onClick: () => setShow((s) => ({ ...s, coast: !s.coast })) },
          { id: 'near', name: 'Land near the oil', icon: ICONS.near, hue: NEAR, on: show.near, onClick: () => setShow((s) => ({ ...s, near: !s.near })) },
          { id: 'route', name: 'Tanker route', icon: ICONS.route, hue: ROUTE_COLOR, on: show.route, onClick: () => setShow((s) => ({ ...s, route: !s.route })) },
          { id: 'docks', name: 'Docks and terminals', icon: ICONS.docks, hue: PLANNED, on: show.docks, onClick: () => setShow((s) => ({ ...s, docks: !s.docks })) },
          { id: 'sites', name: 'Spill sites', icon: ICONS.sites, hue: SITES, on: show.sites, onClick: () => setShow((s) => ({ ...s, sites: !s.sites })) },
          ...(seafloor.available ? [{ id: 'seafloor', name: 'Seafloor depth', icon: ICONS.seafloor, hue: SEAFLOOR_HUE, on: !!seafloor.on, onClick: seafloor.toggle }] : []),
        ]}>
        <div className={`${p.panelBody} ${styles.navBody}`}>
          <div className={p.title}>{point && setOf(point) === 'today' ? 'If oil spilled from tankers along today’s tanker routes…' : 'If oil spilled from Very Large Crude Carriers along Pacific Link’s tanker route…'}</div>
          {loadError && <div className={p.error}>{loadError}</div>}

          {index && (
            <div className={p.section}>
              {hasSets && !only && (
                <div className={styles.pick}>
                  {['pacific-link', 'today'].map((s) => (
                    <button key={s} type="button" aria-pressed={setOf(point) === s && routeLit} className={setOf(point) === s && routeLit ? styles.routeOn : p.chip}
                      title={setOf(point) === s && routeLit ? 'Click to take this route off the map' : 'Show this route on the map'}
                      onClick={() => {   // a lit route turns off, like any layer (Josh 2026-12-27); the spill stays
                        if (setOf(point) === s) return setShow((x) => ({ ...x, route: !routeLit, docks: !routeLit, sites: !routeLit }))
                        if (!routeLit) setShow((x) => ({ ...x, route: true, docks: true, sites: true }))
                        pickPoint(s === 'today' ? TODAY_POINT : DEFAULT_POINT)
                      }}>{index.sets?.[s]?.label || s}</button>
                  ))}
                </div>
              )}
              {hasSets && (
                <div className={styles.parts} role="group" aria-label="Show on the map">
                  {[['route', 'Tanker route', ROUTE_COLOR], ['docks', 'Docks and terminals', PLANNED], ['sites', 'Spill sites', SITES]].map(([k, name, hue]) => (
                    <button key={k} type="button" aria-pressed={show[k]} className={show[k] ? styles.partOn : styles.part} style={{ '--part': hue }} title={`${show[k] ? 'Hide' : 'Show'} ${name}`}
                      onClick={() => setShow((x) => ({ ...x, [k]: !x[k] }))}><DockIcon size={14}>{ICONS[k]}</DockIcon>{name}</button>
                  ))}
                </div>
              )}
              {/* Only the choices show; what they mean and every source sit behind the (i) (Josh 2026-12-26: too many words) */}
              <InfoLine about="About this spill" info={vol && win && <>
                <p><strong>Where:</strong> {point.id === 'pl-roberts' ? <>the planned Pacific Link tanker dock. No exact spot is published, so this is our estimate from {ext(point.url, 'the project’s own picture')}.</> : point.id === 'pl-lime-kiln' ? <>in Haro Strait, about half a mile north of where the {ext(point.url, 'official ship lane')} out to sea begins. EarthAtlas picked this spot to see if oil could reach Admiralty Inlet.</> : point.src ? <>potential accident location in {ext(point.url, point.src)}.</> : <>{ext(MARINECADASTRE_URL, `${fmt(point.ships)} large tankers`)} passed here in 2025.</>}</p>
                <p><strong>How much oil:</strong> {volKey === 'response'
                  ? <>Alberta’s submission for Pacific Link includes “an assumed 40,000 tonne marine spill response capacity” ({ext(`${vol.url}#page=10`, 'page 10')}). 40,000 tonnes of Alberta diluted bitumen = {vol.short} or {vol.barrels}.</>
                  : <>{vol.short} or {vol.barrels}, {vol.what} ({ext(vol.url, vol.src)}).</>}{point.src && <> Based on the Trans Mountain Expansion Project’s oil spill modeling, the spill {ext(TMX_MODEL_URL, 'leaks out over 13 hours')}.</>}</p>
                <p><strong>Type of oil:</strong> {ext(oil.url, oil.name)}{oil.what}.</p>
                <p><strong>Weather:</strong> real wind and currents from {win.label.split(': ')[1].replace('15 days', 'the 15 days starting').replace('starting from', 'starting')}. This is not a forecast. {win.id === 'may-15d' ? <>We picked these days because {ext(win.buoy_url, 'their wind')} can carry oil into Admiralty Inlet. This spill shows what can happen, not what is likely.</> : <>It {win.hours ? 'starts with' : 'is'} {ext(win.buoy_url, season(win.id) === 'summer' ? '3 days of normal summer wind' : 'the windiest 3 days of winter')}.</>} It uses {ext(SSCOFS_ARCHIVE_URL, 'NOAA’s best picture of the currents')} on those days.</p>
              </>}>
                <select className={styles.select} value={pointId} onChange={(e) => pickPoint(e.target.value)} aria-label="Spill location">
                  {shownPoints.map((pt, i) => <option key={pt.id} value={pt.id}>{pt.letter || i + 1}. {pt.name}{pt.volume ? ` · ${index.volumes?.[pt.volume]?.short}` : ''}</option>)}
                </select>
              </InfoLine>
              {point?.volumes && (
                <div className={styles.pick}>
                  {point.volumes.map((v) => (
                    <button key={v} type="button" className={v === volKey ? p.chipOn : p.chip} onClick={() => setVolumeId(v)} title={`${index.volumes[v].short}, ${index.volumes[v].what}`}>{v === 'vlcc' ? 'Full tanker: 92.4 million' : index.volumes[v].short}</button>
                  ))}
                </div>
              )}
              <div className={styles.pick}>
                {windowsOf(point).map((w) => (
                  <button key={w.id} type="button" className={w.id === win?.id ? p.chipOn : p.chip} onClick={() => { setWindowId(w.id); setPlaying(false) }} title={w.why}>{w.label.split(':')[0]}</button>
                ))}
              </div>
            </div>
          )}

          {scLoading && <div className={styles.factDim}>Loading the spill…</div>}
          {index && !baked && <div className={styles.factDim}>This spill is not ready yet.</div>}

          {sc && (
            <div className={p.section}>
              <div className={styles.stats}>
                <div><b>{shore.first_min == null ? 'Never' : firstAshore(sc) == null ? 'Might not' : elapsed(firstAshore(sc))}</b><span>{firstAshore(sc) == null ? 'reach any shore' : 'for oil to first reach shore'}</span>{shore.first_min != null && (shore.first_min !== shore.first_max || shore.members_reaching < sc.members) && <small>could be {shore.first_min === shore.first_max ? elapsed(shore.first_min) : `${shore.first_max < 48 ? shore.first_min : elapsed(shore.first_min)} to ${elapsed(shore.first_max)}`}{shore.members_reaching < sc.members ? `, in ${shore.members_reaching} of ${sc.members} tests` : ''}</small>}</div>
                <div><b>{gallons(mostAshore * sc.amount_bbl)}</b><span>most gallons on shore so far</span>{mostHi > 0 && <small>could be {gallons(mostLo * sc.amount_bbl).replace(mostLo * sc.amount_bbl * GALLONS >= 999500 ? ' million' : '', '')} to {gallons(mostHi * sc.amount_bbl)}</small>}</div>
              </div>
              {bud && (
                <InfoLine about="How we worked this out" info={<>
                  <p><strong>{after(h)}:</strong> {budgetParts(bud).map(([label, x]) => `${gallons(x * sc.amount_bbl)} gallons ${label.toLowerCase()}`).join(', ')}.</p>
                  {mostHi > 0 && <p><strong>Most on shore at one time so far:</strong> could be {gallons(mostLo * sc.amount_bbl)} to {gallons(mostHi * sc.amount_bbl)} gallons.</p>}
                  <p>No one can know the exact wind and currents. So we tested this spill {sc.members} times and changed them a little each time. The numbers you see are our best estimate: the middle result. “Could be” gives the lowest and highest.</p>
                  <p>EarthAtlas ran these tests with {ext(PYGNOME_URL, 'NOAA’s oil spill model')}. NOAA did not run or check them. They show what happens if no one responds to the spill.</p>
                </>}>
                  <BudgetBar bud={bud} amount={sc.amount_bbl} h={h} />
                  <div className={styles.budgetKey}>{budgetParts(bud).map(([label, x, color, short]) => <span key={label}><i style={{ background: color }} />{pct(x)} {short}</span>)}</div>
                </InfoLine>
              )}
            </div>
          )}

          {sc && (
            <div className={p.section}>
              <DatasetRow look="lit" storageKey="spillrisk.oil" name="Oil in the water" icon={<span style={{ display: 'inline-flex', color: show.oil ? '#fff' : undefined }}><DockIcon size={16}>{ICONS.oil}</DockIcon></span>} hue={OIL} on={show.oil} onToggle={() => setShow((s) => ({ ...s, oil: !s.oil }))}
                legend={<LegendSwatchRow swatch={<span className={styles.ramp}>{OIL_STEPS.map((o) => <span key={o} style={{ background: `color-mix(in srgb, ${OIL_MAP} ${o * 100}%, #1e536b)` }} />)}</span>}>Chance of oil here: low, medium, high</LegendSwatchRow>}
                controls={<><label className={styles.check}><input type="checkbox" checked={show.ones} onChange={() => setShow((s) => ({ ...s, ones: !s.ones }))} /> Also show spots only 1 of our 10 tests reached</label><label className={styles.check}><input type="checkbox" checked={show.reached} onChange={() => setShow((s) => ({ ...s, reached: !s.reached }))} /> Also show, faintly, everywhere it has been</label></>}
                info={<>Each square is about 1,800 feet wide. Its color shows the chance that oil is floating there at this hour. We tested the spill ten times, each with slightly different wind and currents. Low means oil was there in 2 or 3 tests, medium means 4 to 6, and high means 7 or more. Spots only 1 test reached are hidden unless you turn them on. The miles, acres and gallons still count all 10 tests. {ext(PYGNOME_URL, 'NOAA PyGNOME')}</>} />
              <DatasetRow look="lit" storageKey="spillrisk.coast" name="Oil on shore" icon={<DockIcon size={16}>{ICONS.coast}</DockIcon>} hue={ASHORE} on={show.coast} onToggle={() => setShow((s) => ({ ...s, coast: !s.coast }))}
                legend={<div className={styles.shades}>
                  {shadesFor(basemap).map((c, i) => <span key={c}><i style={{ background: c }} />{COAST_LABELS[i]}</span>)}
                  <em>gallons around each spot</em>
                </div>}
                info={<>Red marks every shore that oil reached in at least one of our ten tests. Once a shore has oil, it stays red. The shade shows how many gallons landed around that spot, in an area about 1,800 feet wide. Point at a spot to see more. Please don’t add spots together. Waves can lift oil off one shore and drop it on another, so the same oil can count twice. Our tests set no limit on how much oil a shore can hold. {ext(PYGNOME_URL, 'NOAA PyGNOME')}</>} />
              <DatasetRow look="lit" storageKey="spillrisk.near" name="Land near the oil" icon={<DockIcon size={16}>{ICONS.near}</DockIcon>} hue={NEAR} on={show.near} onToggle={() => setShow((s) => ({ ...s, near: !s.near }))}
                legend={<LegendSwatchRow swatch={<span className={styles.zones}><span style={{ '--edge': EDGE, '--fill': NEAR }} /><span style={{ '--edge': FAR_EDGE, '--fill': `color-mix(in srgb, ${NEAR} ${FAR_OPACITY * 100}%, transparent)` }} /></span>}>Within 0.7 miles, within 2.6 miles</LegendSwatchRow>}
                controls={<label className={styles.check}><input type="checkbox" checked={show.lots} onChange={() => setShow((s) => ({ ...s, lots: !s.lots }))} /> Show lots, buildings and house numbers up close</label>}
                info={<>The mustard color marks land close to a shore with oil on it, in at least half of our ten tests. After a 2007 tanker spill in South Korea, {ext('https://pmc.ncbi.nlm.nih.gov/articles/PMC3780322/', 'people living closest got sick most')}. Being near does not mean a place is harmed. Lots: {ext('https://gis.sanjuancountywa.gov/arcgis/rest/services', 'San Juan County')}, {ext(WA_PARCELS, 'Washington State')}, {ext(BC_PARCELS, 'British Columbia')}. British Columbia’s open lot map has no addresses or values.</>} />
            </div>
          )}

          {sc && !design && (
            <div className={p.section}>
              <ShorelineImpacts sc={sc} layers={index.shoreline} h={h} onSeek={(v) => { setHour(v); setPlaying(false) }} />
              <div className={styles.lead} style={{ marginTop: 12 }}>Impacts that can’t be measured</div>
              {/* Lovel's wording, final: do not edit (Josh 2026-12-26) */}
              <div className={styles.rights}>{RIGHTS}</div>
            </div>
          )}

          {sc && !design && (
            <div className={p.section}>
              <div className={styles.lead}>Other places oil could reach by {after(h)} <span className={styles.dim}>(likely = in 7 or more of our 10 tests)</span></div>
              {reachedGroups.length === 0 && <div className={styles.factDim}>{sc.impacts.length
                ? 'No protected areas or places at-risk animals need so far.'
                : `In all ${elapsed(maxH)}, this oil reaches no U.S. protected areas or places at-risk animals need. This list does not cover British Columbia.`}</div>}
              {GROUP_GROUPS.map(({ layer, label }) => {
                const gs = reachedGroups.filter((g) => g.layer === layer)
                if (!gs.length) return null
                return (
                  <LegendTurndown key={layer} storageKey={`spillrisk.imp.${layer}`} label={`${label} (${gs.length})`}>
                    {gs.map((g) => (
                      <div key={g.group} className={styles.imp}>
                        <div><b>{g.group === 'Data not available' ? 'Protected area with no name on file' : g.group}</b>{layer === 'padus' ? '' : `: ${fmt(g.n)} ${g.n === 1 ? 'place' : 'places'}`}{g.nl ? <span className={styles.likely}> · {fmt(g.nl)} likely</span> : null}</div>
                        <div className={styles.factDim}>Could be reached as early as {after(g.first[0])} · {ext(g.url, g.src)}</div>
                      </div>
                    ))}
                  </LegendTurndown>
                )
              })}
            </div>
          )}

          {marks.length > 0 && (
            <div className={p.section}>
              <LegendTurndown storageKey="spillrisk.response" label={`How soon would the emergency response arrive on scene? (${marks.length})`}>
                <div className={styles.factDim}>Time is counted from when someone <i>reports</i> the spill. <span className={styles.kRule}>Blue</span>: the longest that Washington and U.S. rules let ship owners plan to take. <span className={styles.kRecord}>Red</span>: how long it took in real Salish Sea spills.</div>
                {marks.map((m) => (
                  <div key={m.id} className={styles.imp}>
                    <div><button type="button" className={m.kind === 'rule' ? styles.markLink : styles.markLinkRec} onClick={() => { setHour(m.h); setPlaying(false) }}>{elapsed(m.h)}</button> {m.label}</div>
                    <div className={styles.factDim}>{m.detail} {ext(m.url, m.src)}{m.id === 'wa-24h' && workers}</div>
                  </div>
                ))}
                <div className={styles.factDim}>{RECOVERY_NOTE.text} {ext(RECOVERY_NOTE.url, RECOVERY_NOTE.src)}</div>
              </LegendTurndown>
            </div>
          )}

          {seafloor.available && <div className={p.section}><SeafloorRow look="lit" plain site="spillrisk" seafloor={seafloor} /></div>}

          <div className={styles.notice}>Tests run by EarthAtlas, not NOAA. No spill response is shown.</div>
          <SourcesFooter intro={only ? PACLINK_INTRO : SPILLRISK_SOURCES_INTRO} sections={[...(only ? PACLINK_SOURCES : [...SPILLRISK_SOURCES, ...(hasSets ? [ROUTE_SOURCES, PACIFIC_LINK_SOURCES] : [])]), ...(seafloor.available ? [seafloorSourcesSection(seafloor.index)] : [])]} notes={SPILLRISK_SOURCES_NOTES} />
        </div>
      </DockedPanel>
    </div>
    </ChartTipProvider>
  )
}

// The oil budget (middle of the ten runs) as one stacked bar; each part has its own mouseover
function BudgetBar({ bud, amount, h }) {
  const tip = useChartTip()
  const parts = budgetParts(bud)
  const rows = (on) => parts.map(([label, x, color]) => ({ color, label, value: `${pct(x)} · ${gallons(x * amount)} gallons`, on: label === on }))
  return (
    <div className={styles.budget}>
      {parts.map(([label, x, color]) => (
        <span key={label} style={{ width: pct(x), background: color }} {...tip({ head: `Where the oil is, ${after(h)}`, rows: rows(label), foot: `of ${gallons(amount)} gallons spilled (best estimate)` })} />
      ))}
    </div>
  )
}
