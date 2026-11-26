/**
 * EarthAtlas Ship Traffic × Whales — /shiptraffic (rebuilt 2026-10-17, docs/WHALES_AND_SHIPTRAFFIC_PLAN.md).
 *
 * One left panel (the shared panel kit, src/components/panel/): the month picker on top drives everything,
 * then three datasets:
 *   - Ship traffic : /ships' track tiles — NOAA MarineCadastre (US-wide, months late) and Global Fishing Watch
 *                    hourly lines (everywhere else and every recent month, stopped 2026-10-30 when GFW paused), and our
 *                    aisstream recorder's Salish months (ais-v1, 2026-10-18 on, rebuilt daily). Yellow, by kind.
 *   - Whale reports: our whale database (/api/whales — Whale Alert/Orca Network, SalishSea.io, Orcasound,
 *                    HappyWhale, iNaturalist, OBIS), magenta dots; hydrophone detections as rings. Each popup
 *                    lists the ships that passed within 1 km (close passes, baked daily).
 *   - Overlap      : ships × whale reports per ~1 km cell over the picked months (scripts/shiptraffic/
 *                    overlap-bake.mjs), a red heatmap scaled to what's in view.
 * Everything a reader sees carries its own source inline; the "How this is sourced" rollup lists them all.
 */

import { mapboxToken } from '../lib/mapboxToken.js'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import mapboxgl from 'mapbox-gl'
import { keepPopupOnMap } from '../lib/popupFit.js'
import { ensureWebGLSupport } from '../utils/webglSupport'
import 'mapbox-gl/dist/mapbox-gl.css'
import GeoSearch from '../components/GeoSearch.jsx'
import { flyToSearchResult } from '../lib/eaGeoSearch.js'
import ZoomIndicator from '../components/ZoomIndicator.jsx'
import ShareControl from '../components/ShareControl.jsx'
import { scheduleViewCard, captureMapImage } from '../lib/shareCard.js'
import MapSheet from '../components/MapSheet.jsx'
import { DatasetRow, LegendSwatchRow, SourcesFooter, Loading, SITE_RUNS_NOTE } from '../components/panel/index.js'
import TrackMonths, { TRACK_KINDS, fmtMonth } from '../ships/TrackControls.jsx'
import shipsStyles from '../ships/ShipsApp.module.css'
import { BasemapMenu, ImageryLine, useMapPhotos, writePhoto } from '../components/basemap/index.js'
import trackSource from '../ships/trackSource.json'
import { AISSTREAM_URL, WSF_URL, LIVE_AIS_CREDIT_HTML, OPENWATERS_SOURCE_ENTRY } from '../ships/liveSources.js'
import { RecordedFeeds } from '../ships/RecordedAisCredit.jsx'
import WhaleTimeBar from '../whalewatch/WhaleTimeBar.jsx'
import { useRecentWhales, drawRecentWhales, RECENT_HOURS } from '../whalewatch/recentWhales.js'
import { useIsMobile } from '../hooks/useMediaQuery'
import WhaleReports from '../components/WhaleReports.jsx'
import { fetchWhales, whaleCredit, whaleName, whaleSourceLabel, whalePhoto, whaleLinkLabel, WHALE_SOURCES } from '../lib/whales.js'
import { locationRadiusM, whalesIn, groupSightings, nearPoints, APPROX_M } from '../../lib/whales/precision.js'
import { chainSightings } from '../../lib/whales/paths.js'
import { drawWhalePaths } from '../lib/whalePathsLayer.js'
import {
  OVERLAP_INDEX_URL, WATER_CELLS_URL, FIRST_MONTH, SHIP_COLOR, WHALE_COLOR, OVERLAP_COLOR, RISK_WHALES, RISK_SHIPS, KIND_LABELS,
  fmtDay, dateSpan, aggregateOverlap, riskShapesInView,
} from './shiptrafficData.js'
import styles from './ShipTrafficApp.module.css'
import SiteBrand from '../components/SiteBrand.jsx'

const MAPBOX_TOKEN = mapboxToken
const DEFAULT_VIEW = { center: [-123.45, 48.1], zoom: 7.7 }
const MONTH_CAP = 12 // each month is its own tile source (same cap as /ships)
const TILES_BASE = typeof window !== 'undefined' ? window.location.origin : ''
const DEV = import.meta.env.DEV ? '&dev=1' : ''

// /ships' track tiles (api/ship-tracks.js). b / stamp = the month's build, so a rebuilt month gets new tile URLs.
const usTileUrl = (ym, stamp) => `${TILES_BASE}/api/ship-tracks?r=us&t=${ym}&v=${trackSource.us.rules}${stamp ? `.${stamp}` : ''}${DEV}&z={z}&x={x}&y={y}`
const gfwTileUrl = (ym, built) => `${TILES_BASE}/api/ship-tracks?r=gfw&t=${ym}&v=${trackSource.gfw.rules}${built ? `&b=${encodeURIComponent(built)}` : ''}${DEV}&z={z}&x={x}&y={y}`
// The detailed Salish tracks (/ships' monthly NOAA bake, 2025-01 on): the US-wide tiles leave the Salish box out for
// those months, so without these the Salish Sea would be empty of NOAA tracks.
const salishTileUrl = (ym) => `${TILES_BASE}/api/ship-tracks?t=${ym}&v=${trackSource.version}${DEV}&z={z}&x={x}&y={y}`
// Our aisstream recorder (ais-v1, from 2026-10-18): the Salish box's tracks for months NOAA hasn't published, the same
// tiles /ships draws (api op=aisindex, r=aism). b = build time (new tile URLs after each daily rebuild).
const aisTileUrl = (ym, built) => `${TILES_BASE}/api/ship-tracks?r=aism&t=${ym}${built ? `&b=${encodeURIComponent(built)}` : ''}${DEV}&z={z}&x={x}&y={y}`
const usSrc = (ym) => `st-us-${ym}`
const gfwSrc = (ym) => `st-gfw-${ym}`
const salSrc = (ym) => `st-sal-${ym}`
const aisSrc = (ym) => `st-ais-${ym}`
// Past 48 hours (Josh 2026-11-17): the recorder's lines cut into clock hours (api/ship-tracks op=recent), one hour drawn at a time.
const RECENT_SRC = 'st-recent'
const RECENT_LAYER = 'st-recent-line'
const RECENT_REFRESH_MS = 5 * 60 * 1000
const RECENT_TICK_MS = 700      // playback: one step per tick
const RECENT_SPEEDS = [[1, '1 h'], [3, '3 h']]
const fmtClockDay = (iso) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Vancouver', timeZoneName: 'short' })
const shipLayers = (ym) => [`${usSrc(ym)}-line`, `${salSrc(ym)}-line`, `${aisSrc(ym)}-line`, `${gfwSrc(ym)}-obs`, `${gfwSrc(ym)}-est`]
const SHIP_WIDTH = ['interpolate', ['linear'], ['zoom'], 6, 0.35, 10, 0.8, 14, 1.5]
const NOAA_ATTR = 'Ship tracks: <a href="https://hub.marinecadastre.gov/pages/vesseltraffic" target="_blank" rel="noopener">MarineCadastre AIS</a> (NOAA / BOEM / USCG)'
const AIS_ATTR = `Salish Sea ship tracks after NOAA’s latest month: live AIS from ${LIVE_AIS_CREDIT_HTML} and <a href="${WSF_URL}" target="_blank" rel="noopener">Washington State Ferries</a>, recorded by EarthAtlas`
const GFW_ATTR = 'Ship tracks outside NOAA coverage: <a href="https://globalfishingwatch.org" target="_blank" rel="noopener">Powered by Global Fishing Watch</a>'

const WHALE_SRC = 'st-whales'
const WHALE_LAYER = 'st-whales-pts'
const WHALE_COUNT_LAYER = 'st-whales-count'
const OVERLAP_SRC = 'st-overlap'
const OVERLAP_LAYER = 'st-risk-fill'
const OVERLAP_EDGE_SRC = 'st-risk-edges'
const OVERLAP_EDGE_LAYER = 'st-risk-edge'
const EMPTY_FC = { type: 'FeatureCollection', features: [] }

const BASEMAPS = [
  { id: 'satellite', label: 'Satellite', style: 'mapbox://styles/mapbox/satellite-streets-v12' },
  { id: 'dark', label: 'Dark', style: 'mapbox://styles/mapbox/dark-v11' },
  { id: 'light', label: 'Light', style: 'mapbox://styles/mapbox/light-v11' },
  { id: 'streets', label: 'Streets', style: 'mapbox://styles/mapbox/streets-v12' },
]
const basemapStyleFor = (id) => (BASEMAPS.find((b) => b.id === id) || BASEMAPS[0]).style
const ALL_KINDS = TRACK_KINDS.map(([k]) => k)

const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

function sampleEvenly(arr, cap) {
  if (arr.length <= cap) return arr.slice()
  const out = []
  const step = (arr.length - 1) / (cap - 1)
  for (let i = 0; i < cap; i++) out.push(arr[Math.round(i * step)])
  return [...new Set(out)]
}

// ─── Shareable URL state (docs/MAP_TOOL_CONVENTIONS.md) ─────────────────────
function readUrlState() {
  if (typeof window === 'undefined') return {}
  const sp = new URLSearchParams(window.location.search)
  const num = (k) => { const v = sp.get(k); if (v == null || v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null }
  const [a, b] = (sp.get('tm') || '').split('_')
  const ok = (m) => /^\d{4}-\d{2}$/.test(m || '')
  return {
    recent: sp.get('tm') === '48h',
    at: num('at'),
    tm: ok(a) ? [a, ok(b) ? b : a].sort() : null,
    ly: sp.get('ly'),
    tk: sp.get('tk'),
    bm: sp.get('bm'),
    lat: num('lat'), lng: num('lng'), z: num('z'),
  }
}
function writeUrlQuery(qs) {
  if (typeof window === 'undefined') return
  const url = window.location.pathname + (qs ? '?' + qs : '') + window.location.hash
  if (url === window.location.pathname + window.location.search + window.location.hash) return
  window.history.replaceState(window.history.state, '', url)
}

const SOURCES = [
  {
    heading: 'Ship traffic',
    sources: [
      { name: 'MarineCadastre AIS vessel traffic', href: 'https://hub.marinecadastre.gov/pages/vesseltraffic', publisher: 'NOAA Office for Coastal Management, BOEM, U.S. Coast Guard', licence: 'Public domain',
        method: 'Ship tracks for US waters, published months after the fact; the same tracks /ships draws.' },
      { name: 'Global Fishing Watch AIS (hourly positions)', href: 'https://globalfishingwatch.org', publisher: 'Global Fishing Watch', licence: 'CC BY-NC 4.0', licenceHref: 'https://creativecommons.org/licenses/by-nc/4.0/',
        method: 'Hourly ship positions joined into tracks for Canadian waters and every month NOAA has not published yet, through October 30, 2026. Dashed = our estimated path along the water between two positions. Powered by Global Fishing Watch.' },
      { name: 'aisstream.io live AIS, recorded by EarthAtlas', href: AISSTREAM_URL, publisher: 'AIS Stream; recorded by EarthAtlas',
        method: 'Salish Sea tracks from October 18, 2026, for months NOAA has not published yet: EarthAtlas records the live feed (at most one position per ship per minute) and builds lines with the same rules as the NOAA tracks, updated daily. The same tracks /ships draws.' },
      OPENWATERS_SOURCE_ENTRY,
      { name: 'Washington State Ferries vessel positions', href: WSF_URL, publisher: 'Washington State Department of Transportation', licence: 'Public agency data',
        method: 'The ferries’ own position feed, recorded alongside the live AIS.' },
    ],
  },
  {
    heading: 'Whale reports',
    sources: Object.entries(WHALE_SOURCES).map(([id, w]) => ({
      name: w.label, href: w.url, publisher: w.publisher, licence: w.license || 'See each report',
      method: id === 'maplify' ? 'Whale Alert and its partner channels (Orca Network, Ocean Wise WhaleReport, NOAA right whale reports and others), via the Acartia data cooperative.'
        : id === 'orcasound' ? 'Hydrophone detections ("heard, not seen"), via SalishSea.io.'
        : id === 'obis' ? 'Human sightings from research surveys (no acoustic or tag records; OBIS copies of HappyWhale and iNaturalist left out).'
        : id === 'inaturalist' ? 'Observations their observers licensed for reuse; obscured locations stay obscured.'
        : 'Reports refreshed hourly into the EarthAtlas whale database; each report is shown once.',
    })),
  },
]
const NOTES = [
  { heading: 'Risk areas', body: `A ~1 km square is a risk area when, on average per month over the picked months, at least ${RISK_WHALES} whales were seen in it and at least ${RISK_SHIPS} ships of the picked kinds crossed it. Whales, not reports: several people reporting one group (same species, same day, within 2 km and 2 hours) count once, at the largest number anyone gave, in every square within 1 km of where it was reported; every whale HappyWhale identified counts; a report placed only roughly (rounded to 0.1°) counts across the whole ~10 km area it could be in, and very vague ones (over 10 km) are left out. Past these thresholds a ship is likely to meet whales; it is not a measured strike rate.` },
  { heading: 'Whale paths', body: 'Reports of the same animals are joined by a line in time order: same species, an exact time, each report a plausible swim from the one before (up to about 8 km an hour, at most 2 hours apart), and never two reports that name different animals (J27, T37A, BCY0324). Reports naming the same animals join across up to 4 hours. Click a line for every report on it and its source.' },
  { heading: 'Close passes', body: 'A ship counts as passing a whale report when it was within 1 km of the report within 3 hours of it (reports with only a date: the same day). Only where ships were actually reported counts: estimated paths never do, and where two reported positions are more than 2 km apart (Global Fishing Watch positions are hourly), only those positions count, not the line between them. Recomputed daily.' },
  { heading: 'Caveats', body: 'Whale reports follow where people look and listen. Ships without AIS, or with it switched off, are not here. NOAA covers US waters; Canadian waters come from Global Fishing Watch and are fuller in recent months.' },
  SITE_RUNS_NOTE,
]

export default function ShipTrafficApp() {
  const containerRef = useRef(null)
  const mapRef = useRef(null)
  const popupRef = useRef(null)
  const initial = useMemo(() => readUrlState(), [])
  const initialCamera = (Number.isFinite(initial.lat) && Number.isFinite(initial.lng) && Number.isFinite(initial.z))
    ? { lat: initial.lat, lng: initial.lng, zoom: initial.z } : null
  const [mapReady, setMapReady] = useState(false)
  const captureShareImage = () => (mapRef.current ? captureMapImage(mapRef.current) : Promise.resolve(null))

  // ─── Month lists (from /ships' Blob indexes) + the overlap index ────────────
  const [usIdx, setUsIdx] = useState(null)
  const [gfwIdx, setGfwIdx] = useState(null)
  const [aisIdx, setAisIdx] = useState(null) // month → { built, first, through }
  const [overlapIdx, setOverlapIdx] = useState(null)
  const [salishMonths, setSalishMonths] = useState(trackSource.months || [])
  useEffect(() => {
    fetch('/api/ship-tracks?op=salishindex').then((r) => (r.ok ? r.json() : null))
      .then((j) => { const ms = Object.keys(j?.months || {}).sort(); if (ms.length) setSalishMonths(ms) }).catch(() => {})
  }, [])
  useEffect(() => {
    fetch('/api/ship-tracks?op=aisindex').then((r) => (r.ok ? r.json() : null))
      .then((j) => setAisIdx(j?.months || {})).catch(() => setAisIdx({}))
  }, [])
  useEffect(() => {
    const get = (u) => fetch(u, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
    get(trackSource.us.index).then((j) => setUsIdx(j?.months || {}))
    get(trackSource.gfw.index).then((j) => setGfwIdx(j || { months: {} }))
    // Dev builds fall back to a local bake (scripts/shiptraffic/overlap-bake.mjs --out public/dev-data/shiptraffic/overlap-v1
    // --no-publish, then write its index.json) so the layer can be checked before production has baked anything.
    // ?ovl=local (dev only) forces the local bake, to check a changed overlap job before it publishes.
    const forceLocal = import.meta.env.DEV && new URLSearchParams(window.location.search).get('ovl') === 'local'
    ;(forceLocal ? Promise.resolve(null) : get(OVERLAP_INDEX_URL)).then((j) => (j || !import.meta.env.DEV ? j : get('/dev-data/shiptraffic/overlap-v1/index.json')))
      .then((j) => setOverlapIdx(j || { months: {} }))
  }, [])
  const months = useMemo(() => {
    if (!usIdx || !gfwIdx || !aisIdx) return []
    return [...new Set([...Object.keys(usIdx), ...Object.keys(gfwIdx.months || {}), ...Object.keys(aisIdx)])].filter((m) => m >= FIRST_MONTH).sort()
  }, [usIdx, gfwIdx, aisIdx])
  const gfwThrough = gfwIdx?.fetched_through || null

  // ─── Picks (URL state) ──────────────────────────────────────────────────
  const [sel, setSel] = useState(initial.tm) // [fromYm, toYm]; null = the latest month
  const [recent, setRecent] = useState(!!initial.recent) // past 48 hours instead of months
  const [hourT, setHourT] = useState(initial.recent && Number.isFinite(initial.at) ? Math.floor(initial.at / 3600) * 3600 : null) // hour shown (start, epoch s); null = newest
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)
  const isMobile = useIsMobile()
  const [visible, setVisible] = useState(() => {
    const ly = initial.ly
    return ly ? { ships: ly.includes('s'), whales: ly.includes('w'), overlap: ly.includes('o') } : { ships: true, whales: true, overlap: true }
  })
  const [kinds, setKinds] = useState(() => {
    const tk = (initial.tk || '').split(',').filter((k) => ALL_KINDS.includes(k))
    return tk.length ? tk : []
  }) // [] = every kind
  const [basemap, setBasemap] = useState(() => (BASEMAPS.some((b) => b.id === initial.bm) ? initial.bm : 'satellite'))
  const photos = useMapPhotos(mapRef, { mapReady, basemap })   // the photo picker shared by every site (components/basemap)
  const [mapView, setMapView] = useState(initialCamera || { lat: DEFAULT_VIEW.center[1], lng: DEFAULT_VIEW.center[0], zoom: DEFAULT_VIEW.zoom })

  const range = useMemo(() => {
    if (!months.length) return null
    const last = months.length - 1
    if (!sel) return [last, last]
    const a = months.indexOf(sel[0]), b = months.indexOf(sel[1])
    if (a < 0 || b < 0) return [last, last]
    return [a, Math.max(a, b)]
  }, [months, sel])
  const pickedMonths = useMemo(() => {
    if (!range) return []
    const span = months.slice(range[0], range[1] + 1)
    return span.length > MONTH_CAP ? span.slice(-MONTH_CAP) : span
  }, [months, range])
  const span = useMemo(() => (pickedMonths.length ? dateSpan(pickedMonths[0], pickedMonths[pickedMonths.length - 1]) : null), [pickedMonths])
  const kindsActive = kinds.length ? kinds : ALL_KINDS

  // ─── Map init ───────────────────────────────────────────────────────────
  const whalesRef = useRef([])
  const stackRef = useRef(new Map()) // dot key → indices into whalesRef of the reports it holds
  const groupsAtRef = useRef(new Map()) // dot key → the whale groups it holds (lib/whales/precision.js groupSightings)
  const overlapRef = useRef(null)
  if (import.meta.env.DEV && typeof window !== 'undefined') window.__st = { mapRef, whalesRef, overlapRef } // dev-only QA handle
  const recentRef = useRef(false)
  recentRef.current = recent
  const closeCacheRef = useRef(new Map()) // month → Promise<closepasses json|null>
  useEffect(() => {
    if (!MAPBOX_TOKEN || !containerRef.current || mapRef.current) return
    if (!ensureWebGLSupport(containerRef.current)) return
    mapboxgl.accessToken = MAPBOX_TOKEN
    const start = initialCamera
    const map = new mapboxgl.Map({
      container: containerRef.current,
      style: basemapStyleFor(basemap),
      center: start ? [start.lng, start.lat] : DEFAULT_VIEW.center,
      zoom: start ? start.zoom : DEFAULT_VIEW.zoom,
    })
    mapRef.current = map
    map.on('error', (e) => {
      const msg = e?.error?.message || ''
      if (e?.sourceId?.startsWith('st-') || /tile/i.test(msg)) return
      console.warn('[shiptraffic] map error', e?.error || e) // eslint-disable-line no-console
    })
    map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'top-right')
    map.on('moveend', () => {
      const c = map.getCenter()
      setMapView({ lat: c.lat, lng: c.lng, zoom: map.getZoom() })
    })
    map.on('style.load', () => {
      if (!map.getSource(OVERLAP_SRC)) {
        map.addSource(OVERLAP_SRC, { type: 'geojson', data: EMPTY_FC })
        // Risk areas at their true size: flat fill per ~1 km square, one crisp outline around each connected area.
        map.addLayer({ id: OVERLAP_LAYER, type: 'fill', source: OVERLAP_SRC, paint: { 'fill-color': '#dc2626', 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 8, 0.8, 12, 0.45], 'fill-antialias': false } })
        map.addSource(OVERLAP_EDGE_SRC, { type: 'geojson', data: EMPTY_FC })
        map.addLayer({ id: OVERLAP_EDGE_LAYER, type: 'line', source: OVERLAP_EDGE_SRC, layout: { 'line-cap': 'square' },
          paint: { 'line-color': OVERLAP_COLOR, 'line-width': ['interpolate', ['linear'], ['zoom'], 7, 0.8, 12, 1.6], 'line-opacity': 0.95 } })
      }
      if (!map.getSource(WHALE_SRC)) {
        map.addSource(WHALE_SRC, { type: 'geojson', data: EMPTY_FC })
        map.addLayer({ id: WHALE_LAYER, type: 'circle', source: WHALE_SRC, paint: {
          // Dot size = whales seen at this spot (w, grouped; √ so 100 whales isn't 100× a single one), labelled with the number.
          'circle-radius': ['interpolate', ['linear'], ['zoom'],
            7, ['+', 2.5, ['min', 7, ['*', 1.1, ['-', ['sqrt', ['get', 'w']], 1]]]],
            11, ['+', 5, ['min', 10, ['*', 1.6, ['-', ['sqrt', ['get', 'w']], 1]]]],
            16, ['+', 11, ['min', 14, ['*', 2.2, ['-', ['sqrt', ['get', 'w']], 1]]]]],
          // Seen = filled dot; heard on a hydrophone = ring.
          'circle-color': ['case', ['==', ['get', 'kind'], 'acoustic'], 'rgba(0,0,0,0)', WHALE_COLOR],
          'circle-opacity': ['interpolate', ['linear'], ['zoom'], 7, 0.75, 12, 0.9],
          // A zoom curve must be the OUTERMOST expression (Mapbox drops the whole layer otherwise), so the case sits in its stops.
          'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 9, ['case', ['==', ['get', 'kind'], 'acoustic'], 2, 0.4], 13, ['case', ['==', ['get', 'kind'], 'acoustic'], 2, 1]],
          'circle-stroke-color': ['case', ['==', ['get', 'kind'], 'acoustic'], WHALE_COLOR, 'rgba(255,255,255,0.55)'],
        } })
        map.addLayer({ id: WHALE_COUNT_LAYER, type: 'symbol', source: WHALE_SRC, filter: ['>', ['get', 'w'], 1], minzoom: 8,
          layout: { 'text-field': ['to-string', ['get', 'w']], 'text-size': 10, 'text-font': ['DIN Pro Bold', 'Arial Unicode MS Bold'], 'text-allow-overlap': true },
          paint: { 'text-color': '#ffffff', 'text-halo-color': 'rgba(80,7,36,0.8)', 'text-halo-width': 1 } })
      }
      setMapReady(true)
    })
    return () => { popupRef.current?.remove(); map.remove(); mapRef.current = null; setMapReady(false) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ─── Ship tracks: one source per picked month (NOAA and/or GFW), sampled to the cap ─────
  const addedRef = useRef(new Set())
  const shipMonths = useMemo(() => sampleEvenly(pickedMonths, MONTH_CAP), [pickedMonths])
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady || !usIdx || !gfwIdx || !aisIdx || !map.style?._loaded) return
    const opacity = Math.max(0.08, 0.7 / Math.sqrt(Math.max(1, shipMonths.length))) // the /ships + old /shiptraffic rule
    const kindFilter = kinds.length ? ['in', ['get', 'kind'], ['literal', kinds]] : null
    for (const ym of [...addedRef.current]) {
      if (shipMonths.includes(ym) && (map.getSource(usSrc(ym)) || map.getSource(gfwSrc(ym)) || map.getSource(salSrc(ym)) || map.getSource(aisSrc(ym)))) continue
      for (const l of shipLayers(ym)) if (map.getLayer(l)) map.removeLayer(l)
      for (const s of [usSrc(ym), gfwSrc(ym), salSrc(ym), aisSrc(ym)]) if (map.getSource(s)) map.removeSource(s)
      addedRef.current.delete(ym)
    }
    const below = map.getLayer(OVERLAP_LAYER) ? OVERLAP_LAYER : undefined
    for (const ym of shipMonths) {
      const us = usIdx[ym]
      const gfw = gfwIdx.months?.[ym]
      if (us && !map.getSource(usSrc(ym))) {
        const stamp = us.classes?.rules ? us.classes.rules.replace(/^.*-(cls\d+)$/, '$1') : null
        map.addSource(usSrc(ym), { type: 'vector', tiles: [usTileUrl(ym, stamp)], minzoom: trackSource.us.minzoom, maxzoom: trackSource.us.maxzoom, attribution: NOAA_ATTR })
        map.addLayer({ id: `${usSrc(ym)}-line`, type: 'line', source: usSrc(ym), 'source-layer': trackSource.us.sourceLayer,
          layout: { 'line-join': 'round' }, paint: { 'line-color': SHIP_COLOR, 'line-width': SHIP_WIDTH, 'line-blur': 0.6, 'line-opacity': opacity } }, below)
        addedRef.current.add(ym)
      }
      if (salishMonths.includes(ym) && !map.getSource(salSrc(ym))) {
        map.addSource(salSrc(ym), { type: 'vector', tiles: [salishTileUrl(ym)], minzoom: 5, maxzoom: 10, bounds: trackSource.bbox, attribution: NOAA_ATTR })
        map.addLayer({ id: `${salSrc(ym)}-line`, type: 'line', source: salSrc(ym), 'source-layer': trackSource.sourceLayer,
          layout: { 'line-join': 'round' }, paint: { 'line-color': SHIP_COLOR, 'line-width': SHIP_WIDTH, 'line-blur': 0.6, 'line-opacity': opacity } }, below)
        addedRef.current.add(ym)
      }
      // Recorder months NOAA hasn't published (as on /ships): same zoom range and box as the NOAA Salish tracks.
      const ais = aisIdx[ym]
      if (ais && !salishMonths.includes(ym) && !map.getSource(aisSrc(ym))) {
        map.addSource(aisSrc(ym), { type: 'vector', tiles: [aisTileUrl(ym, ais.built)], minzoom: 5, maxzoom: 10, bounds: trackSource.bbox, attribution: AIS_ATTR })
        map.addLayer({ id: `${aisSrc(ym)}-line`, type: 'line', source: aisSrc(ym), 'source-layer': trackSource.sourceLayer,
          layout: { 'line-join': 'round' }, paint: { 'line-color': SHIP_COLOR, 'line-width': SHIP_WIDTH, 'line-blur': 0.6, 'line-opacity': opacity } }, below)
        addedRef.current.add(ym)
      }
      if (gfw && !map.getSource(gfwSrc(ym))) {
        map.addSource(gfwSrc(ym), { type: 'vector', tiles: [gfwTileUrl(ym, gfw.built)], minzoom: trackSource.gfw.minzoom, maxzoom: trackSource.gfw.maxzoom, attribution: GFW_ATTR })
        map.addLayer({ id: `${gfwSrc(ym)}-obs`, type: 'line', source: gfwSrc(ym), 'source-layer': trackSource.gfw.sourceLayer,
          layout: { 'line-join': 'round' }, paint: { 'line-color': SHIP_COLOR, 'line-width': SHIP_WIDTH, 'line-blur': 0.6, 'line-opacity': opacity } }, below)
        map.addLayer({ id: `${gfwSrc(ym)}-est`, type: 'line', source: gfwSrc(ym), 'source-layer': trackSource.gfw.sourceLayer,
          paint: { 'line-color': SHIP_COLOR, 'line-width': SHIP_WIDTH, 'line-opacity': opacity * 0.65, 'line-dasharray': [2, 2] } }, below)
        addedRef.current.add(ym)
      }
      const vis = visible.ships && !recent ? 'visible' : 'none'
      for (const l of [`${usSrc(ym)}-line`, `${salSrc(ym)}-line`, `${aisSrc(ym)}-line`]) {
        if (!map.getLayer(l)) continue
        map.setFilter(l, kindFilter)
        map.setLayoutProperty(l, 'visibility', vis)
        map.setPaintProperty(l, 'line-opacity', opacity)
      }
      for (const [l, est] of [[`${gfwSrc(ym)}-obs`, false], [`${gfwSrc(ym)}-est`, true]]) {
        if (!map.getLayer(l)) continue
        map.setFilter(l, ['all', est ? ['==', ['get', 'est'], 1] : ['!=', ['get', 'est'], 1], kindFilter || true])
        map.setLayoutProperty(l, 'visibility', vis)
        map.setPaintProperty(l, 'line-opacity', est ? opacity * 0.65 : opacity)
      }
    }
  }, [mapReady, usIdx, gfwIdx, aisIdx, salishMonths, shipMonths, kinds, visible.ships, recent])

  // ─── Past 48 hours: ship lines hour by hour + whale reports before the hour shown ─────
  const [recentFc, setRecentFc] = useState(null) // { start, end, through, features } (h = hour start, epoch s)
  const [recentErr, setRecentErr] = useState(null)
  useEffect(() => {
    if (!recent) return undefined
    let stop = false
    const load = () => fetch(`/api/ship-tracks?op=recent${DEV}`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((j) => { if (!stop) { setRecentFc(j); setRecentErr(null) } })
      .catch(() => { if (!stop) setRecentErr('Ship tracks for the past 48 hours could not be loaded.') })
    load()
    const id = setInterval(load, RECENT_REFRESH_MS)
    return () => { stop = true; clearInterval(id) }
  }, [recent])
  const recentEnd = recentFc?.end ?? null
  const shownHour = hourT == null ? recentEnd : hourT
  useEffect(() => {
    if (!playing || recentEnd == null) return undefined
    const id = setInterval(() => setHourT((cur) => {
      const n = (cur ?? recentEnd) + speed * 3600
      if (n >= recentEnd) { setPlaying(false); return null }
      return n
    }), RECENT_TICK_MS)
    return () => clearInterval(id)
  }, [playing, speed, recentEnd])
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady || !map.style?._loaded) return
    if (!map.getSource(RECENT_SRC)) {
      if (!recent) return
      map.addSource(RECENT_SRC, { type: 'geojson', data: EMPTY_FC, attribution: AIS_ATTR })
      map.addLayer({ id: RECENT_LAYER, type: 'line', source: RECENT_SRC, layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': SHIP_COLOR, 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.8, 10, 1.6, 14, 2.6], 'line-blur': 0.4, 'line-opacity': 0.9 } },
      map.getLayer(OVERLAP_LAYER) ? OVERLAP_LAYER : undefined)
      // Mouseover: which ship, which hour, and the source (every layer gets mouseover info).
      const tip = new mapboxgl.Popup({ closeButton: false, closeOnClick: false, offset: 10, maxWidth: '260px' })
      map.on('mousemove', RECENT_LAYER, (e) => {
        const f = e.features?.[0]
        if (!f) return
        map.getCanvas().style.cursor = 'pointer'
        const { kind, mmsi, h } = f.properties
        const hour = (s) => new Date(s * 1000).toLocaleTimeString('en-US', { hour: 'numeric', timeZone: 'America/Vancouver' })
        const day = new Date(h * 1000).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'America/Vancouver' })
        tip.setLngLat(e.lngLat).setHTML(`<div class="${styles.popup}"><div class="${styles.popupSpecies}">${escapeHtml(KIND_LABELS[kind] || 'Ship')} · MMSI ${escapeHtml(mmsi)}</div>`
          + `<div class="${styles.popupMuted}">${escapeHtml(day)}, ${escapeHtml(hour(h))} – ${escapeHtml(hour(h + 3600))} (Pacific)</div>`
          + `<div class="${styles.popupSrc}">Live AIS recorded by EarthAtlas from ${LIVE_AIS_CREDIT_HTML}</div></div>`).addTo(map)
      })
      map.on('mouseleave', RECENT_LAYER, () => { map.getCanvas().style.cursor = ''; tip.remove() })
    }
    if (map.__stRecentData !== recentFc) { map.getSource(RECENT_SRC).setData(recentFc ? { type: 'FeatureCollection', features: recentFc.features } : EMPTY_FC); map.__stRecentData = recentFc }
    const kindFilter = kinds.length ? ['in', ['get', 'kind'], ['literal', kinds]] : true
    map.setFilter(RECENT_LAYER, ['all', ['==', ['get', 'h'], shownHour ?? -1], kindFilter])
    map.setLayoutProperty(RECENT_LAYER, 'visibility', recent && visible.ships ? 'visible' : 'none')
  }, [mapReady, recent, recentFc, shownHour, kinds, visible.ships])
  const recentWhales = useRecentWhales(recent && visible.whales, hourT == null ? null : hourT + 3600)
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady || !map.style?._loaded) return
    if (!recent && !map.getSource('ww-whales')) return
    drawRecentWhales(map, recentWhales.groups, !(recent && visible.whales), '', recentWhales.paths, recentWhales.endMs ?? Date.now(), hourT == null)
  }, [mapReady, recent, recentWhales, visible.whales, hourT])

  // ─── Whale reports (our database) for the view + picked dates ──────────────
  const [whales, setWhales] = useState(null) // { sightings, sources, updated, truncated } for the current view
  const [whalesErr, setWhalesErr] = useState(null)
  const viewBoundsRef = useRef(null)
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady || !span || !visible.whales || recent) return
    const b = map.getBounds()
    const bounds = { minLat: Math.max(-90, b.getSouth()), maxLat: Math.min(90, b.getNorth()), minLng: Math.max(-180, b.getWest()), maxLng: Math.min(180, b.getEast()) }
    viewBoundsRef.current = bounds
    const ctl = new AbortController()
    setWhalesErr(null)
    fetchWhales({ bounds, from: span.from, to: span.to, limit: 2000, signal: ctl.signal })
      .then((j) => setWhales(j))
      .catch((e) => { if (e.name !== 'AbortError') setWhalesErr('Whale reports could not be loaded.') })
    return () => ctl.abort()
  }, [mapReady, span, visible.whales, recent, mapView.lat, mapView.lng, mapView.zoom])

  const whalesInView = useMemo(() => {
    const b = mapRef.current?.getBounds()
    if (!whales?.sightings || !b) return []
    return whales.sightings.filter((w) => w.lat >= b.getSouth() && w.lat <= b.getNorth() && w.lng >= b.getWest() && w.lng <= b.getEast())
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [whales, mapView])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady) return
    const list = whales?.sightings || []
    whalesRef.current = list
    // One dot per GROUP of animals, the same rule as the overlap score (lib/whales/precision.js): reports of the same
    // species, same day, within 2 km and 2 h are one group (one pod watched from four spots on Lime Kiln is one dot of
    // 27, not four), drawn at its most recent report. Groups that land on exactly the same spot (a shore viewpoint
    // across days, a HappyWhale uploader's rounded position) share one dot. Dot size + number = whales seen.
    const indexOf = new Map(list.map((w, i) => [w, i]))
    const time = (w) => String(w.observed_at || w.observed_date)
    const stacks = new Map() // "lat,lng" → { idx: [report indices], groups: [{ whales, species, members }] }
    for (const g of groupSightings(list)) {
      // Drawn where the animals were: the latest report that gave the group's number. Not simply the latest report —
      // shore stations (e.g. SMRU Consulting at Lime Kiln lighthouse) log every 20 min at the station's own position
      // with no count, which put a pod of 27 on land.
      const counted = g.members.filter((m) => whalesIn(m) === g.whales)
      const pool = counted.length ? counted : g.members
      const lead = pool.reduce((a, b) => (time(b) > time(a) ? b : a), pool[0])
      const k = `${lead.lat.toFixed(5)},${lead.lng.toFixed(5)}`
      if (!stacks.has(k)) stacks.set(k, { idx: [], groups: [], at: lead })
      const st = stacks.get(k)
      st.groups.push(g)
      for (const m of g.members) st.idx.push(indexOf.get(m))
    }
    stackRef.current = new Map([...stacks.entries()].map(([k, st]) => [k, st.idx]))
    groupsAtRef.current = new Map([...stacks.entries()].map(([k, st]) => [k, st.groups]))
    map.getSource(WHALE_SRC)?.setData({
      type: 'FeatureCollection',
      features: [...stacks.entries()].map(([k, st]) => ({ type: 'Feature',
        properties: { k, i: st.idx[0], n: st.idx.length, w: st.groups.reduce((a, g) => a + g.whales, 0),
          kind: st.idx.every((i) => list[i].kind === 'acoustic') ? 'acoustic' : 'sighting' },
        geometry: { type: 'Point', coordinates: [st.at.lng, st.at.lat] } })),
    })
    const monthWhales = visible.whales && !recent
    for (const l of [WHALE_LAYER, WHALE_COUNT_LAYER]) if (map.getLayer(l)) map.setLayoutProperty(l, 'visibility', monthWhales ? 'visible' : 'none')
    // Reports of the same animals joined in time order (lib/whales/paths.js, Josh 2026-10-26), under the dots: the dots
    // stay the place to click for a group; a click on a line lists the path's reports.
    drawWhalePaths(map, monthWhales ? chainSightings(list) : [], { prefix: 'st', color: WHALE_COLOR, points: false, labelMinZoom: 11, beforeId: WHALE_LAYER })
  }, [whales, visible.whales, recent, mapReady])

  // ─── Overlap: the picked months' baked grids ───────────────────────────────
  const gridCacheRef = useRef(new Map())
  const [grids, setGrids] = useState(null)
  useEffect(() => {
    if (!overlapIdx || !pickedMonths.length) return
    let dead = false
    const entries = pickedMonths.map((m) => [m, overlapIdx.months?.[m]]).filter(([, e]) => e?.grid)
    Promise.all(entries.map(([m, e]) => {
      const key = `${m}|${e.built}`
      if (!gridCacheRef.current.has(key)) {
        gridCacheRef.current.set(key, fetch(`${e.grid}?b=${encodeURIComponent(e.built)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null))
      }
      return gridCacheRef.current.get(key)
    })).then((gs) => { if (!dead) setGrids(gs.filter(Boolean)) })
    return () => { dead = true }
  }, [overlapIdx, pickedMonths])
  const overlap = useMemo(() => (grids ? aggregateOverlap(grids, kindsActive) : null), [grids, kindsActive])
  // Water part of each shoreline square (static, scripts/shiptraffic/water-cells.py), so risk areas never cover land.
  const [waterCells, setWaterCells] = useState(null)
  useEffect(() => {
    if (!visible.overlap || waterCells) return
    // Dev reads the local copy (public/dev-data, gitignored) first; it's static, so no ?ovl=local needed.
    const urls = import.meta.env.DEV ? ['/dev-data/shiptraffic/overlap-v1/water-cells.json', WATER_CELLS_URL] : [WATER_CELLS_URL]
    ;(async () => {
      for (const u of urls) {
        const d = await fetch(u).then((r) => (r.ok && /json/.test(r.headers.get('content-type') || '') ? r.json() : null)).catch(() => null)
        if (d?.part) { setWaterCells(d); return }
      }
    })()
  }, [visible.overlap, waterCells])
  const overlapMonths = grids?.length || 0
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady) return
    overlapRef.current = overlap
    const b = map.getBounds()
    const shapes = overlap ? riskShapesInView(overlap.cells, overlap.cell, { w: b.getWest(), s: b.getSouth(), e: b.getEast(), n: b.getNorth() }, waterCells) : null
    map.getSource(OVERLAP_SRC)?.setData(shapes ? shapes.fill : EMPTY_FC)
    map.getSource(OVERLAP_EDGE_SRC)?.setData(shapes ? shapes.edges : EMPTY_FC)
    for (const id of [OVERLAP_LAYER, OVERLAP_EDGE_LAYER]) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', visible.overlap && !recent ? 'visible' : 'none')
  }, [overlap, visible.overlap, recent, mapReady, mapView, waterCells])

  // ─── Clicks: a whale report (with its close passes), else an overlap square ─
  const closePassesFor = useCallback((w) => {
    const ym = String(w.observed_date || '').slice(0, 7)
    const e = overlapIdx?.months?.[ym]
    if (!e?.closepasses) return Promise.resolve(null)
    const key = `${ym}|${e.built}`
    if (!closeCacheRef.current.has(key)) {
      closeCacheRef.current.set(key, fetch(`${e.closepasses}?b=${encodeURIComponent(e.built)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null))
    }
    return closeCacheRef.current.get(key).then((j) => (j ? { rule: j.rule, ships: j.whales?.[w.id] || [] } : null))
  }, [overlapIdx])

  const showWhalePopup = useCallback((w, lngLat) => {
    const map = mapRef.current
    if (!map) return
    popupRef.current?.remove()
    const popup = new mapboxgl.Popup({ offset: 8, maxWidth: '300px' }).setLngLat(lngLat || [w.lng, w.lat]).setHTML(whalePopupHTML(w, undefined)).addTo(map)
    popupRef.current = keepPopupOnMap(popup)
    closePassesFor(w).then((cp) => { if (popupRef.current === popup) popup.setHTML(whalePopupHTML(w, cp)) })
  }, [closePassesFor])

  // Several reports at one spot: a list (newest first); clicking one opens its own card.
  const showStackPopup = useCallback((groups, lngLat) => {
    const map = mapRef.current
    if (!map) return
    popupRef.current?.remove()
    const t = (w) => String(w.observed_at || w.observed_date)
    const ordered = [...groups].sort((a, b) => t(b.members[b.members.length - 1]).localeCompare(t(a.members[a.members.length - 1])))
    const sorted = ordered.flatMap((g) => [...g.members].sort((a, b) => t(b).localeCompare(t(a))))
    const popup = new mapboxgl.Popup({ offset: 8, maxWidth: '310px' }).setLngLat(lngLat).setHTML(stackPopupHTML(ordered, sorted)).addTo(map)
    popupRef.current = keepPopupOnMap(popup)
    popup.getElement()?.addEventListener('click', (ev) => {
      const row = ev.target.closest('[data-stack-i]')
      if (row) showWhalePopup(sorted[Number(row.dataset.stackI)], lngLat)
    })
  }, [showWhalePopup])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady) return
    const onClick = (e) => {
      const hit = map.getLayer(WHALE_LAYER) ? map.queryRenderedFeatures(e.point, { layers: [WHALE_LAYER] })[0] : null
      if (hit) {
        const idx = stackRef.current.get(hit.properties.k) || [hit.properties.i]
        if (idx.length === 1) { const w = whalesRef.current[idx[0]]; if (w) showWhalePopup(w, e.lngLat); return }
        showStackPopup(groupsAtRef.current.get(hit.properties.k) || [], e.lngLat)
        return
      }
      const ov = overlapRef.current
      if (!ov || !visible.overlap || recentRef.current) return
      const { lngStep, latStep } = ov.cell || {}
      const c = ov.cells.find((x) => Math.abs(e.lngLat.lng - x.lng) <= lngStep / 2 && Math.abs(e.lngLat.lat - x.lat) <= latStep / 2)
      if (!c) return
      popupRef.current?.remove()
      popupRef.current = keepPopupOnMap(new mapboxgl.Popup({ offset: 8, maxWidth: '300px' }).setLngLat(e.lngLat).setHTML(cellPopupHTML(c, pickedMonths, groupsCovering(grids || [], c))).addTo(map))
    }
    const onMove = (e) => {
      const over = map.getLayer(WHALE_LAYER) && map.queryRenderedFeatures(e.point, { layers: [WHALE_LAYER] }).length
      map.getCanvas().style.cursor = over ? 'pointer' : ''
    }
    map.on('click', onClick)
    map.on('mousemove', onMove)
    return () => { map.off('click', onClick); map.off('mousemove', onMove) }
  }, [mapReady, showWhalePopup, showStackPopup, visible.overlap, pickedMonths, grids])

  // ─── URL + share card ────────────────────────────────────────────────────
  useEffect(() => {
    if (!months.length) return
    const sp = new URLSearchParams()
    if (recent) { sp.set('tm', '48h'); if (hourT != null) sp.set('at', String(hourT)) }
    else if (sel) sp.set('tm', sel[0] === sel[1] ? sel[0] : `${sel[0]}_${sel[1]}`)
    const ly = [visible.ships && 's', visible.whales && 'w', visible.overlap && 'o'].filter(Boolean).join('')
    if (ly !== 'swo') sp.set('ly', ly || '-')
    if (kinds.length) sp.set('tk', kinds.join(','))
    if (basemap !== 'satellite') sp.set('bm', basemap)
    writePhoto(sp, photos.photo)
    sp.set('lat', mapView.lat.toFixed(3)); sp.set('lng', mapView.lng.toFixed(3)); sp.set('z', mapView.zoom.toFixed(1))
    if (import.meta.env.DEV && new URLSearchParams(window.location.search).get('ovl') === 'local') sp.set('ovl', 'local') // keep the dev flag
    writeUrlQuery(sp.toString())
    if (mapReady) scheduleViewCard(captureShareImage)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [months.length, sel, recent, hourT, visible, kinds, basemap, photos.photo, mapView, mapReady])

  // ─── Basemap ─────────────────────────────────────────────────────────────
  const appliedBasemapRef = useRef(basemap)
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady || appliedBasemapRef.current === basemap) return
    appliedBasemapRef.current = basemap
    setMapReady(false)
    addedRef.current.clear()
    map.setStyle(basemapStyleFor(basemap))
  }, [basemap, mapReady])
  useEffect(() => {
    const prev = document.title
    document.title = 'Ship Traffic & Whales — Salish Sea · EarthAtlas'
    return () => { document.title = prev }
  }, [])

  if (!MAPBOX_TOKEN) {
    return <div className={styles.container}><div className={styles.tokenError}><strong>Mapbox token missing.</strong> Set <code>VITE_MAPBOX_TOKEN</code> to load the map.</div></div>
  }

  const latestYm = months[months.length - 1]
  const pickedLast = pickedMonths[pickedMonths.length - 1]
  // The latest month's newest ship day, from whichever source reaches furthest (GFW stopped 2026-10-30; the recorder runs daily).
  const shipsThrough = pickedLast && pickedLast === latestYm
    ? [gfwIdx?.months?.[pickedLast] ? gfwThrough : null, aisIdx?.[pickedLast]?.through || null].filter(Boolean).sort().pop() || null : null
  const whaleUpdated = whales?.updated ? Object.values(whales.updated).filter(Boolean).sort().pop() : null
  const minsAgo = whaleUpdated ? Math.max(0, Math.round((Date.now() - Date.parse(whaleUpdated)) / 60000)) : null
  const kindChip = (k, label) => (
    <button key={k} type="button" className={kinds.includes(k) ? shipsStyles.chipTrack : shipsStyles.chip}
      onClick={() => setKinds((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]))}>{label}</button>
  )
  const reportSources = [...new Set(whalesInView.map((w) => whaleSourceLabel(w)))]

  return (
    <div className={styles.container}>
      <div className={styles.mapWrap} ref={containerRef} />
      {mapReady && <ZoomIndicator map={mapRef.current} />}
      {mapReady && <ShareControl capture={captureShareImage} className={styles.shareCtl} />}

      <SiteBrand styles={styles}>
        <span className={styles.subBadge}>Ship Traffic × Whales</span>
      </SiteBrand>

      <div className={styles.searchBox}>
        <GeoSearch
          placeholder="Search a place…"
          proximity={() => { const m = mapRef.current; if (!m) return undefined; try { const c = m.getCenter(); return { lng: c.lng, lat: c.lat } } catch { return undefined } }}
          onSelect={(r) => flyToSearchResult(mapRef.current, r)}
        />
      </div>

      <BasemapMenu basemaps={BASEMAPS} basemap={basemap} onBasemap={setBasemap} photos={photos} className={styles.basemapMenu} />
      <ImageryLine photos={photos} mapRef={mapRef} />

      {recent && recentFc?.start != null && (
        <WhaleTimeBar start={recentFc.start} end={recentFc.end} t={hourT} playing={playing} onPlaying={setPlaying} speed={speed} onSpeed={setSpeed}
          onT={(v) => { if (v == null) return setHourT(null); const h = Math.floor(v / 3600) * 3600; setHourT(h >= recentFc.end ? null : Math.max(recentFc.start, h)) }}
          shifted={!isMobile} speeds={RECENT_SPEEDS} playFrom={47}
          liveText={`Newest hour · ships through ${fmtClockDay(recentFc.through)}`} startTitle="Back to the start (48 hours ago)" liveTitle="The newest hour on record" />
      )}
      <MapSheet title="Ship traffic × whales" className={styles.panel}>
        <div className={styles.panelHead}><span className={styles.panelTitle}>Ship traffic × whales</span></div>
        <div className={styles.panelBody}>
          {!range ? <Loading>Loading months…</Loading> : (
            <>
              <div className={shipsStyles.panelWhen}>
                <TrackMonths months={months} range={range} styles={shipsStyles} cap={MONTH_CAP}
                  inactive={recent} label={recent ? 'Past 48 hours, hour by hour' : null}
                  lead={<button type="button" className={recent ? shipsStyles.chipTrack : shipsStyles.chip}
                    onClick={() => { setRecent(true); setHourT(null); setPlaying(false) }} title="Ship tracks and whale reports hour by hour, the last 48 hours">Past 48 h</button>}
                  onRange={([a, b]) => { setRecent(false); setPlaying(false); const s = [months[a], months[b]]; setSel(a === months.length - 1 && b === a ? null : s) }} />
                <div className={styles.freshness}>
                  {recent ? (recentFc?.through ? `Ships through ${fmtClockDay(recentFc.through)}` : 'Loading the past 48 hours…') : shipsThrough ? `Ships through ${fmtDay(shipsThrough)}` : `Ships: ${fmtMonth(pickedMonths[0])}${pickedMonths.length > 1 ? ` – ${fmtMonth(pickedLast)}` : ''}`}
                  {minsAgo != null && ` · whale reports updated ${minsAgo < 90 ? `${minsAgo} min` : `${Math.round(minsAgo / 60)} h`} ago`}
                </div>
              </div>

              <DatasetRow storageKey="shiptraffic.ships" name="Ship traffic" sub={kinds.length ? kinds.map((k) => KIND_LABELS[k]).join(', ') : 'every kind'}
                status={recent && recentErr ? <div className={styles.statusError}>{recentErr}</div> : null}
                hue={SHIP_COLOR} icon={<ShipIcon />} on={visible.ships} onToggle={() => setVisible((v) => ({ ...v, ships: !v.ships }))}
                controls={<div>
                  <div className={shipsStyles.fieldLabel}>Kind of ship</div>
                  <div className={shipsStyles.chipRow}>
                    <button type="button" className={!kinds.length ? shipsStyles.chipTrack : shipsStyles.chip} onClick={() => setKinds([])}>Every kind</button>
                    {TRACK_KINDS.map(([k, label]) => kindChip(k, label))}
                  </div>
                </div>}
                legend={<LegendSwatchRow swatch={<span style={{ display: 'inline-block', width: 18, height: 2, background: SHIP_COLOR }} />}>{recent ? 'Where each ship went in the hour shown (live AIS recorded by EarthAtlas). Hover a line for the ship.' : 'Brighter = busier; dashed = estimated path'}</LegendSwatchRow>}
                info={<>Ship tracks from AIS: <a className={shipsStyles.sourceLink} href="https://hub.marinecadastre.gov/pages/vesseltraffic" target="_blank" rel="noopener noreferrer">NOAA MarineCadastre</a> for US waters (public domain, months late), <a className={shipsStyles.sourceLink} href="https://globalfishingwatch.org" target="_blank" rel="noopener noreferrer">Powered by Global Fishing Watch</a> hourly positions elsewhere and for recent months (CC BY-NC 4.0, through October 30, 2026), and since October 18, 2026 EarthAtlas’s own recording of live AIS around the Salish Sea from <RecordedFeeds className={shipsStyles.sourceLink} /> and <a className={shipsStyles.sourceLink} href={WSF_URL} target="_blank" rel="noopener noreferrer">Washington State Ferries</a>, rebuilt daily. The same tracks as <a className={shipsStyles.sourceLink} href="/ships">/ships</a>.</>}
              />

              <DatasetRow storageKey="shiptraffic.whales" name="Whale reports" sub={recent ? (recentWhales.endMs != null ? `${recentWhales.groups.length + recentWhales.paths.length} in the ${RECENT_HOURS} h to the hour shown` : 'loading…') : whales ? `${whalesInView.length.toLocaleString()} in view` : 'loading…'}
                hue={WHALE_COLOR} icon={<WhaleIcon />} on={visible.whales} onToggle={() => setVisible((v) => ({ ...v, whales: !v.whales }))}
                status={recent ? null : whalesErr ? <div className={styles.statusError}>{whalesErr}</div> : (!whales ? <Loading>Loading whale reports…</Loading> : whales.truncated ? <div className={styles.statusNote}>Showing the newest 2,000 — zoom in or pick fewer months for all.</div> : null)}
                controls={recent ? null : whalesInView.length ? <WhaleReports reports={whalesInView} tone="dark" bare onSelect={(w) => { mapRef.current?.easeTo({ center: [w.lng, w.lat], zoom: Math.max(mapRef.current.getZoom(), 11) }); showWhalePopup(w) }} /> : <div className={styles.statusNote}>No whale reports in view for these months.</div>}
                legend={recent ? <>
                  <LegendSwatchRow swatch={<span className={styles.dotSeen} />}>Whales reported in the {RECENT_HOURS} hours up to the hour shown: size = whales seen, fainter = older. Click for every report and its source.</LegendSwatchRow>
                  <LegendSwatchRow swatch={<span style={{ display: 'inline-block', width: 18, height: 2, background: WHALE_COLOR }} />}>Line = reports of the same animals over the 12 hours before, joined in time order</LegendSwatchRow>
                </> : <>
                  <LegendSwatchRow swatch={<span className={styles.dotSeen} />}>Seen{reportSources.length ? ` · ${reportSources.slice(0, 3).join(', ')}${reportSources.length > 3 ? '…' : ''}` : ''}</LegendSwatchRow>
                  <LegendSwatchRow swatch={<span className={styles.dotBig}>12</span>}>Dot size and number = whales seen there</LegendSwatchRow>
                  <LegendSwatchRow swatch={<span className={styles.dotHeard} />}>Heard on a hydrophone (Orcasound)</LegendSwatchRow>
                  <LegendSwatchRow swatch={<span style={{ display: 'inline-block', width: 18, height: 2, background: WHALE_COLOR }} />}>Line = the same animals followed through the day</LegendSwatchRow>
                </>}
                info={<>Every whale, dolphin and porpoise report we know about, each shown once: Whale Alert (with Orca Network and other channels), SalishSea.io, Orcasound, HappyWhale, iNaturalist and OBIS, refreshed hourly. Click a report for its source and the ships that passed within 1 km. The ⌄ list shows every report in view.</>}
              />

              <DatasetRow storageKey="shiptraffic.overlap" name="Risk areas" sub={recent ? 'shown for months' : overlapMonths ? `${overlapMonths} month${overlapMonths === 1 ? '' : 's'}` : (overlapIdx ? 'not baked for these months yet' : 'loading…')}
                hue={OVERLAP_COLOR} icon={<OverlapIcon />} on={visible.overlap} onToggle={() => setVisible((v) => ({ ...v, overlap: !v.overlap }))}
                legend={<LegendSwatchRow swatch={<span className={styles.overlapRamp} />}>{RISK_WHALES}+ whales and {RISK_SHIPS}+ ships{kinds.length ? ' of the picked kinds' : ''} a month in the same ~1 km. Ships here are likely to meet whales: slow down or go around.</LegendSwatchRow>}
                info={<>A ~1 km square is a risk area when, per month on average, at least {RISK_WHALES} whales were seen in it and at least {RISK_SHIPS} ships crossed it. Whales, not reports: one group reported by several people counts once, in every square within 1 km of where it was reported; whales placed only roughly count across the ~10 km area they could be in. Click anywhere on the water for that square's numbers. Recomputed daily.</>}
              />

              <SourcesFooter intro="Ship tracks, whale reports and where they overlap in the Salish Sea and beyond. Every value on the map links its own source; this is the full list." sections={SOURCES} notes={NOTES} />
            </>
          )}
        </div>
      </MapSheet>
    </div>
  )
}

// ─── Popups ─────────────────────────────────────────────────────────────────
function whenText(w) {
  if (w.time_precision === 'exact' && w.observed_at) {
    const t = new Date(w.observed_at)
    return `${t.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })} · ${t.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`
  }
  return fmtDay(w.observed_date)
}

function whalePopupHTML(w, cp) {
  const credit = whaleCredit(w)
  const n = w.count ? (w.count.max ?? w.count.min) : null
  const ships = cp?.ships || []
  const rule = cp?.rule ? `within ${cp.rule.metres / 1000} km, ±${cp.rule.hours} h` : 'within 1 km, ±3 h'
  const shipRows = ships.slice(0, 8).map(([vid, kind, m, dt]) => {
    const label = KIND_LABELS[kind] || 'Ship'
    const when = dt == null ? 'same day' : dt === 0 ? 'at the time' : `${Math.abs(dt) < 60 ? `${Math.abs(dt)} min` : `${(Math.abs(dt) / 60).toFixed(1)} h`} ${dt < 0 ? 'before' : 'after'}`
    const name = /^\d{9}$/.test(vid) ? `<a href="/ships?q=${vid}" target="_blank" rel="noopener">${escapeHtml(label)} · MMSI ${vid}</a>` : escapeHtml(label)
    return `<div class="${styles.popupShip}"><span>${name}</span><span class="${styles.popupMuted}">${m} m · ${when}</span></div>`
  }).join('')
  const approxM = locationRadiusM(w)
  const approx = approxM >= APPROX_M
  const closeBlock = approx
    ? `<div class="${styles.popupMuted}">Passing ships aren't checked: this report's location is approximate.</div>`
    : cp === undefined
    ? `<div class="${styles.popupMuted}">Checking for passing ships…</div>`
    : !cp ? `<div class="${styles.popupMuted}">Passing ships aren't computed for this month yet.</div>`
    : ships.length
    ? `<div class="${styles.popupK}">${ships.length} ship${ships.length === 1 ? '' : 's'} passed ${rule}</div>${shipRows}${ships.length > 8 ? `<div class="${styles.popupMuted}">and ${ships.length - 8} more</div>` : ''}`
      + `<div class="${styles.popupSrc}">Ships: <a href="https://hub.marinecadastre.gov/pages/vesseltraffic" target="_blank" rel="noopener">NOAA MarineCadastre</a> · <a href="https://globalfishingwatch.org" target="_blank" rel="noopener">Powered by Global Fishing Watch</a> · live AIS recorded by EarthAtlas from ${LIVE_AIS_CREDIT_HTML}</div>`
    : `<div class="${styles.popupMuted}">No AIS ship tracks passed ${rule}.</div>`
  const photo = whalePhoto(w)
  const photoBlock = photo
    ? `<a class="${styles.popupPhoto}" ${photo.href ? `href="${escapeHtml(photo.href)}" target="_blank" rel="noopener"` : ''}>` +
      `<img src="${escapeHtml(photo.url)}" alt="${escapeHtml(whaleName(w))}" loading="lazy" onerror="this.parentElement.style.display='none'"></a>` +
      `<div class="${styles.popupPhotoCredit}">${escapeHtml(photo.credit)}</div>`
    : ''
  return (
    `<div class="${styles.popup}">` + photoBlock +
    `<div class="${styles.popupHead}">${w.kind === 'acoustic' ? 'Whale heard' : 'Whale report'}</div>` +
    `<div class="${styles.popupSpecies}">${escapeHtml(whaleName(w))}${n > 1 ? ` × ${n}` : ''}</div>` +
    `<div class="${styles.popupMuted}">${escapeHtml(whenText(w))}${w.observer ? ` · ${escapeHtml(w.observer)}` : ''}</div>` +
    (w.individual?.label ? `<div class="${styles.popupMuted}">${escapeHtml(w.individual.label)}</div>` : '') +
    (approx ? `<div class="${styles.popupApprox}">Approximate location: within about ${Math.max(1, Math.round(approxM / 1000))} km of this point</div>` : '') +
    `<div class="${styles.popupSrc}">${escapeHtml(credit)}${w.url ? ` · <a href="${escapeHtml(w.url)}" target="_blank" rel="noopener">${escapeHtml(whaleLinkLabel(w))} ↗</a>` : ''}</div>` +
    `<div class="${styles.popupDivider}"></div>` + closeBlock +
    `</div>`
  )
}

/** The whale groups (from the picked months' grids) that put whales in this square: exact ones in it, approximate
 *  ones whose spread box covers it. */
function groupsCovering(grids, c) {
  const out = []
  for (const g of grids) {
    const [W, S] = g.bbox
    const { lngStep, latStep } = g.cell
    for (const [lng, lat, whales, species, sources, dLat, dLng, reports, pts] of g.groups || []) {
      const hit = dLat
        ? Math.abs(c.lat - lat) <= dLat + latStep / 2 && Math.abs(c.lng - lng) <= dLng + lngStep / 2
        : pts?.length ? nearPoints(pts, c.lng, c.lat) // same rule as the bake: within 1 km of any of its reports
          : Math.floor((lng - W) / lngStep) === c.i && Math.floor((lat - S) / latStep) === c.j
      if (hit) out.push({ whales, species, sources, approx: !!dLat, km: dLat ? Math.round(dLat * 2 * 111.32) : 0, reports, lat, lng })
    }
  }
  return out
}

const fmtWhales = (n) => (n >= 10 ? Math.round(n).toLocaleString() : n >= 1 ? (Math.round(n * 10) / 10).toString() : n > 0 ? '<1' : '0')

function cellPopupHTML(c, months, groups = []) {
  const kinds = Object.entries(c.byKind).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, n]) => `${escapeHtml(KIND_LABELS[k] || k)} ${n.toLocaleString()}`).join(' · ')
  const span = months.length === 1 ? fmtMonth(months[0]) : `${fmtMonth(months[0])} – ${fmtMonth(months[months.length - 1])}`
  // Whale breakdown: exact groups first (they sit in this square), then approximate ones (their whales are spread over
  // the whole area they could be in, so this square carries only its share).
  // Approximate groups at the same point (e.g. one HappyWhale uploader's rounded spot, day after day) read as one line.
  const merge = (list) => {
    const m = new Map()
    for (const g of list) {
      const k = `${g.species}|${g.sources}|${g.km}|${g.approx ? `${g.lat},${g.lng}` : Math.random()}`
      const cur = m.get(k)
      if (cur) { cur.whales += g.whales; cur.reports += g.reports } else m.set(k, { ...g })
    }
    return [...m.values()].sort((a, b) => b.whales - a.whales)
  }
  const exact = merge(groups.filter((g) => !g.approx))
  const approx = merge(groups.filter((g) => g.approx))
  const plural = (name, n) => (n === 1 ? name : /s$/i.test(name) ? name : `${name}s`)
  const line = (g) => `${g.whales.toLocaleString()} ${escapeHtml(plural(g.species, g.whales))} · ${escapeHtml(g.sources)}${g.reports > 1 ? ` · ${g.reports} reports` : ''}`
  const whaleLines = [
    ...exact.slice(0, 4).map((g) => `<div class="${styles.popupMuted}">${line(g)}</div>`),
    ...approx.slice(0, 3).map((g) => `<div class="${styles.popupMuted}">${line(g)} · <em>placed only roughly: somewhere in this ~${g.km} km area</em></div>`),
  ].join('')
  const more = exact.length + approx.length - Math.min(4, exact.length) - Math.min(3, approx.length)
  return (
    `<div class="${styles.popup}">` +
    `<div class="${styles.popupHead}">This ~1 km square · ${escapeHtml(span)}</div>` +
    `<div class="${styles.popupRow}"><span class="${styles.popupDotV}"></span><span class="${styles.popupK}">Ships crossing</span><span class="${styles.popupV}">${c.v.toLocaleString()}</span></div>` +
    (kinds ? `<div class="${styles.popupMuted}">${kinds}</div>` : '') +
    `<div class="${styles.popupSrc}">Ships: <a href="https://hub.marinecadastre.gov/pages/vesseltraffic" target="_blank" rel="noopener">NOAA MarineCadastre</a> · <a href="https://globalfishingwatch.org" target="_blank" rel="noopener">Powered by Global Fishing Watch</a></div>` +
    `<div class="${styles.popupRow}"><span class="${styles.popupDotW}"></span><span class="${styles.popupK}">Whales seen in or within 1 km of here</span><span class="${styles.popupV}">${fmtWhales(c.w)}</span></div>` +
    (c.a ? `<div class="${styles.popupRow}"><span class="${styles.popupDotW}" style="opacity:.5"></span><span class="${styles.popupK}">Whales seen in this ~10 km area</span><span class="${styles.popupV}">${fmtWhales(c.a)}</span></div>` : '') +
    whaleLines + (more > 0 ? `<div class="${styles.popupMuted}">and ${more} more group${more === 1 ? '' : 's'}</div>` : '') +
    `<div class="${styles.popupSrc}">Whales, not reports: one group seen by several people counts once, in every square within 1 km of where it was reported; whales placed only roughly count for their whole ~10 km area. From the EarthAtlas whale database.</div>` +
    (c.risk
      ? `<div class="${styles.popupIx} ${styles.popupIx_crit}">Risk area: ships here are likely to meet whales</div>`
      : `<div class="${styles.popupIx} ${styles.popupIx_none}">Not a risk area</div>`) +
    `<div class="${styles.popupFormula}">${fmtWhales(c.wMonth)} whales and ${Math.round(c.vMonth).toLocaleString()} ships a month here · risk area = ${RISK_WHALES}+ whales and ${RISK_SHIPS}+ ships a month</div>` +
    `</div>`
  )
}

/** One dot's whale groups: each group's whales and span, then its reports (each row opens that report). */
function stackPopupHTML(groups, sorted) {
  const whales = groups.reduce((a, g) => a + g.whales, 0)
  const plural = (name, n) => (n === 1 ? name : /s$/i.test(name) ? name : `${name}s`)
  let row = 0
  const blocks = groups.slice(0, 8).map((g) => {
    const members = sorted.slice(row, row + g.members.length)
    row += g.members.length
    const first = members[members.length - 1], last = members[0]
    const a = whenText(first), b = whenText(last)
    const span = a === b || !b.includes(' · ') ? b : `${a} – ${b.replace(/^.* · /, '')}`
    const rows = members.slice(0, 6).map((w, j) => {
      const i = sorted.indexOf(w)
      const n = whalesIn(w)
      return `<button type="button" class="${styles.stackRow}" data-stack-i="${i}">` +
        `<span>${escapeHtml(whaleName(w))}${n > 1 ? ` × ${n}` : ''}${w.observer ? ` · ${escapeHtml(w.observer)}` : w.individual?.label ? ` · ${escapeHtml(w.individual.label)}` : ''}</span>` +
        `<span class="${styles.popupMuted}">${escapeHtml(whenText(w))} · ${escapeHtml(whaleSourceLabel(w))}${w.count && !(Number(w.count.max) || Number(w.count.min)) ? ' · no count given' : ''}</span></button>`
    }).join('') + (members.length > 6 ? `<div class="${styles.popupMuted}">and ${members.length - 6} more reports</div>` : '')
    return `<div class="${styles.stackGroup}"><div class="${styles.popupK}">${g.whales.toLocaleString()} ${escapeHtml(plural(g.species, g.whales))}` +
      `<span class="${styles.popupMuted}"> · ${escapeHtml(span)}${g.members.length > 1 ? ` · ${g.members.length} reports` : ''}</span></div>${rows}</div>`
  }).join('')
  const reports = groups.reduce((a, g) => a + g.members.length, 0)
  const approx = locationRadiusM(sorted[0]) >= APPROX_M
  return (
    `<div class="${styles.popup}">` +
    `<div class="${styles.popupHead}">${whales.toLocaleString()} whale${whales === 1 ? '' : 's'} seen here · ${reports} report${reports === 1 ? '' : 's'}</div>` +
    `<div class="${styles.popupMuted}">Reports of the same animals (same species, same day, within 2 km and 2 hours) count once, at the largest number given.</div>` +
    (approx ? `<div class="${styles.popupApprox}">Approximate location: within about ${Math.max(1, Math.round(locationRadiusM(sorted[0]) / 1000))} km of this point</div>` : '') +
    `<div class="${styles.stackScroll}">${blocks}${groups.length > 8 ? `<div class="${styles.popupMuted}">and ${groups.length - 8} more groups</div>` : ''}</div>` +
    `</div>`
  )
}

// ─── Icons (≈16 px, currentColor) ─────────────────────────────────────────────
function ShipIcon() {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 17l2 4h14l2-4-9-3-9 3z" /><path d="M12 14V4" /><path d="M8 8h8" /></svg>
}
function WhaleIcon() {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 13c2 4 6 6 11 5 4-1 6-4 7-7l-3 1c0-2-1-4-3-4-1 3-4 4-7 4-2 0-4 0-5 1z" /><circle cx="8" cy="13" r="0.6" fill="currentColor" /></svg>
}
function OverlapIcon() {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="9" cy="12" r="5" /><circle cx="15" cy="12" r="5" /></svg>
}
