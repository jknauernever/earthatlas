/**
 * EarthAtlas /shoreline — Shoreline Explorer: Salish Sea Explorer's (salishsea.knauernever.com) default map, ported to
 * EarthAtlas for Friends of the San Juans (sanjuans.earthatlas.org/shoreline). Plan and decisions:
 * docs/SHORELINE_PORT_PLAN.md. The 16 layers on SSE's default "On the map" list, in its 8 rows, each drawn as SSE draws it
 * and only from SSE's zoom (src/shoreline/shorelineLayers.js, src/friends/habitatOverlay.js).
 *
 * Data: Friends + fish-use layers ship in public/shoreline-data (scripts/shoreline/import-sse-static.mjs) and
 * public/permits-data/friends-habitat.geojson; parcels + buildings are tiles of the County's own layers
 * (scripts/shoreline/bake-parcels.py → api/parcel-tiles, region shoreline-sjc).
 *
 * Follows docs/MAP_TOOL_CONVENTIONS.md: URL state (camera, basemap, photos, layers off, fish Color by), satellite
 * default, shared zoom badge / share / place search / basemap menu, style.load readiness, MapSheet on phones, the
 * shared left panel and sources rollup.
 */
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import mapboxgl from 'mapbox-gl'
import 'mapbox-gl/dist/mapbox-gl.css'
import { ensureWebGLSupport } from '../utils/webglSupport'
import { mapboxToken } from '../lib/mapboxToken.js'
import { flyToSearchResult } from '../lib/eaGeoSearch.js'
import { installPopupSheet } from '../lib/popupSheet.js'
import { keepPopupOnMap } from '../lib/popupFit.js'
import { installHoverTip } from '../lib/mapHoverTip.js'
import { scheduleViewCard, captureMapImage } from '../lib/shareCard.js'
import GeoSearch from '../components/GeoSearch.jsx'
import MapSearch from '../components/MapSearch.jsx'
import MapSheet from '../components/MapSheet.jsx'
import ZoomIndicator from '../components/ZoomIndicator.jsx'
import ShareControl from '../components/ShareControl.jsx'
import MapClip from '../components/clip/MapClip.jsx'
import SiteBrand from '../components/SiteBrand.jsx'
import { BRANDS } from '../lib/brand.js'
import { BasemapMenu, ImageryLine, useMapPhotos, writePhoto, useSeafloor, writeSeafloor, SeafloorRow } from '../components/basemap/index.js'
import { seafloorSourcesSection } from '../lib/seafloor.js'
import { DatasetRow, LegendTurndown, LegendSwatchRow, LegendFlow, LegendToggleRow, SourcesFooter } from '../components/panel/index.js'
import { useSiteContent, resolveTree } from '../lib/siteContent.js'
import { SITE, SHORELINE_TREE, GLYPHS, STYLE_LABELS, layerConfig, pinSpecOf } from './shorelineTree.js'
import { pinDataUri } from '../friends/habitatOverlay.js'
import { buildChooserCard, swatchHtml, escapeHtml } from '../friends/popupCard.js'
import {
  LAYERS as POPUP_LAYERS, buildFriendsPopup, featureTitle, fishUseEntries, fishUseLinesHtml, fishCodesForMode, fishIconSvg,
  installPopupCardHandlers, preloadFriendsContent,
} from '../friends/habitatPopups.js'
import { FRIENDS_PAGE } from '../permits/habitat.js'
import {
  ALL_IDS, FISH_COLOR_MODES, DEFAULT_FISH_MODE,
  mapboxZoom, loadShorelineData, addShorelineLayers, removeShorelineLayers, installParcelHover,
  CLICK_LAYERS, rowOfLayer, sseLayerId, isPinLayer,
} from './shorelineLayers.js'
import { SHORELINE_SOURCES, SHORELINE_SOURCES_INTRO } from './shorelineSources.js'
import WelcomeBox from './WelcomeBox.jsx'
import { CollectionRow } from '../collections/CollectionRows.jsx'
import EditMapBar from '../collections/EditMapBar.jsx'
// All editing lives in one dialog (collections, entries, the importer, the panel's datasets); loaded when opened
const EditDialog = lazy(() => import('../collections/EditDialog.jsx'))
// PROTOTYPE (localhost, ?wv=<sceneid>): EarthViews' boat-level 360° scenes with Friends' layers drawn in (src/shoreline/waterView)
const WaterView = lazy(() => import('./waterView/WaterView.jsx'))
const FilmDive = lazy(() => import('./waterView/FilmDive.jsx'))
import { useImmersive, useImmersiveTrack, bestScene, ivLinkHtml, withIvLink, trackHit, IV_HUE, IV_HIT_LAYER, IV_STRETCH_LAYER } from './waterView/track.js'
import { EV } from './waterView/earthviews.js'
import { useEcologySurvey, EcologySurveyRow, readEcoUrl, writeEcoUrl, ecoHit, ecoPick, ecoTipHtml, ecoCardHtml, ECO_LAYER, ECO_OVERVIEW_LAYER, ECO_SOURCES_SECTION } from './ecologySurvey.jsx'
const WV_HIT_LAYER = 'wv-pts'
const IV_ICON = <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke={IV_HUE} strokeWidth="2" /><ellipse cx="12" cy="12" rx="4" ry="9" fill="none" stroke={IV_HUE} strokeWidth="1.6" /><path d="M3 12h18" stroke={IV_HUE} strokeWidth="1.6" /></svg>
import { useCollectionEditing } from '../collections/useCollectionEditing.js'
import { filmSites, sceneNear, preloadScene } from './waterView/films.js'
import {
  useCollections, addCollectionLayers, raiseCollectionLayers, collectionHit, expandCluster, collectionTipHtml, openEntryPopup,
  readCollectionUrl, writeCollectionUrl, COLLECTION_LAYERS, mixPanelRows,
} from '../collections/collections.js'
import { fetchParcelDetail, loadFriendsProjects, buildPropertyPopupHtml, mountPropertyPopup, parcelBbox, parcelAddress } from './propertyPopup.js'
import q from '../quakes/QuakesApp.module.css'
import p from '../speciesOfConcern/SpeciesOfConcernApp.module.css'
import styles from './ShorelineApp.module.css'

installPopupSheet()
installPopupCardHandlers()

// SSE's default view (config/presets.ts: 48.605, -123.0 at Google zoom 10.8)
const DEFAULT_VIEW = { center: [-123.0, 48.605], zoom: mapboxZoom(10.8) }
const BASEMAPS = [
  { id: 'satellite', label: 'Satellite', style: 'mapbox://styles/mapbox/satellite-streets-v12' },
  { id: 'dark', label: 'Dark', style: 'mapbox://styles/mapbox/dark-v11' },
  { id: 'light', label: 'Light', style: 'mapbox://styles/mapbox/light-v11' },
  { id: 'streets', label: 'Streets', style: 'mapbox://styles/mapbox/streets-v12' },
  { id: 'outdoors', label: 'Outdoors', style: 'mapbox://styles/mapbox/outdoors-v12' },
]
const basemapStyleFor = (id) => (BASEMAPS.find((b) => b.id === id) || BASEMAPS[0]).style
const FISH_MODES = new Set(FISH_COLOR_MODES.map((m) => m.id))

// ─── Shareable URL state ────────────────────────────────────────────────────
//   bm, ph   basemap, photos       lat,lng,z   camera
//   off      layers turned off (ALL_IDS, comma)   fc   fish Color by (default chinook)
//   coff     collections turned off (ids, comma)  entry   the open collection entry (src/collections/collections.js)
function readUrlState() {
  const sp = new URLSearchParams(window.location.search)
  const num = (k) => { const v = sp.get(k); const n = v == null ? NaN : Number(v); return Number.isFinite(n) ? n : null }
  return {
    bm: sp.get('bm'), lat: num('lat'), lng: num('lng'), z: num('z'),
    off: new Set((sp.get('off') || '').split(',').filter((id) => ALL_IDS.includes(id))),
    fc: FISH_MODES.has(sp.get('fc')) ? sp.get('fc') : DEFAULT_FISH_MODE,
    col: readCollectionUrl(sp), wv: sp.get('wv'), film: num('film'), iv: sp.get('iv') === '1', eco: readEcoUrl(sp),
  }
}
function writeUrlQuery(qs) {
  const url = window.location.pathname + (qs ? '?' + qs : '') + window.location.hash
  if (url === window.location.pathname + window.location.search + window.location.hash) return
  window.history.replaceState(window.history.state, '', url)
}

const pinImg = (spec, size = 18) => <img src={pinDataUri(spec)} alt="" width={Math.round(size * 24 / 26)} height={size} className={styles.pin} />
const ext = (href, text) => <a className={p.src} href={href} target="_blank" rel="noopener noreferrer">{text}</a>
const line = (color, h = 4, opacity = 1) => <span className={styles.line} style={{ background: color, height: h, opacity }} />
// Filled-box icon for area layers (Salish Sea Explorer's swatches)
const box = (fill, stroke = fill) => <span className={styles.box} style={{ background: fill, borderColor: stroke }} />
// '#rrggbb' at an opacity
const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})` }
// Each row's pin (the chooser's swatch); rows without one get a line / fill swatch in the layer's color.
// node: the row's panel node (shorelineTree.js), so admin edits show here too.
function rowSwatch(row, node) {
  if (row === 'fish') return fishIconSvg(16)
  if (row === 'parcels') return swatchHtml('fill', node.style.line, rgba(node.style.line, 0.25))
  if (node?.style.glyph) return `<img src="${pinDataUri(pinSpecOf(node.style))}" alt="" style="width:14px;height:15px;object-fit:contain">`
  const c = POPUP_LAYERS[sseLayerId(row)]
  return swatchHtml(c.swatch === 'point' ? 'line' : c.swatch, node?.style.line || c.accent, node?.style.fill ? rgba(node.style.fill, 0.3) : c.swatchColor)
}
// The panel node behind a map row id (a leaf: 'kelp', 'docks', …)
const nodeOfLeaf = (tree, leaf) => Object.values(tree.byId).find((n) => n.leaf === leaf && n.kind !== 'class')
// A renamed layer's name for popups / hover / chooser (the popup's own name when not renamed)
const renamed = (n) => (n && n.name !== n.defaults.name ? n.name : undefined)
// Everything a click or hover touches (12 px box, SSE CHOOSER_TOL_PX), top first: one entry per line/area layer, one per
// layer + title for points, so distinct structures nearby are each offered.
function hitsAt(map, point, fishMode, tol = 6) {
  const live = CLICK_LAYERS.filter((id) => map.getLayer(id))
  const feats = live.length ? map.queryRenderedFeatures([[point.x - tol, point.y - tol], [point.x + tol, point.y + tol]], { layers: live }) : []
  const out = [], seen = new Set()
  for (const f of feats) {
    const row = rowOfLayer(f.layer.id)
    if (!row) continue
    const sse = sseLayerId(row), props = f.properties || {}
    const title = featureTitle(sse, props, { fishMode })
    const point0 = f.geometry?.type === 'Point'
    const key = point0 ? `${row}|${title}` : row
    if (seen.has(key)) continue
    seen.add(key)
    // Pins sit on their point (icon-anchor bottom), so the icon's middle is ~10 px above it: distance from there to the click
    const at = point0 ? map.project(f.geometry.coordinates) : null
    const dist = at ? Math.hypot(at.x - point.x, at.y - 10 - point.y) : Infinity
    out.push({ row, sse, props, title, pin: isPinLayer(f.layer.id), dist })
  }
  const parcel = map.getLayer('sl-parcels-fill') && map.getLayoutProperty('sl-parcels-fill', 'visibility') !== 'none'
    ? map.queryRenderedFeatures(point, { layers: ['sl-parcels-fill'] })[0] : null
  if (parcel) out.push({ row: 'parcels', props: parcel.properties, fid: parcel.properties.fid, title: `Parcel ${parcel.properties.PIN}`, pin: false })
  return out
}

const FRIENDS_BRAND = BRANDS.find((b) => b.id === 'friends')

// site: whose panel edits this page reads and writes (content.nav_node.site). staging: /friends-staging, the same map
// with its own panel edits, where the Friends of the San Juans team tries changes (Josh 2026-12-01). It is unlisted:
// not linked, not in the sitemap, and search engines are asked not to index it.
export default function ShorelineApp({ site = SITE, staging = false }) {
  const containerRef = useRef(null)
  const mapRef = useRef(null)
  const ctlRef = useRef(null)
  const popupRef = useRef(null)
  const clickRef = useRef(null)
  const fishModeRef = useRef(null)
  const [mapReady, setMapReady] = useState(false)
  const [styleLoads, setStyleLoads] = useState(0)
  const captureShareImage = () => (mapRef.current ? captureMapImage(mapRef.current) : Promise.resolve(null))

  const initial = useMemo(() => readUrlState(), [])
  const initialCamera = Number.isFinite(initial.lat) && Number.isFinite(initial.lng) && Number.isFinite(initial.z)
    ? { lat: initial.lat, lng: initial.lng, zoom: initial.z } : null
  const [basemap, setBasemap] = useState(() => (BASEMAPS.some((b) => b.id === initial.bm) ? initial.bm : 'satellite'))
  const photos = useMapPhotos(mapRef, { mapReady, basemap })
  // Seafloor depth (lib/seafloor.js): on by default with its row in the panel, as on every site (Josh 2026-12-01, later the same day than the sf=1-only rule it replaces).
  const seafloor = useSeafloor(mapRef, { mapReady, photo: photos.photo })
  const [mapView, setMapView] = useState(initialCamera)
  const [off, setOff] = useState(initial.off)
  const [fishMode, setFishMode] = useState(initial.fc)
  const [data, setData] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const zoom = mapView?.zoom ?? DEFAULT_VIEW.zoom
  fishModeRef.current = fishMode
  // Admin-edited panel (order, names, text, colors, icons, zooms, removed, popup images): src/lib/siteContent.js
  const sc = useSiteContent(site)
  // The "Edit this map" dialog (src/collections/EditDialog.jsx): null, or { entryId? } while it is open
  const [editOpen, setEditOpen] = useState(null)
  const tree = useMemo(() => resolveTree(SHORELINE_TREE, sc.content), [sc.content])
  const cfg = useMemo(() => layerConfig(tree), [tree])
  const cfgKey = JSON.stringify(cfg)
  const treeRef = useRef(tree)
  treeRef.current = tree
  const effOff = useMemo(() => new Set([...off, ...cfg.removed]), [off, cfg])
  const effOffKey = [...effOff].sort().join(',')
  useEffect(() => { preloadFriendsContent() }, [])
  // Collections (docs/COLLECTIONS_PLAN.md): published collections + entries for this subsite, pins on top of the map
  // Editing them happens in the "Edit this map" dialog; while it is open the tree also carries hidden collections
  const colEditing = !!editOpen
  const ed = useCollectionEditing(site, { active: colEditing })
  const col = useCollections(site, { glyphs: GLYPHS, manage: colEditing ? ed.manage : null })
  const canEditRef = useRef(false)
  canEditRef.current = ed.standing?.state === 'ok'
  const wasColEditing = useRef(false)
  useEffect(() => {
    if (wasColEditing.current && !colEditing) col.refresh()
    wasColEditing.current = colEditing
  }, [colEditing]) // eslint-disable-line react-hooks/exhaustive-deps
  const colTreeRef = useRef(col.tree)
  colTreeRef.current = col.tree
  const [colOff, setColOff] = useState(initial.col.off)
  const [openEntry, setOpenEntry] = useState(initial.col.entry)
  const entryLinkRef = useRef(null)
  // The Immersive Shoreline View and the WA Ecology layer are on /friends-staging only (Josh 2026-12-18): on /shoreline
  // their rows, popup link and URL flags (wv, iv, eco) do nothing and none of their data is fetched.
  const preview = staging
  const [wvScene, setWvScene] = useState(preview ? initial.wv ?? null : null)   // the immersive view's open scene; null = closed
  // ─── Immersive Shoreline View on the map: its track layer (a panel row, off to start) and the link on popups ───
  const [ivOn, setIvOn] = useState(preview && initial.iv)
  // ─── WA Ecology Shoreline Modifications (prototype; Ecology's survey, apart from Friends' layers) ───
  const [ecoOn, setEcoOn] = useState(preview && initial.eco.on)
  const [ecoOff, setEcoOff] = useState(initial.eco.off)
  useEcologySurvey(mapRef, { on: ecoOn && mapReady, off: ecoOff, styleLoads })
  const iv = useImmersive(preview, mapRef, mapView), ivScenes = iv.scenes
  const ivYears = iv.manifest ? [...new Set(iv.manifest.tours.map((t) => t.year))].sort() : []
  // 360° film sites: collection entries that link to a film (src/shoreline/waterView/films.js); `film` = the one playing
  const films = useMemo(() => (preview ? filmSites(col.tree, colOff) : []), [preview, col.tree, colOff])
  const [film, setFilm] = useState(preview && initial.wv != null ? initial.film : null)
  const ivStart = useRef({ scene: preview ? initial.wv : null, target: null })   // where the view opens: the photo, and the spot to face
  const ivBack = useRef(null)   // the map's framing before the view opened, put back when it closes
  // ─── Diving in from the map (a click on a film site's pin): the map flies down to the site, tilting to face the way
  // the nearest shoreline photo faces it; the photo comes up out of the map; the view settles on the dome and goes
  // under (WaterView's arrival). The whole flight the first time in a visit, a short one after that. ───
  const [intro, setIntro] = useState(null)   // { film, at, quick }: handed to the view as it opens
  const diveRun = useRef(0)
  const [solo, setSolo] = useState(null)   // a film playing straight over the map, at a site no shoreline photo reaches
  const closeSolo = () => { const b = solo?.back; setSolo(null); if (b) mapRef.current?.jumpTo(b) }
  const ivScenesRef = useRef(ivScenes)
  ivScenesRef.current = ivScenes
  // The dot or pin just clicked pulses for the length of the flight, so it is clear what the map is flying to
  const pingRef = useRef(null)
  const ping = (lngLat) => {
    pingRef.current?.remove()
    const el = document.createElement('div'); el.className = styles.flyPing
    pingRef.current = lngLat ? new mapboxgl.Marker({ element: el }).setLngLat(lngLat).addTo(mapRef.current) : null
  }
  // The first leg of a flight. From far out it is a drop; from close in (already at street scale) the map only tilts
  // and turns where it is: a flight there would climb away from the spot and come back
  const firstLeg = (map, back, o) => (back.zoom >= 15.5
    ? map.easeTo({ ...o, zoom: Math.max(o.zoom, Math.min(back.zoom, 18.1)), duration: Math.min(o.duration, 2000), curve: undefined })
    : map.flyTo(o))
  const startDive = async (entryId, at = 0) => {
    const map = mapRef.current, site = films.find((f) => f.id === entryId)
    if (!map || !site) return false
    popupRef.current?.remove()
    const run = ++diveRun.current
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    let seen = false
    try { seen = sessionStorage.getItem('ea.dive.seen') === '1'; sessionStorage.setItem('ea.dive.seen', '1') } catch { /* private mode */ }
    // On the dev server every dive is the full one, so the flight can be watched again without opening a new tab
    const quick = calm || (seen && !import.meta.env.DEV)
    const back = { center: map.getCenter(), zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() }
    ping([site.lng, site.lat])
    const found = await sceneNear(site).catch(() => null)
    if (run !== diveRun.current) return true
    const smooth = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)
    const box = map.getContainer()
    box.classList.add('ea-diving')   // hover labels and cards stay out of the flight (ShorelineApp.module.css)
    const landed = () => { box.classList.remove('ea-diving'); ping(null) }
    if (!found) {
      // No shoreline photo reaches this site (inland): fly down over the aerial and go under from the map itself
      firstLeg(map, back, { center: [site.lng, site.lat], zoom: 16.5, pitch: 60, bearing: quick ? 0 : 40, duration: quick ? 900 : 3200, curve: quick ? 1.25 : 1.5, easing: smooth, essential: !calm })
      map.once('moveend', () => { landed(); if (run === diveRun.current) setSolo({ site, at, back, rise: quick ? 550 : 1500 }) })
      return true
    }
    preloadScene(found.scene)
    // The first time it is one turn, carried through three steps without stopping: a quick drop toward the site, a low
    // swirl in over the water, then the photo itself keeps turning the same way until it faces the dome. The turn goes
    // whichever way round makes it at least half a circle. Repeat visits get one short move.
    const cw = (((found.bearing - back.bearing) % 360) + 360) % 360
    const dir = cw >= 180 ? 1 : -1, total = dir > 0 ? cw : 360 - cw
    const DROP = 30, SWIRL = 70, swing = dir * (total - DROP - SWIRL)   // degrees left for the photo: 80 to 260
    const arrive = () => {
      landed()
      if (run !== diveRun.current) return
      ivBack.current = back
      setIntro({ film: site.id, at, quick, swing: quick ? 0 : swing })
      ivStart.current = { scene: found.scene.id, target: { lng: site.lng, lat: site.lat } }; setWvScene(found.scene.id)
      // Once the photo covers the map, lay the map flat and north-up again for the view's inset map
      setTimeout(() => { if (run === diveRun.current) map.jumpTo({ pitch: 0, bearing: 0 }) }, quick ? 450 : 1500)
    }
    if (quick) {
      firstLeg(map, back, { center: [site.lng, site.lat], zoom: 17.8, pitch: 74, bearing: found.bearing, duration: 900, curve: 1.25, easing: smooth, essential: !calm })
      map.once('moveend', arrive)
    } else {
      firstLeg(map, back, { center: [site.lng, site.lat], zoom: 16.6, pitch: 62, bearing: back.bearing + dir * DROP, duration: 2600, curve: 1.4, easing: (t) => t * t * (1.6 - 0.6 * t), essential: true })
      map.once('moveend', () => {
        if (run !== diveRun.current) return landed()
        map.easeTo({ center: [site.lng, site.lat], zoom: 18.1, pitch: 80, bearing: back.bearing + dir * (DROP + SWIRL), duration: 2600, easing: (t) => t, essential: true })
        map.once('moveend', arrive)
      })
    }
    return true
  }
  const startDiveRef = useRef(startDive)
  startDiveRef.current = startDive
  // Opening a surface photo from the map takes the same flight as a film dive: the drop, the low swirl, then the photo.
  // The first time in a visit the photo then turns half a circle onto its first view (WaterView), so it reads as a
  // 360; after that the flight is short and the photo simply opens.
  const openImmersive = (scene, target = null) => {
    const map = mapRef.current
    popupRef.current?.remove()
    const run = ++diveRun.current; setIntro(null)
    const sc = ivScenesRef.current.find((s) => s.id === scene)
    const open = (it) => { setIntro(it); ivStart.current = { scene, target }; setWvScene(scene) }
    if (!map || !sc || wvScene != null) { if (map) ivBack.current = { center: map.getCenter(), zoom: map.getZoom() }; return open(null) }
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    let seen = false
    try { seen = sessionStorage.getItem('ea.iv.seen') === '1'; sessionStorage.setItem('ea.iv.seen', '1') } catch { /* private mode */ }
    const quick = calm || (seen && !import.meta.env.DEV)
    const back = { center: map.getCenter(), zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() }
    const smooth = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)
    const box = map.getContainer(), center = [sc.lng, sc.lat]
    box.classList.add('ea-diving'); ping(center)
    const landed = () => { box.classList.remove('ea-diving'); ping(null) }
    const arrive = () => {
      landed()
      if (run !== diveRun.current) return
      ivBack.current = back
      open(quick ? { film: null, quick: true } : { film: null, quick: false, half: true })
      setTimeout(() => { if (run === diveRun.current) map.jumpTo({ pitch: 0, bearing: 0 }) }, quick ? 450 : 1500)
    }
    // The way the photo will first face, as near as the map can tell: at the thing it was opened for, else along its travel
    const b = target ? Math.atan2((target.lng - sc.lng) * Math.cos(sc.lat * Math.PI / 180), target.lat - sc.lat) * 180 / Math.PI : sc.heading || 0
    if (quick) {
      firstLeg(map, back, { center, zoom: 17.8, pitch: 74, bearing: b, duration: 900, curve: 1.25, easing: smooth, essential: !calm })
      map.once('moveend', () => arrive(b))
    } else {
      firstLeg(map, back, { center, zoom: 16.6, pitch: 62, bearing: b - 250, duration: 2600, curve: 1.4, easing: (t) => t * t * (1.6 - 0.6 * t), essential: true })
      map.once('moveend', () => {
        if (run !== diveRun.current) return landed()
        map.easeTo({ center, zoom: 18.1, pitch: 80, bearing: b - 180, duration: 2600, easing: (t) => t, essential: true })
        map.once('moveend', () => arrive(b - 180))
      })
    }
  }
  const openImmersiveRef = useRef(openImmersive)
  openImmersiveRef.current = openImmersive
  const closeImmersive = () => { diveRun.current++; setIntro(null); setWvScene(null); setFilm(null); const b = ivBack.current; ivBack.current = null; if (b) setTimeout(() => mapRef.current?.jumpTo({ ...b, padding: { top: 0, right: 0, bottom: 0, left: 0 } }), 0) }
  useImmersiveTrack(mapRef, { on: ivOn && wvScene == null && mapReady, overview: iv.overview, scenes: ivScenes, styleLoads })
  // The link for a spot, or '' when no photo shows it
  const ivLinkAt = (lngLat) => ivLinkHtml(bestScene(ivScenes, (data?.geology?.features || []).flatMap((f) => (f.geometry?.type === 'LineString' ? [f.geometry.coordinates] : f.geometry?.type === 'MultiLineString' ? f.geometry.coordinates : [])), lngLat.lng, lngLat.lat))
  useEffect(() => {
    const onClick = (e) => {
      const a = e.target.closest?.('[data-iv]')
      if (!a) return
      e.preventDefault()
      const [scene, lng, lat] = a.dataset.iv.split('|').map(Number)
      openImmersiveRef.current(scene, { lng, lat })
    }
    document.addEventListener('click', onClick)
    return () => document.removeEventListener('click', onClick)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ─── Popups (SSE FeaturePopup): a pin opens its card; a line or area with others within reach offers "What's here" ───
  // A feature's card (also shown inside the water-view prototype's panel). hit: { row, props }
  const featureCardHtml = (hit) => {
    const n = nodeOfLeaf(treeRef.current, hit.row)
    return buildFriendsPopup(hit.sse || sseLayerId(hit.row), hit.props, { fishMode: fishModeRef.current, related: false, detailsExpanded: true,
      layerName: renamed(n), photos: n?.media || [], autoPhotos: n?.style.autoPhotos !== false })  // /shoreline (Josh 2026-11-09): no "Related content from Friends"; "All details" starts open
  }
  const openFeature = (hit, lngLat) => {
    const map = mapRef.current
    if (!map) return
    if (hit.row === 'parcels') return openParcel(hit.fid, lngLat)
    const link = ivLinkAt(lngLat), html = () => withIvLink(featureCardHtml(hit), link)
    popupRef.current?.remove()
    const popup = new mapboxgl.Popup({ maxWidth: '360px', offset: 10 }).setLngLat(lngLat).setHTML(html()).addTo(map)
    preloadFriendsContent().then(() => { if (popup.isOpen()) popup.setHTML(html()) })
    popupRef.current = keepPopupOnMap(popup)
  }
  // A collection entry's card; its id goes in the URL while it's open
  const openCollectionEntry = (entryId, { fly = false } = {}) => {
    const map = mapRef.current, t = colTreeRef.current, entry = t.entries.get(entryId)
    if (!map || !entry) return false
    popupRef.current?.remove()
    if (fly) map.jumpTo({ center: [entry.lon, entry.lat], zoom: Math.max(map.getZoom(), 14) })
    const u = new URL(window.location.href)
    u.searchParams.set('entry', String(entryId)); u.searchParams.delete('coff')
    // People who edit here get "Edit" on the card: it opens the dialog on this entry (the server decides what they may change)
    const canEdit = canEditRef.current
    const popup = openEntryPopup(map, t, entry, { permalink: u.pathname + '?' + u.searchParams.toString(), onClose: () => { if (popupRef.current === popup) setOpenEntry(null) },
      onEdit: canEdit ? () => { popup.remove(); setEditOpen({ entryId }) } : undefined })
    popupRef.current = popup
    setOpenEntry(entryId)
    // A film site's card: choosing a film dives in to it (the link itself still opens YouTube in a new tab on ⌘-click)
    const site = !colEditing && films.find((f) => f.id === entryId)
    if (site) popup.getElement()?.addEventListener('click', (ev) => {
      const a = ev.target.closest?.('a[href]'); if (!a || ev.metaKey || ev.ctrlKey || ev.shiftKey) return
      const k = site.films.findIndex((f) => a.href.includes(f.id))
      if (k < 0) return
      ev.preventDefault(); popup.remove(); startDiveRef.current(entryId, k)
    })
    return true
  }
  // The property report (SSE handleParcelClick): one detail shard, the parcel outlined on the map
  const openParcel = (fid, lngLat) => {
    const map = mapRef.current
    if (!map || fid == null) return
    popupRef.current?.remove()
    ctlRef.current?.setSelected(fid)
    const bbox = parcelBbox(map.querySourceFeatures('sl-parcels', { sourceLayer: 'parcels', filter: ['==', ['get', 'fid'], Number(fid)] }))
    const popup = new mapboxgl.Popup({ maxWidth: '600px', offset: 10 }).setLngLat(lngLat)
      .setHTML('<div class="fp"><div class="fp-body"><div class="fp-sub">Loading property report…</div></div></div>').addTo(map)
    let unmount = () => {}
    popup.on('close', () => { unmount(); if (popupRef.current === popup) ctlRef.current?.setSelected(null) })
    popupRef.current = keepPopupOnMap(popup)
    Promise.all([fetchParcelDetail(fid), loadFriendsProjects(), preloadFriendsContent()]).then(([rec, projects]) => {
      if (!popup.isOpen()) return
      if (!rec) { popup.setHTML('<div class="fp"><div class="fp-body"><div class="fp-sub">This property’s report did not load. Click it again to retry.</div></div></div>'); return }
      popup.setHTML(withIvLink(buildPropertyPopupHtml(fid, rec, [lngLat.lng, lngLat.lat], projects), ivLinkAt(lngLat)))
      unmount = mountPropertyPopup(popup.getElement(), { at: [lngLat.lng, lngLat.lat], bbox, fid })
    })
  }
  // The same report for the immersive view's own card (the map popup would sit under the photo): { html, mount }
  const parcelReport = async (fid, at) => {
    const map = mapRef.current
    popupRef.current?.remove()
    ctlRef.current?.setSelected(fid)
    const bbox = parcelBbox(map.querySourceFeatures('sl-parcels', { sourceLayer: 'parcels', filter: ['==', ['get', 'fid'], Number(fid)] }))
    const [rec, projects] = await Promise.all([fetchParcelDetail(fid), loadFriendsProjects(), preloadFriendsContent()])
    if (!rec) return { html: '<div class="fp"><div class="fp-body"><div class="fp-sub">This property’s report did not load. Click it again to retry.</div></div></div>' }
    return { html: buildPropertyPopupHtml(fid, rec, [at.lng, at.lat], projects), mount: (root) => mountPropertyPopup(root, { at: [at.lng, at.lat], bbox, fid }) }
  }
  // Search: an address inside a parcel opens that parcel's report once the map has flown there (decision 5)
  const onSearch = (r) => {
    const map = mapRef.current
    if (!map) return
    flyToSearchResult(map, r)
    if (r.bbox || !Number.isFinite(r.lng) || !Number.isFinite(r.lat)) return
    map.once('moveend', () => map.once('idle', () => {
      const hit = map.getLayer('sl-parcels-fill') && map.queryRenderedFeatures(map.project([r.lng, r.lat]), { layers: ['sl-parcels-fill'] })[0]
      if (hit) openParcel(hit.properties.fid, { lng: r.lng, lat: r.lat })
    }))
  }
  clickRef.current = (e) => {
    const map = mapRef.current
    // Collections sit on top: a pin opens its entry, a cluster zooms in
    // Inside the immersive view, a dot on its inset track is WaterView's own; a stretch marker zooms in (track.js)
    for (const id of [WV_HIT_LAYER, IV_STRETCH_LAYER]) if (map.getLayer(id) && map.queryRenderedFeatures([[e.point.x - 5, e.point.y - 5], [e.point.x + 5, e.point.y + 5]], { layers: [id] }).length) return
    const ch = collectionHit(map, e.point)
    if (ch?.cluster) { popupRef.current?.remove(); return expandCluster(map, ch.cluster) }
    if (ch?.entryId) {
      // A film site with one film dives straight in; with several its card opens and the film chosen there dives in
      const site = !colEditing && films.find((f) => f.id === ch.entryId)
      if (site && site.films.length === 1) return startDive(site.id)
      return openCollectionEntry(ch.entryId)
    }
    const hits = hitsAt(map, e.point, fishModeRef.current)
    popupRef.current?.remove()
    // The immersive track's photo dot and Ecology's survey line are things at this spot too. Alone, each opens directly;
    // with anything else there (a dock pin beside the track, Friends' shoreline under Ecology's), the "things at this
    // spot" card lists them all so the choice is the user's (Josh 2026-12-18).
    const dot = trackHit(map, e.point), eco = ecoHit(map, e.point)
    if (dot || eco) {
      const openExtra = (x) => {
        if (x.kind === 'iv') return openImmersive(x.id)
        const popup = new mapboxgl.Popup({ maxWidth: '360px', offset: 10 }).setLngLat(e.lngLat).setHTML(withIvLink(ecoCardHtml(x.feat), ivLinkAt(e.lngLat))).addTo(map)
        popupRef.current = keepPopupOnMap(popup)
      }
      const t = treeRef.current, pinHits = hits.filter((h) => h.pin).sort((a, b) => a.dist - b.dist)
      // A photo dot is a deliberate target, so the property that happens to lie under it is left out of the list
      const others = pinHits.length ? pinHits : hits.filter((h) => !(dot && h.row === 'parcels'))
      const picks = [
        ...(dot ? [{ kind: 'iv', id: dot.id, swatch: swatchHtml('line', IV_HUE, IV_HUE), layerName: 'Immersive Shoreline View', title: `360° photo from the water, ${dot.year}` }] : []),
        ...(eco ? [{ kind: 'eco', feat: eco, swatch: swatchHtml('line', ecoPick(eco).color, ecoPick(eco).color), layerName: ecoPick(eco).layerName, title: ecoPick(eco).title }] : []),
        ...others.map((h) => ({ kind: 'hit', h, swatch: rowSwatch(h.row, nodeOfLeaf(t, h.row)), layerName: h.row === 'parcels' ? nodeOfLeaf(t, 'parcels').name : renamed(nodeOfLeaf(t, h.row)) || POPUP_LAYERS[h.sse].name, title: h.title,
          titleHtml: h.row === 'fish' ? fishUseLinesHtml(fishUseEntries(h.props, fishCodesForMode(fishModeRef.current))) : undefined })),
      ]
      const pick = (x) => (x.kind === 'hit' ? openFeature(x.h, e.lngLat) : openExtra(x))
      if (picks.length === 1) return pick(picks[0])
      const popup = new mapboxgl.Popup({ maxWidth: '320px', offset: 10 }).setLngLat(e.lngLat).setHTML(buildChooserCard(picks)).addTo(map)
      popup.getElement().addEventListener('click', (ev) => {
        const b = ev.target.closest?.('[data-fp-pick]')
        if (b) pick(picks[Number(b.dataset.fpPick)])
      })
      popupRef.current = keepPopupOnMap(popup)
      return
    }
    if (!hits.length) return
    // Pins open directly: the one nearest the cursor, so stacked pins (a dock beside a shoreform pin) are each reachable
    const pins = hits.filter((h) => h.pin).sort((a, b) => a.dist - b.dist)
    if (pins.length) return openFeature(pins[0], e.lngLat)
    if (hits.length === 1) return openFeature(hits[0], e.lngLat)
    const t = treeRef.current, order = layerConfig(t).order
    const rank = (h) => order.indexOf(h.row)
    const rows = hits.map((h, i) => ({ h, i })).sort((a, b) => rank(a.h) - rank(b.h) || a.i - b.i).map((x) => x.h)
    const card = rows.map((h) => ({
      swatch: rowSwatch(h.row, nodeOfLeaf(t, h.row)), layerName: h.row === 'parcels' ? nodeOfLeaf(t, 'parcels').name : renamed(nodeOfLeaf(t, h.row)) || POPUP_LAYERS[h.sse].name, title: h.title,
      titleHtml: h.row === 'fish' ? fishUseLinesHtml(fishUseEntries(h.props, fishCodesForMode(fishModeRef.current))) : undefined,
    }))
    const popup = new mapboxgl.Popup({ maxWidth: '320px', offset: 10 }).setLngLat(e.lngLat).setHTML(buildChooserCard(card)).addTo(map)
    popup.getElement().addEventListener('click', (ev) => {
      const b = ev.target.closest?.('[data-fp-pick]')
      if (b) openFeature(rows[Number(b.dataset.fpPick)], e.lngLat)
    })
    popupRef.current = keepPopupOnMap(popup)
  }

  useEffect(() => {
    const ac = new AbortController()
    loadShorelineData(ac.signal).then(setData).catch((e) => { if (e.name !== 'AbortError') setLoadError('The shoreline layers did not load. Reload to try again.') })
    return () => ac.abort()
  }, [])

  // ─── Map init (once) ──────────────────────────────────────────────────────
  useEffect(() => {
    if (!mapboxToken || !containerRef.current || mapRef.current) return
    if (!ensureWebGLSupport(containerRef.current)) return
    mapboxgl.accessToken = mapboxToken
    const map = new mapboxgl.Map({
      container: containerRef.current, style: basemapStyleFor(basemap),
      center: initialCamera ? [initialCamera.lng, initialCamera.lat] : DEFAULT_VIEW.center,
      zoom: initialCamera ? initialCamera.zoom : DEFAULT_VIEW.zoom,
      // North-up and flat: the Friends overlays are painted in screen space (as on Salish Sea Explorer)
      dragRotate: false, pitchWithRotate: false, touchPitch: false,
      preserveDrawingBuffer: true,
    })
    map.touchZoomRotate.disableRotation()
    mapRef.current = map
    map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'top-right')
    map.on('moveend', () => { const c = map.getCenter(); setMapView({ lat: c.lat, lng: c.lng, zoom: map.getZoom() }) })
    map.on('zoom', () => ctlRef.current?.thin())
    map.on('style.load', () => { ctlRef.current = null; setStyleLoads((n) => n + 1); setMapReady(true) })
    const offHover = installParcelHover(map)
    map.on('click', (e) => clickRef.current?.(e))
    // Hover card (SSE's hover label): "Layer · title", or the fish line's species and levels
    const offTip = installHoverTip(map, {
      layers: [IV_HIT_LAYER, IV_STRETCH_LAYER, ECO_LAYER, ECO_OVERVIEW_LAYER, ...COLLECTION_LAYERS, ...CLICK_LAYERS, 'sl-parcels-fill'],
      html: (feats) => {
        const st = feats.find((x) => x.layer.id === IV_STRETCH_LAYER)
        if (st) return `<div class="${styles.tip}"><b>Immersive Shoreline View</b><div>${escapeHtml(st.properties.label)} taken ${escapeHtml(st.properties.day)}</div><div>Click to zoom in</div></div>`
        const iv = feats.find((x) => x.layer.id === IV_HIT_LAYER)
        if (iv) return `<div class="${styles.tip}"><b>Immersive Shoreline View</b><div>360° photo taken in ${escapeHtml(String(iv.properties.year))}</div><div>Click to look around from here</div></div>`
        const cf = feats.find((x) => COLLECTION_LAYERS.includes(x.layer.id))
        if (cf) return collectionTipHtml(colTreeRef.current, cf, styles.tip)
        const f = feats.find((x) => rowOfLayer(x.layer.id))
        const ef = feats.find((x) => x.layer.id === ECO_LAYER || x.layer.id === ECO_OVERVIEW_LAYER)
        if (ef && !(f && feats.indexOf(f) < feats.indexOf(ef))) return ecoTipHtml(ef, styles.tip)
        if (!f) {
          // Nothing else here: the property under the pointer (its report opens on click)
          const pc = feats.find((x) => x.layer.id === 'sl-parcels-fill')
          if (!pc) return null
          // The street address leads (Josh 2026-12-17); the parcel number leads only where the county has no address.
          // The address comes from the parcel's detail shard, so the first hover fills in when it arrives.
          const fid = pc.properties.fid, layer = escapeHtml(nodeOfLeaf(treeRef.current, 'parcels').name), pin = escapeHtml(pc.properties.PIN)
          const inner = (addr) => (addr ? `<b>${escapeHtml(addr)}</b><div>${layer} · Parcel ${pin}</div>` : `<b>${layer}</b> · Parcel ${pin}`) + '<div>Click for its property report</div>'
          const addr = parcelAddress(fid, (id, a) => { document.querySelectorAll(`[data-parcel-tip="${id}"]`).forEach((el) => { el.innerHTML = inner(a) }) })
          return `<div class="${styles.tip}" data-parcel-tip="${fid}">${inner(addr)}</div>`
        }
        const row = rowOfLayer(f.layer.id), sse = sseLayerId(row)
        if (row === 'fish') return `<div class="${styles.tip}">${fishUseLinesHtml(fishUseEntries(f.properties), fishCodesForMode(fishModeRef.current))}</div>`
        return `<div class="${styles.tip}"><b>${escapeHtml(renamed(nodeOfLeaf(treeRef.current, row)) || POPUP_LAYERS[sse].name)}</b> · ${escapeHtml(featureTitle(sse, f.properties))}</div>`
      },
    })
    return () => { offHover(); offTip(); popupRef.current?.remove(); map.remove(); mapRef.current = null; ctlRef.current = null; setMapReady(false) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Layers go on once the data and the panel content are in, after every style load (basemap switch), and again
  // whenever an admin changes a color, icon or zoom (taken off and re-added with the new settings)
  const builtRef = useRef('')
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady || !data || !sc.ready) return
    const has = !!map.getSource('sl-parcels')
    if (has && builtRef.current === cfgKey) return
    if (has) removeShorelineLayers(map)
    builtRef.current = cfgKey
    ctlRef.current = addShorelineLayers(map, data, cfg)
    ctlRef.current.setFishMode(fishMode)
    ctlRef.current.setVisible(effOff)
    raiseCollectionLayers(map)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady, styleLoads, data, sc.ready, cfgKey])

  // Collection pins: after every style load, and whenever collections are turned on/off
  const colOffKey = [...colOff].sort().join(',')
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady || !col.ready) return
    addCollectionLayers(map, col.tree, colOff)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady, styleLoads, col.ready, col.tree, colOffKey])
  // A shared link with ?entry= opens that entry once its collection has loaded (and goes to it unless the link sets the view)
  const entryOpenedRef = useRef(false)
  useEffect(() => {
    if (entryOpenedRef.current || !mapReady || !col.ready || !initial.col.entry) return
    entryOpenedRef.current = true
    if (!openCollectionEntry(initial.col.entry, { fly: !initialCamera })) setOpenEntry(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady, col.ready])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { ctlRef.current?.setVisible(effOff) }, [effOffKey])
  useEffect(() => { ctlRef.current?.setFishMode(fishMode) }, [fishMode])

  // ─── Basemap switch ───────────────────────────────────────────────────────
  const appliedBasemapRef = useRef(basemap)
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady || appliedBasemapRef.current === basemap) return
    appliedBasemapRef.current = basemap
    map.setStyle(basemapStyleFor(basemap))   // style.load re-adds the layers
  }, [basemap, mapReady])

  // ─── Persist the view to the URL ──────────────────────────────────────────
  useEffect(() => {
    const sp = new URLSearchParams()
    if (basemap !== 'satellite') sp.set('bm', basemap)
    writePhoto(sp, photos.photo)
    writeSeafloor(sp, seafloor)
    if (mapView) { sp.set('lat', mapView.lat.toFixed(4)); sp.set('lng', mapView.lng.toFixed(4)); sp.set('z', mapView.zoom.toFixed(1)) }
    if (off.size) sp.set('off', ALL_IDS.filter((id) => off.has(id)).join(','))
    if (fishMode !== DEFAULT_FISH_MODE) sp.set('fc', fishMode)
    writeCollectionUrl(sp, { off: colOff, entry: openEntry })
    if (wvScene != null) sp.set('wv', String(wvScene))
    if (wvScene != null && film != null) sp.set('film', String(film))
    if (ivOn) sp.set('iv', '1')
    writeEcoUrl(sp, ecoOn, ecoOff)
    writeUrlQuery(sp.toString())
    if (mapReady) scheduleViewCard(captureShareImage)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [basemap, photos.photo, seafloor.on, seafloor.available, mapView, off, fishMode, mapReady, colOff, openEntry, wvScene, film, ivOn, ecoOn, ecoOff])

  useEffect(() => {
    const prev = document.title
    document.title = `${staging ? 'Staging · ' : ''}Salish Sea Explorer: Shoreline Ecosystems — San Juan County · EarthAtlas`
    let robots = null
    if (staging) {
      robots = document.createElement('meta'); robots.name = 'robots'; robots.content = 'noindex, nofollow'
      document.head.appendChild(robots)
    }
    return () => { document.title = prev; robots?.remove() }
  }, [staging])

  if (!mapboxToken) return <div className={q.container}><div className={q.tokenError}>Missing <code>VITE_MAPBOX_TOKEN</code>.</div></div>

  const isOn = (id) => !off.has(id)
  const toggle = (id) => setOff((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
  // A group row is on while any member is; its switch turns them all off, or all back on
  const groupOn = (ids) => ids.some(isOn)
  const toggleGroup = (ids) => setOff((s) => { const n = new Set(s); const anyOn = ids.some((id) => !s.has(id)); for (const id of ids) anyOn ? n.add(id) : n.delete(id); return n })
  // Before a layer's zoom the row says from which zoom it shows (the zoom badge's numbers)
  // One line per dataset, as on Salish Sea Explorer: no descriptor, only a hint while zoom hides the layer
  const gate = (z) => (z && zoom < z ? `shows from zoom ${z}` : null)
  const kit = { glyphs: GLYPHS, styleLabels: STYLE_LABELS, pinUri: pinDataUri }
  const leafIds = (n) => n.children?.some((c) => c.kind === 'item') ? n.children.map((c) => c.leaf) : [n.leaf]
  const itemSwatch = (c) => (c.style.fill ? box(rgba(c.style.fill, 0.45), c.style.line || c.style.fill)
    : <span className={styles.pinSwatch}>{c.style.line && line(c.style.line, 3)}{c.style.glyph && pinImg(pinSpecOf(c.style), 16)}</span>)
  const rowIcon = (n) => {
    if (n.style.glyph) return pinImg(pinSpecOf(n.style), 18)
    if (n.id === 'parcels') return box(rgba(n.style.line, 0.35), n.style.line)
    if (n.style.fill) return box(rgba(n.style.fill, 0.45), n.style.fill)
    const first = n.children?.find((c) => c.kind === 'item')
    if (first?.style.glyph) return pinImg(pinSpecOf(first.style), 18)
    if (first?.style.fill) return box(rgba(first.style.fill, 0.45), first.style.fill)
    return first ? line(first.style.line, 3) : box(rgba(n.style.color, 0.4), n.style.color)
  }
  const info = (n) => <>{n.info} {n.source && ext(n.source[0], n.source[1])}</>
  // The panel's datasets as rows for the dialog's "Map panel" section: each row, then each item / legend class inside it
  const panelNodes = () => tree.roots.map((n) => ({
    node: n, siblings: tree.roots, label: <>{rowIcon(n)} {n.name}</>,
    children: n.children?.map((c) => ({ node: c, siblings: n.children, label: <>{c.kind === 'class' ? line(c.style.line, 3) : itemSwatch(c)} {c.name}</> })),
  }))
  const legendOf = (n) => {
    if (n.id === 'fish') return <LegendFlow>{n.children.map((c) => <LegendSwatchRow key={c.id} swatch={line(c.style.line, 3)}>{c.name}</LegendSwatchRow>)}</LegendFlow>
    if (n.id === 'geology') return <LegendFlow>{n.children.map((c) => <LegendSwatchRow key={c.id} swatch={line(c.style.line, 3)}>{c.name}</LegendSwatchRow>)}</LegendFlow>
    if (n.id === 'forage') return <LegendFlow>{n.children.map((c) => <LegendToggleRow key={c.id} on={isOn(c.leaf)} onToggle={() => toggle(c.leaf)} swatch={itemSwatch(c)}>{c.name}</LegendToggleRow>)}</LegendFlow>
    if (n.id === 'mods') {
      return <LegendTurndown storageKey="shoreline.mods.legend" label={`Structure types (${n.children.filter((c) => isOn(c.leaf)).length} of ${n.children.length})`} flush>
        {n.children.map((c) => <LegendToggleRow key={c.id} on={isOn(c.leaf)} onToggle={() => toggle(c.leaf)} swatch={itemSwatch(c)}>{c.name}</LegendToggleRow>)}
      </LegendTurndown>
    }
    return undefined
  }
  const STORAGE = { forage: 'shoreline.forage', mods: 'shoreline.mods' }
  const NEEDS_DATA = new Set(['kelp', 'eelgrass', 'fish', 'forage', 'geology', 'mods'])
  const loading = !data && !loadError

  return (
    <div className={q.container}>
      <div className={q.mapWrap} ref={containerRef} />
      {mapReady && film == null && !solo && intro?.film == null && <ZoomIndicator map={mapRef.current} />}{/* not over a film: its small map has no room for it */}
      {mapReady && <ShareControl capture={captureShareImage} className={q.shareCtl} />}
      {/* Record a clip of this view (components/clip). Friends' tool on every host, so every clip carries the Friends logo (Josh 2026-11-28). */}
      {mapReady && (
        <MapClip mapRef={mapRef} label="Shoreline Ecosystems" photos={photos} brand={FRIENDS_BRAND}
          sources={['Shoreline habitat and structures: Friends of the San Juans and partners', 'Property data: San Juan County']} />
      )}

      {/* Friends of the San Juans' tool on every host: their logo in the chip, "Powered by EarthAtlas" in the panel */}
      <SiteBrand styles={q} brand={FRIENDS_BRAND}>
        <span className={q.subBadge}>{staging ? 'Shoreline Ecosystems · Staging' : 'Shoreline Ecosystems'}</span>
      </SiteBrand>

      <MapSearch className={q.searchBox}>
        <GeoSearch
          placeholder="Search an address in San Juan County…"
          proximity={() => { const c = mapRef.current?.getCenter(); return c ? { lng: c.lng, lat: c.lat } : undefined }}
          onSelect={onSearch}
        />
      </MapSearch>

      <BasemapMenu basemaps={BASEMAPS} basemap={basemap} onBasemap={setBasemap} photos={photos} className={`${q.basemapMenu} ea-below-clip`} />
      <ImageryLine photos={photos} mapRef={mapRef} />
      {editOpen && (
        <Suspense fallback={null}>
          <EditDialog site={site} siteName="Salish Sea Explorer: Shoreline Ecosystems" sc={sc} ed={ed} tree={col.tree} glyphs={GLYPHS} kit={kit}
            panelNodes={panelNodes()} panelTree={tree} open={editOpen} searchPlaceholder="Search an address in San Juan County…"
            start={mapRef.current ? { center: mapRef.current.getCenter().toArray(), zoom: mapRef.current.getZoom() } : undefined}
            onClose={() => setEditOpen(null)} />
        </Suspense>
      )}
      <WelcomeBox defaultDismissed={!!initialCamera || !!initial.col.entry || (preview && initial.wv != null)} />
      {solo && (
        <Suspense fallback={null}>
          <div style={{ position: 'fixed', inset: 0, zIndex: 40, overflow: 'hidden', '--iw': '250px', '--ih': '0px' }}>
            <FilmDive site={solo.site} startAt={solo.at} rise={solo.rise} onClose={closeSolo} />
          </div>
        </Suspense>
      )}
      {wvScene != null && mapReady && (
        <Suspense fallback={null}>
          <WaterView mapRef={mapRef} styleLoads={styleLoads} data={data} start={ivStart.current.scene} target={ivStart.current.target} cardHtml={featureCardHtml} parcelColor={cfg.parcels} fishMode={fishMode} parcelReport={parcelReport} films={films} film={film} onFilm={setFilm} intro={intro} onScene={setWvScene} onClose={closeImmersive} />
        </Suspense>
      )}

      {/* The immersive view covers the page; the left panel is put away (not unmounted) while it is open */}
      <div style={{ display: wvScene != null ? 'none' : 'contents' }}>
      <MapSheet title="On the map" summary="San Juan County shorelines" className={`${p.panel} ${styles.panel}`} desktopCollapse="side">
        <div className={p.panelBody}>
          <div className={p.title}>On the map</div>
          <a className={styles.friends} href={FRIENDS_PAGE} target="_blank" rel="noopener noreferrer">Shoreline data from Friends of the San Juans</a>

          <EditMapBar sc={sc} ed={ed} onOpen={() => { popupRef.current?.remove(); setEditOpen({}) }} />

          <div className={p.section}>
            {mixPanelRows(tree.roots, col.tree.roots.filter((c) => !c.hidden)).map(({ id, node: n, collection }) => {
              if (collection) return <CollectionRow key={id} c={collection} off={colOff} look="list" storagePrefix="shoreline.col"
                onToggle={(cid) => setColOff((s) => { const x = new Set(s); x.has(cid) ? x.delete(cid) : x.add(cid); return x })} />
              const ids = leafIds(n).filter(Boolean)
              const group = ids.length > 1
              return (
                <DatasetRow key={n.id} look="list" storageKey={STORAGE[n.id] || `shoreline.${n.id}`} name={n.name} hue={n.style.color} icon={rowIcon(n)}
                  sub={gate(n.minZoom)} on={group ? groupOn(ids) : isOn(ids[0])} onToggle={() => (group ? toggleGroup(ids) : toggle(ids[0]))}
                  disabled={loading && NEEDS_DATA.has(n.id)}
                  controls={n.id === 'fish' && <label className={styles.select}>Color by
                    <select value={fishMode} onChange={(e) => setFishMode(e.target.value)}>
                      {FISH_COLOR_MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                    </select></label>}
                  legend={legendOf(n)} info={info(n)} />
              )
            })}
            {preview && <EcologySurveyRow on={ecoOn} onToggle={() => setEcoOn((v) => !v)} off={ecoOff} zoom={zoom} link={ext}
              onToggleType={(c) => setEcoOff((s) => { const x = new Set(s); x.has(c) ? x.delete(c) : x.add(c); return x })} />}
            {preview && iv.manifest && <DatasetRow look="list" storageKey="shoreline.immersive" name="Immersive Shoreline View" hue={IV_HUE} icon={IV_ICON}
              sub={zoom < 14 ? 'zoom in to pick a photo' : null} on={ivOn} onToggle={() => setIvOn((v) => !v)}
              legend={<LegendSwatchRow swatch={<span style={{ width: 10, height: 10, borderRadius: 5, background: '#fff', border: `2px solid ${IV_HUE}`, display: 'inline-block' }} />}>A 360° photo from the water. Click one to look around.</LegendSwatchRow>}
              info={<>360° photos taken along the shore{ivYears.length ? ` in ${ivYears.length > 2 ? `${ivYears[0]}–${ivYears[ivYears.length - 1]}` : ivYears.join(' and ')}` : ''}, with this map's shoreline data drawn into the picture. Click a point on the track to open the view there. Where a shore was photographed in more than one year, the view opens on the newest and offers the others. Photos: {ext(EV.page + EV.tour, EV.credit)}, from the public shoreline survey Washington State law requires ({ext(EV.law, 'Senate Bill 5104, 2023')}).</>} />}
            <SeafloorRow site="shoreline" seafloor={seafloor} />
            {loadError && <div className={p.error}>{loadError}</div>}
          </div>

          <SourcesFooter intro={SHORELINE_SOURCES_INTRO} sections={[...SHORELINE_SOURCES, ...(ecoOn ? [ECO_SOURCES_SECTION] : []), ...(seafloor.available ? [seafloorSourcesSection(seafloor.index)] : [])]} poweredBy
            reports={[{ href: '/shoreline/reports', label: 'Shoreline data by island' }]} />
        </div>
      </MapSheet>
      </div>
    </div>
  )
}
