/**
 * /ships — vessel identity, tracks and ship pollution from open sources.
 * Rules: src/ships/CLAUDE.md.
 *
 * Shell = /inmotion's (Josh, 2026-09-24): globe + atmosphere, the universal
 * "Fly to a place" search top right, icon dock ("I want to see…") ⇄ panel on
 * the left, control column on the right. Ship lookup uses /inmotion's pill
 * construct (MeasurePicker): a top-center "Ships: …" pill whose popover holds
 * the ship search, kind-of-ship chips and results. The picked ship's card
 * hangs under the pill. Once ships have positions (tracks, Phase 2) the card
 * can move to the map like the facility cards.
 *
 * Map conventions (docs/MAP_TOOL_CONVENTIONS.md): shareable URL state,
 * satellite default, ZoomIndicator, mapReady from style.load, globe carve-out.
 */
import { mapboxToken } from '../lib/mapboxToken.js'
import { OPENWATERS_LICENSE_URL, RECORDED_AIS_CREDIT_HTML } from './liveSources.js'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import mapboxgl from 'mapbox-gl'
import 'mapbox-gl/dist/mapbox-gl.css'
import { ensureWebGLSupport } from '../utils/webglSupport'
import ZoomIndicator from '../components/ZoomIndicator.jsx'
import MapSheet from '../components/MapSheet.jsx'
import MapSearch from '../components/MapSearch.jsx'
import GeoSearch from '../components/GeoSearch.jsx'
import ShareControl from '../components/ShareControl.jsx'
import MapClip from '../components/clip/MapClip.jsx'
import { flyToSearchResult } from '../lib/eaGeoSearch.js'
import { keepPopupOnMap } from '../lib/popupFit.js'
import { installHoverTip } from '../lib/mapHoverTip.js'
import PROJECTS from '../../lib/ships/data/salish-projects.json'
import RBT2_OUTLINE from '../../lib/ships/data/rbt2-outline.json'
import { scheduleViewCard, captureMapImage } from '../lib/shareCard.js'
import { useIsMobile } from '../hooks/useMediaQuery'
import ShipPicker from './ShipPicker.jsx'
import { ViewIn } from './viewIn.jsx'
import { shipIcon } from './shipIcon.js'
import TrackMonths, { TRACK_KINDS, fmtMonth } from './TrackControls.jsx'
import LiveShips from './LiveShips.jsx'
// Hidden live view (?live=1, Josh 2026-10-18): where every ship the aisstream recorder hears is now. No UI link yet.
const LIVE_MODE = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('live') === '1'
import { TraceFacilitiesOverlay } from '../systems/traceFacilitiesOverlay.js'
import { traceCardShell, traceCardBody } from '../systems/traceCard.js'
import { loadTraceIndex, TRACE_URL } from '../systems/traceData.js'
import VesselCard, { Ev, currentIdentity } from './VesselCard.jsx'
import PortCard, { PORT_HUE } from './PortCard.jsx'
import TerminalCard from './TerminalCard.jsx'
import AnchorageCard from './AnchorageCard.jsx'
import { addTerminalImages, addBadgeImage, GLYPH, iconExpression, TERMINAL_FAMILIES, TERMINAL_MUTED_RING, kindWords, NOT_OPERATING, STATUS_WORDS } from './terminalIcons.js'
import { ANCHORAGE_SRC, ANCHORAGE_FILL, ANCHORAGE_LINE, ANCHORAGE_LABEL, ANCHORAGE_MINZOOM, ANCHORAGE_LABEL_MINZOOM, ANCHORAGE_COLOR } from './anchoragePopup.js'
import trackSource from './trackSource.json'
import { SCRUBBER_REPORT, GENERAL_REPORT } from './scrubberReportDefaults.js'
import { DatasetRow, SourcesFooter, LegendSwatchRow, LegendTurndown, useDockColumns, LoadingInline } from '../components/panel'
import { SHIPS_SOURCES, SHIPS_SOURCES_INTRO, SHIPS_SOURCES_NOTES } from './shipsSources.js'
import styles from './ShipsApp.module.css'
import { BasemapMenu, ImageryLine, useMapPhotos, writePhoto, useSeafloor, writeSeafloor, SeafloorRow } from '../components/basemap/index.js'
import { seafloorSourcesSection } from '../lib/seafloor.js'
import { CERULEAN_APP } from '../../lib/ships/cerulean.js'
import SlickCard, { NEAR_DISTS, NEAR_DEFAULT, NEAR_COLOR, distWords, beforeWords, topShip, rankedSources } from './SlickCard.jsx'
import SiteBrand from '../components/SiteBrand.jsx'

const MAPBOX_TOKEN = mapboxToken
// Opens on the Salish Sea (Josh 2026-09-27): Olympia to Desolation Sound, Juan de Fuca's mouth to the Cascades foothills.
// A shared link's lat/lng/z still wins.
const DEFAULT_BOUNDS = [[-125.0, 46.95], [-121.9, 50.25]]
const DEFAULT_CENTER = [-123.461, 48.138], DEFAULT_ZOOM = 7

const BASEMAPS = [
  { id: 'dark', label: 'Dark', style: 'mapbox://styles/mapbox/dark-v11' },
  { id: 'satellite', label: 'Satellite', style: 'mapbox://styles/mapbox/satellite-streets-v12' },
  { id: 'light', label: 'Light', style: 'mapbox://styles/mapbox/light-v11' },
  { id: 'streets', label: 'Streets', style: 'mapbox://styles/mapbox/streets-v12' },
]
const basemapStyleFor = (id) => (BASEMAPS.find((b) => b.id === id) || BASEMAPS[1]).style

// Dock/panel entries — only what exists. More ship layers (tracks, traffic,
// emissions…) join as their phases land, never as placeholders.
const SHIP_ICON = '<path d="M3 17l2 4h14l2-4-9-3-9 3z"/><path d="M5 15V9h14v6"/><path d="M12 3v6"/><path d="M9 6h6"/>'
const IDENTITY = {
  id: 'identity', name: 'Ship identity', sub: 'names, numbers, flags, owners over time', hue: '#67e8f9', iconSvg: SHIP_ICON,
  sourceName: 'Global Fishing Watch', sourceUrl: 'https://globalfishingwatch.org',
}

const TRACK_ICON = '<path d="M3 19c3-1 4-5 7-6s5 2 8 0 3-6 3-6"/><circle cx="3" cy="19" r="1.5"/><circle cx="21" cy="7" r="1.5"/>'
const TRACKS = {
  id: 'tracks', name: 'Ship tracks', sub: 'where ships went, from AIS', hue: '#fde047', iconSvg: TRACK_ICON,
  sourceName: 'MarineCadastre AIS (NOAA / BOEM / USCG)', sourceUrl: 'https://hub.marinecadastre.gov/pages/vesseltraffic',
}

// Track lines: /shiptraffic's exact style (src/shiptraffic/ShipTrafficApp.jsx) —
// one yellow, width by zoom, slight blur, and stacked months dimmed by √count so
// busy lanes glow instead of saturating. Tiles: /api/ship-tracks (bake:
// scripts/ships/bake-ais/). A picked ship's own tracks draw on top, brighter,
// from the complete per-MMSI pack (?mmsi=): the density tiles drop lines in
// crowded areas, so they can't be trusted to hold one particular ship.
const TRACK_COLOR = '#fde047'
const TRACK_WIDTH = ['interpolate', ['linear'], ['zoom'], 6, 0.35, 10, 0.8, 14, 1.5]
// A picked ship's tracks: bold cyan (the Ship identity accent) over a dark casing,
// so they read through any density of yellow and on satellite (Josh, 2026-09-25).
const OWN_COLOR = '#22d3ee'
// Halved 2026-09-25 (Josh: "too wide… cut in half").
const OWN_WIDTH = ['interpolate', ['linear'], ['zoom'], 6, 1.1, 10, 1.6, 14, 2.25]
const OWN_CASING_WIDTH = ['interpolate', ['linear'], ['zoom'], 6, 2.1, 10, 2.9, 14, 3.75]
const TRACK_MONTH_CAP = 12
const TILES_BASE = typeof window !== 'undefined' ? window.location.origin : ''
const trackTileUrl = (ym) =>
  `${TILES_BASE}/api/ship-tracks?t=${ym}&v=${trackSource.version}${import.meta.env.DEV ? '&dev=1' : ''}&z={z}&x={x}&y={y}`
const trkSrc = (ym) => `shiptrk-${ym}`
const trkLine = (ym) => `shiptrk-${ym}-line`
// US-wide tracks (scripts/ships/bake-us/, tileset in trackSource.us). Josh 2026-09-26 (option B):
// US-wide lines everywhere below SALISH_Z; from SALISH_Z up, the detailed Salish tracks take over
// inside the Salish box and US-wide lines fully inside it are hidden. US tiles only carry one line
// per track (with its MMSI) from z9, which is why the handover is at 9.
const SALISH_Z = 9
// With exact kinds picked, the Salish detail tiles (per-ship lines from z5, bake-ais) take over this early.
const KIND_HANDOVER_Z = 5
// Ship tracks open on tankers (Josh 2026-09-28).
const DEFAULT_TRACK_KINDS = ['tanker']

// Mapbox 3.24's removeSource() also refreshes terrain, which reads terrain properties that only
// exist after a frame has rendered. In a background tab (no frames) that throws and took the page
// down (2026-09-26). The source is already gone by then, so swallow it and ask for a repaint.
function removeSourceSafe(map, id) {
  if (!map.getSource(id)) return
  try { map.removeSource(id) } catch (e) { if (map.getSource(id)) throw e; map.triggerRepaint() }
}
// GFW hourly-position lines (scripts/ships/bake-gfw/, tileset trackSource.gfw): the months and places NOAA
// doesn't cover (the bake drops GFW positions where NOAA has published that month). Estimated stretches
// (est=1, our path along the water between two hourly positions) draw dashed.
const gfwSrc = (ym) => `shiptrk-gfw-${ym}`
const gfwObs = (ym) => `shiptrk-gfw-${ym}-obs`
const gfwEst = (ym) => `shiptrk-gfw-${ym}-est`
// b = the month's build time from the index: a rebaked month gets new tile URLs, so neither the browser's 1-hour tile
// cache nor the edge serves the previous build (2026-10-02: retyped months kept showing old types for up to an hour).
const gfwTrackTileUrl = (ym, built) =>
  `${TILES_BASE}/api/ship-tracks?r=gfw&t=${ym}&v=${trackSource.gfw.rules}${built ? `&b=${encodeURIComponent(built)}` : ''}${import.meta.env.DEV ? '&dev=1' : ''}&z={z}&x={x}&y={y}`
const GFW_TRACK_ATTRIBUTION = 'Ship tracks outside NOAA coverage: <a href="https://globalfishingwatch.org" target="_blank" rel="noopener">Powered by Global Fishing Watch</a>'
  + ' hourly positions; estimated paths along the water use coastlines © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>,'
  + ' <a href="https://arcgis.dnr.alaska.gov/arcgis/rest/services/OpenData/Physical_AlaskaCoast/MapServer/4" target="_blank" rel="noopener">Alaska DNR</a>,'
  + ' <a href="https://open.canada.ca/data/en/dataset/a4b190fe-e090-4e6d-881e-b87956c07977" target="_blank" rel="noopener">NRCan National Hydro Network</a>'
// Recorded live AIS (aisstream.io, our Fly.io recorder from 2026-10-18; scripts/ships/bake-ais region ais-v1, rebuilt daily):
// the Salish box's tracks for months NOAA hasn't published, drawn like the NOAA Salish tracks. b = build time (new tile URLs
// after each daily rebuild).
const aisSrc = (ym) => `shiptrk-ais-${ym}`
const aisLine = (ym) => `shiptrk-ais-${ym}-line`
const aisTileUrl = (ym, built) =>
  `${TILES_BASE}/api/ship-tracks?r=aism&t=${ym}${built ? `&b=${encodeURIComponent(built)}` : ''}${import.meta.env.DEV ? '&dev=1' : ''}&z={z}&x={x}&y={y}`
const AIS_RECORDING_START = '2026-10-18' // the recorder's first day (scripts/ships/aisstream)
const fmtAisDay = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' })
const AIS_TRACK_ATTRIBUTION = `Salish Sea ship tracks after NOAA’s latest month: live AIS from ${RECORDED_AIS_CREDIT_HTML}, recorded by EarthAtlas`
const usSrc = (ym) => `shiptrk-us-${ym}`
const usLo = (ym) => `shiptrk-us-${ym}-lo`
const usHi = (ym) => `shiptrk-us-${ym}-hi`
// Invisible copies of each track layer (same source, zoom range and structural filter), only for the filter chips'
// in-view counts: the map can only report lines it draws, and an unpicked chip must say what picking it would draw.
// Each copy holds just the lines one set of chips can reach, so counting stays about as cheap as the drawn lines:
//   GHOST_S: the scrubber-fitted ships' lines under the other picks (= what the Scrubber-fitted filter draws);
//   GHOST_C: every line with an MMSI (under Scrubber-fitted, only those ships): the "Narrow to" chips count classes by MMSI,
//            on the server (op=classCounts), so the MMSI → class table never reaches the browser (Josh 2026-10-02).
// Not 'shiptrk…', so clicks and hovers never hit them.
const GHOST_S = 'ghostS-'
const GHOST_C = 'ghostC-'
const usTileUrl = (ym) =>
  // A month whose index entry points at rebuilt tiles (classes: add_classes.py) gets its own address, so tiles cached
  // under the old one (30 days at the CDN) are never served for it; set from the index (usStamp) before sources are added.
  `${TILES_BASE}/api/ship-tracks?r=us&t=${ym}&v=${trackSource.us.rules}${usStamp[ym] ? `.${usStamp[ym]}` : ''}${import.meta.env.DEV ? '&dev=1' : ''}&z={z}&x={x}&y={y}`
const usStamp = {} // month → tile stamp, from the US index (e.g. 'cls1' when its zoomed-out lines carry ship classes)
// ─── DEV-ONLY PROTOTYPE (Josh 2026-09-29): GFW hourly positions drawn as track lines, BC + Alaska ───
// Localhost only: ?gh=raw|routed, and only in dev builds (import.meta.env.DEV), so production never loads it.
// Tiles: api/ship-tracks?r=gfwproto (local bake, scripts/ships/bake-ais/gfw/build_gfw_tracks.py). Same line style as
// our tracks in a different hue; in the routed version, dashed = OUR estimate of the path along the water.
const GH_COLOR = '#fb923c'
const GH_LAYERS = ['gfwproto-obs', 'gfwproto-est']
const ghTileUrl = (v, stamp) => `${TILES_BASE}/api/ship-tracks?r=gfwproto&t=${v}&b=${stamp}&dev=1&z={z}&x={x}&y={y}`
const ghEsc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
const ghTime = (t) => (t ? new Date(t * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : '')
// ─── Worldwide context from Global Fishing Watch (Phase 3) ────────────────────
// Tiles come through api/gfw-tiles.js (token stays server-side). Square grid
// cells of radar detections with no AIS match, drawn as hotspots (see darkPaint).
const DARK_ICON = '<circle cx="12" cy="12" r="3"/><path d="M3 12c2.5-4.5 5.5-7 9-7s6.5 2.5 9 7c-2.5 4.5-5.5 7-9 7s-6.5-2.5-9-7z"/><path d="M4 4l16 16"/>'
const DARK = {
  id: 'dark', name: 'Dark vessels', sub: 'where ships run without AIS', hue: '#e879f9', iconSvg: DARK_ICON,
  sourceName: 'Global Fishing Watch', sourceUrl: 'https://globalfishingwatch.org',
}
const gfwTileUrl = (l, from, to) => `${TILES_BASE}/api/gfw-tiles?l=${l}&from=${from}&to=${to}&z={z}&x={x}&y={y}`
const NOAA_EDGE_SRC = 'noaa-edge', NOAA_EDGE_LINE = 'noaa-edge-line', NOAA_EDGE_LABEL = 'noaa-edge-label'
// The Salish detail box as a polygon (US-wide lines entirely inside it are left to the detailed tiles).
const SALISH_BOX = { type: 'Polygon', coordinates: [
  [[trackSource.bbox[0], trackSource.bbox[1]], [trackSource.bbox[0], trackSource.bbox[3]], [trackSource.bbox[2], trackSource.bbox[3]],
    [trackSource.bbox[2], trackSource.bbox[1]], [trackSource.bbox[0], trackSource.bbox[1]]]] }
/**
 * Dark vessels as "areas of concern" (Josh, 2026-09-26): quiet cells are hidden, and the more
 * radar detections without AIS a cell has per month, the deeper and more opaque it draws.
 * d = log10(detections per month). Thresholds come from GFW's own counts (Oct 2022 sample:
 * the top 10% of cells ≈ 10/month at z3, the top 1% ≈ 44), and move ~0.4 per zoom step
 * because a cell covers 1/4 the area each step but detections cluster. No floor: zoomed in,
 * cells are small and a few detections a year is exactly what you zoomed in to find.
 */
function darkPaint(months) {
  const d = ['log10', ['/', ['max', ['get', 'count'], 1], Math.max(1, months)]]
  const color = [], opacity = []
  for (let z = 0; z <= 12; z++) {
    const lo = 1.0 + (3 - z) * 0.4   // ≈ top 10% of cells: starts to show
    const hi = 1.7 + (3 - z) * 0.4   // ≈ top 1%: full "hotspot"
    // Less purple → more purple (Josh): one hue, deepening, with opacity doing most of the work.
    color.push(z, ['interpolate', ['linear'], d, lo, '#d946ef', hi, '#a21caf'])
    opacity.push(z, ['interpolate', ['linear'], d, lo - 0.15, 0, lo, 0.25, hi, 0.95])
  }
  return { 'fill-color': ['interpolate', ['linear'], ['zoom'], ...color], 'fill-opacity': ['interpolate', ['linear'], ['zoom'], ...opacity] }
}
const fmtN = (n) => Number(n).toLocaleString('en-US')
const KIND_LABEL = Object.fromEntries(TRACK_KINDS)
// GFW / taxonomy enums → words ("CONTAINER_REEFER" → "Container reefer"); names → "Dole Europa".
const typeLabel = (t) => String(t).toLowerCase().replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())
const titleCase = (n) => String(n).toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase())
const escapeHtml = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
function nearPopupHTML({ loading, error, total, ships, tol, months, ids }) {
  const s = styles
  const head = `<div class="${s.popupHead}">Ship tracks · this spot</div>`
  if (loading) return `<div class="${s.popup}">${head}<div class="${s.popupMeta}">Finding the ships that passed here…</div></div>`
  if (error) return `<div class="${s.popup}">${head}<div class="${s.popupMeta}">Couldn’t look up ships here right now.</div></div>`
  const km = tol >= 1000 ? `${(tol / 1000).toFixed(tol >= 10000 ? 0 : 1)} km` : `${tol} m`
  const period = months.length === 1 ? fmtMonth(months[0]) : `${fmtMonth(months[0])} – ${fmtMonth(months[months.length - 1])}`
  if (!total) return `<div class="${s.popup}">${head}<div class="${s.popupTitle}">No ships within ${km}</div><div class="${s.popupMeta}">${period}. Try zooming in.</div></div>`
  const rows = ships.map((v) => {
    const id = ids?.[String(v.mmsi)]
    const named = id && (id.status === 'db' || id.status === 'gfw') && id.name
    const kind = (named && id.type ? typeLabel(id.type) : null) || KIND_LABEL[v.kind] || 'Vessel'
    const src = id?.status === 'gfw' ? ' · via Global Fishing Watch' : ''
    const title = named ? `${escapeHtml(titleCase(id.name))} <span class="${s.popupShipType}">${escapeHtml(kind)}</span>`
      : escapeHtml(kind)
    const meta = [id?.flag, `MMSI ${v.mmsi}`, v.months.map(fmtMonth).join(', ')].filter(Boolean).join(' · ') +
      (id?.status === 'ambiguous' ? ' · MMSI shared by several ships' : '') + src
    return `<button type="button" class="${s.popupShip}" data-mmsi="${v.mmsi}" data-t0="${v.t0 ?? ''}" data-month="${v.months[0]}">` +
      `<span class="${s.popupShipKind}">${title}</span><span class="${s.popupShipMeta}">${escapeHtml(meta)}</span></button>`
  }).join('')
  return `<div class="${s.popup}">${head}` +
    `<div class="${s.popupTitle}">${fmtN(total)} ship${total === 1 ? '' : 's'} passed within ${km}</div>` +
    `<div class="${s.popupMeta}">${period}${total > ships.length ? ` · nearest ${ships.length} shown` : ''}. Pick one to see it.</div>` +
    `<div class="${s.popupList}">${rows}</div>` +
    (ids ? '' : `<div class="${s.popupMeta}">Looking up names…</div>`) +
    `<div class="${s.popupNote}">Tracks: <a href="https://hub.marinecadastre.gov/pages/vesseltraffic" target="_blank" rel="noopener noreferrer">MarineCadastre AIS (NOAA / BOEM / USCG)</a>, public domain. ` +
    `Names: EarthAtlas ship records and <a href="https://globalfishingwatch.org" target="_blank" rel="noopener noreferrer">Powered by Global Fishing Watch</a> (CC BY-NC 4.0).</div></div>`
}
// What's here: everything of the layers that are on under one click, to pick from (Josh 2026-10-19).
function herePopupHTML(items) {
  const s = styles
  const rows = items.map((it, i) => `<button type="button" class="${s.popupShip}" data-pick="${i}">` +
    `<span class="${s.popupShipKind}"><span style="display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:6px;vertical-align:baseline;background:${it.color};border:1px solid rgba(0,0,0,0.25)"></span>${escapeHtml(it.label)}</span>` +
    `<span class="${s.popupShipMeta}" style="padding-left:15px">${escapeHtml(it.kind)}</span></button>`).join('')
  return `<div class="${s.popup}"><div class="${s.popupHead}">What’s here</div>` +
    `<div class="${s.popupTitle}">${items.length} things at this spot</div>` +
    `<div class="${s.popupMeta}">From the layers that are on. Pick one to see it.</div>` +
    `<div class="${s.popupList}">${rows}</div></div>`
}
// Mouseover card for the What's here pickers: the top item, then a count of the rest (a click lists them all)
function hoverHTML(items, all = items.length) {
  const it = items[0]
  const sw = `<span style="display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:6px;background:${it.color};border:1px solid rgba(0,0,0,0.25)"></span>`
  const more = all - 1
  return `<div style="color:#111827;font-size:12px;line-height:1.45"><b>${sw}${escapeHtml(it.label)}</b>` +
    `<div style="color:#4b5563;padding-left:15px">${escapeHtml(it.kind)}</div>` +
    `<div style="color:#6b7280;margin-top:2px">${more > 0 ? `+ ${more} more here · click to pick` : 'Click to open'}</div></div>`
}
function darkPopupHTML({ count, months, period, pct, detail }) {
  const s = styles
  const perMonth = count / Math.max(1, months)
  const rate = months > 1 ? ` · about ${perMonth >= 10 ? fmtN(Math.round(perMonth)) : perMonth.toFixed(1)} a month` : ''
  let body = ''
  if (!detail) body = `<div class="${s.popupMeta}">Loading details…</div>`
  else if (detail.error) body = `<div class="${s.popupMeta}">Details unavailable right now.</div>`
  else {
    const part = (k, v) => `<div class="${s.popupRow}"><span class="${s.popupK}">${k}</span><span class="${s.popupV}">${fmtN(v)}</span></div>`
    body =
      `<div class="${s.popupMeta}">Seen on ${fmtN(detail.passes)} radar pass${detail.passes === 1 ? '' : 'es'}` +
      (detail.maxInPass > 1 ? `, up to ${fmtN(detail.maxInPass)} at once` : '') + `</div>` +
      `<div class="${s.popupSub}">What the radar image suggests</div>` +
      part('Likely fishing', detail.fishing) + part('Likely not fishing', detail.nonFishing) + part('Unclear', detail.unknown)
  }
  return (
    `<div class="${s.popup}">` +
    `<div class="${s.popupHead}">Dark vessels · ${period}</div>` +
    `<div class="${s.popupTitle}">${fmtN(count)} detection${count === 1 ? '' : 's'} with no AIS</div>` +
    `<div class="${s.popupMeta}">${pct != null ? `More than ${pct}% of the dark cells in view${rate}` : rate.replace(' · ', '')}</div>` +
    body +
    `<div class="${s.popupNote}">No AIS isn’t proof of wrongdoing: many small boats don’t have to carry it. Radar misses most boats under 15 m.</div>` +
    `<div class="${s.popupNote}">Data: <a href="https://globalfishingwatch.org/map" target="_blank" rel="noopener noreferrer">Powered by Global Fishing Watch</a> (Sentinel-1 radar), CC BY-NC 4.0.</div>` +
    `</div>`
  )
}
// ─── Marine protected areas (NOAA MPA Inventory) ─────────────────────────────
// Baked by scripts/ships/bake-mpa/ into one PMTiles file, served by /api/ship-tracks?r=mpa.
// One green, deepening with how strict the protection is (NOAA's "Level of Protection").
const MPA_ICON = '<path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6l7-3z"/><path d="M8.5 12.5c1.2-1 2.3-1 3.5 0s2.3 1 3.5 0"/>'
const MPA = {
  id: 'mpa', name: 'Protected areas', sub: 'US marine protected areas and their rules', hue: '#4ade80', iconSvg: MPA_ICON,
  sourceName: 'NOAA Marine Protected Areas Inventory', sourceUrl: 'https://marineprotectedareas.noaa.gov/dataanalysis/mpainventory/',
}
// Least → most restrictive, as NOAA's MPA classification system orders them.
const MPA_LEVELS = [
  ['Uniform Multiple Use', 'Multiple use', 'the same rules everywhere; some uses allowed'],
  ['Zoned Multiple Use', 'Zoned multiple use', 'different rules in different zones'],
  ['Zoned w/No Take Areas', 'Zoned, with no-take areas', 'some zones ban all removal'],
  ['No Take', 'No take', 'nothing may be removed'],
  ['No Impact', 'No impact', 'no removal and no harm'],
  ['No Access', 'No access', 'entry prohibited or restricted'],
]
const MPA_SHADES = ['#bbf7d0', '#86efac', '#4ade80', '#22c55e', '#16a34a', '#15803d']
const mpaTileUrl = `${TILES_BASE}/api/ship-tracks?r=mpa&v=${trackSource.mpa.version}${import.meta.env.DEV ? '&dev=1' : ''}&z={z}&x={x}&y={y}`
const mpaLevelMatch = (vals, fallback) => ['match', ['get', 'Prot_Lvl'], ...MPA_LEVELS.flatMap(([k], i) => [k, vals[i]]), fallback]
const MPA_FILL_COLOR = mpaLevelMatch(MPA_SHADES, MPA_SHADES[0])
const MPA_FILL_OPACITY = mpaLevelMatch([0.18, 0.22, 0.27, 0.34, 0.38, 0.42], 0.18)
const MPA_LINE_OPACITY = ['interpolate', ['linear'], ['zoom'], 3, 0.75, 8, 0.95]
const MPA_LINE_WIDTH = ['interpolate', ['linear'], ['zoom'], 3, 0.8, 8, 1.4, 12, 2]
function mpaPopupHTML(p) {
  const s = styles
  const lvl = MPA_LEVELS.find(([k]) => k === p.Prot_Lvl)
  const row = (k, v) => (v == null || v === '' ? '' : `<div class="${s.popupRow}"><span class="${s.popupK}">${k}</span><span class="${s.popupV}">${escapeHtml(v)}</span></div>`)
  const km2 = (v) => (v == null ? null : `${Number(v) >= 100 ? fmtN(Math.round(v)) : Number(v).toFixed(v >= 1 ? 1 : 2)} km²`)
  const who = [p.Design, p.Gov_Level, p.State].filter(Boolean)
  const safeUrl = p.URL && /^https?:\/\//i.test(p.URL) ? p.URL : null
  return (
    `<div class="${s.popup}">` +
    `<div class="${s.popupHead}">Marine protected area</div>` +
    `<div class="${s.popupTitle}">${escapeHtml(p.Site_Name || 'Unnamed site')}</div>` +
    `<div class="${s.popupMeta}">${escapeHtml(who.join(' · '))}${p.Estab_Yr ? ` · since ${p.Estab_Yr}` : ''}</div>` +
    row('Protection', lvl ? `${lvl[1]}: ${lvl[2]}` : p.Prot_Lvl) +
    row('Fishing', p.Fish_Rstr) +
    row('Vessels', p.Vessel) +
    row('Anchoring', p.Anchor) +
    row('Season', p.Constancy) +
    row('Protects', p.Cons_Focus) +
    row('Managed by', p.Mgmt_Agen) +
    row('Marine area', km2(p.AreaMar)) +
    (p.AreaNT ? row('No-take area', km2(p.AreaNT)) : '') +
    (p.IUCNcat ? row('IUCN category', p.IUCNcat) : '') +
    ((safeUrl || p.WDPA_Cd) ? `<div class="${s.popupMeta}">` +
      [safeUrl && `<a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">Site information</a>`,
        p.WDPA_Cd && `<a href="https://www.protectedplanet.net/${Number(p.WDPA_Cd)}" target="_blank" rel="noopener noreferrer">Protected Planet record</a>`].filter(Boolean).join(' · ') +
      `</div>` : '') +
    `<div class="${s.popupNote}">Not for navigation and not a legal boundary: check the Code of Federal Regulations or state code for official rules.</div>` +
    `<div class="${s.popupNote}">Data: <a href="${MPA.sourceUrl}" target="_blank" rel="noopener noreferrer">${MPA.sourceName}</a> (site ${escapeHtml(p.Site_ID || '?')}, data as of ${fmtIsoDay(trackSource.mpa.version)}), public domain.</div>` +
    `</div>`
  )
}
// ─── Orca critical habitat (NOAA Fisheries; Josh 2026-10-19) ─────────────────
// Southern Resident killer whale critical habitat under the Endangered Species Act: the 2006 designation (inland
// Washington) and the 2021 revision (coastal Washington to Point Sur). Baked by scripts/ships/bake-srkw/ into one
// PMTiles file, served by /api/ship-tracks?r=srkw. Bright green at 35% opacity, on top with the protected areas (Josh 2026-10-19).
const SRKW_ICON = '<path d="M4 18c3-1 5-3 6-7 .6-2.4.8-4.8 1-7 1.4 3.4 2.6 6.6 3 10 2 .8 4 2.2 6 4"/><path d="M3 21c2-1 4-1 6 0s4 1 6 0 4-1 6 0"/>'
const SRKW = {
  id: 'srkw', name: 'Orca critical habitat', sub: 'Resident killer whales, NOAA Fisheries and Fisheries and Oceans Canada', hue: '#39ff14', iconSvg: SRKW_ICON,
  sourceName: 'NOAA Fisheries West Coast Region', sourceUrl: 'https://www.fisheries.noaa.gov/west-coast/endangered-species-conservation/critical-habitat-southern-resident-killer-whales',
  dataUrl: 'https://www.arcgis.com/home/item.html?id=fe1e0f42587f437b93e6168929f03593',
  cfrUrl: 'https://www.ecfr.gov/current/title-50/chapter-II/subchapter-C/part-226/section-226.206',
  dfoName: 'Fisheries and Oceans Canada', dfoDataUrl: 'https://open.canada.ca/data/en/dataset/db177a8c-5d7d-49eb-8290-31e6a45d786c',
  dfoLicenseUrl: 'https://open.canada.ca/en/open-government-licence-canada',
}
// Canada (Josh 2026-11-06): Species at Risk Act critical habitat orders, one per population (DFO shapes carry ag='dfo').
const SRKW_DFO_ORDERS = {
  'Northeast Pacific Southern Resident': ['SOR/2018-278', 'https://laws-lois.justice.gc.ca/eng/regulations/SOR-2018-278/'],
  'Northeast Pacific Northern Resident': ['SOR/2018-279', 'https://laws-lois.justice.gc.ca/eng/regulations/SOR-2018-279/'],
}
function srkwDfoPopupHTML(p) {
  const s = styles
  const pop = String(p.POP || '').replace('Northeast Pacific ', '')
  const order = SRKW_DFO_ORDERS[p.POP]
  return (
    `<div class="${s.popup}">` +
    `<div class="${s.popupHead}">Critical habitat (Species at Risk Act, Canada)</div>` +
    `<div class="${s.popupTitle}">${escapeHtml(pop || 'Resident')} killer whales</div>` +
    `<div class="${s.popupMeta}">${escapeHtml(p.SARASTAT || '')}${p.CH_STATUS ? ` · ${escapeHtml(p.CH_STATUS.toLowerCase())}` : ''}</div>` +
    (order ? `<div class="${s.popupRow}"><span class="${s.popupK}">Protected by</span><span class="${s.popupV}"><a href="${order[1]}" target="_blank" rel="noopener noreferrer">Critical Habitat Order ${order[0]}</a></span></div>` : '') +
    (p.AREASqKm != null ? `<div class="${s.popupRow}"><span class="${s.popupK}">Area</span><span class="${s.popupV}">${fmtN(p.AREASqKm)} km²</span></div>` : '') +
    (p.PROFILE ? `<div class="${s.popupMeta}"><a href="${escapeHtml(p.PROFILE)}" target="_blank" rel="noopener noreferrer">Species at Risk Public Registry profile</a></div>` : '') +
    `<div class="${s.popupNote}">Data: <a href="${SRKW.dfoDataUrl}" target="_blank" rel="noopener noreferrer">${SRKW.dfoName}, Critical Habitat for Aquatic Species at Risk</a> (data as of ${fmtIsoDay(trackSource.srkw.dfoAsOf)}), <a href="${SRKW.dfoLicenseUrl}" target="_blank" rel="noopener noreferrer">Open Government Licence – Canada</a>.</div>` +
    `</div>`
  )
}
// The two rules, as NOAA's data describes them (each polygon's PUBDATE says which one designated it).
const SRKW_RULES = { 2006: ['71 FR 69054', 'https://www.govinfo.gov/link/fr/71/69054'], 2021: ['86 FR 41668', 'https://www.govinfo.gov/link/fr/86/41668'] }
const srkwTileUrl = `${TILES_BASE}/api/ship-tracks?r=srkw&v=${trackSource.srkw.version}${import.meta.env.DEV ? '&dev=1' : ''}&z={z}&x={x}&y={y}`
const SRKW_LAYERS = ['srkw-fill', 'srkw-line']
// ─── Layer order = the left panel's order (Josh 2026-11-06) ──────────────────
// The higher a dataset sits in the panel, the higher it draws on the map. Two bands, each in panel order: areas and
// lines go just under the basemap's place names; dots, icons and labels go above them (so one dataset's lines never
// hide another's markers). Selections (a picked ship's own track, an open slick's focus layers) stay on top of all.
// One function owns the order; it runs whenever the style changes (replaces the 2026-09/10 one-off "on top" rules).
const PANEL_ORDER = [ // top of the panel first
  ['tracks', (id) => /^(shiptrk-|ghost[SC]-|noaa-edge|gfwproto-|gfw-presence)/.test(id) && !id.startsWith('shiptrk-own-')],
  ['ports', (id) => /^(ports-|terminals-|anchorages-|anchorage-bunker|projects-)/.test(id)],
  ['mpa', (id) => id.startsWith('mpa-')],
  ['srkw', (id) => id.startsWith('srkw-')],
  ['identity', () => false], // its map layer is the picked ship's own track: a selection (below)
  ['dark', (id) => id.startsWith('gfw-dark')],
  ['slicks', (id) => id === 'slick-radar' || /^slick-(fill|line|dot)$/.test(id)],
  ['offshore', (id) => id.startsWith('offshore-')],
]
const isSelectionLayer = (id) => id.startsWith('shiptrk-own-') || id.startsWith('slick-focus-')
const isPointLayer = (l) => l.type === 'symbol' || l.type === 'circle'
function applyPanelOrder(map) {
  const layers = map.getStyle()?.layers
  if (!layers) return
  const group = (id) => PANEL_ORDER.findIndex(([, m]) => m(id))
  const ours = (l) => isSelectionLayer(l.id) || group(l.id) >= 0
  const labels = layers.find((l) => l.type === 'symbol' && !ours(l))
  // bottom → top within each band: lower panel rows first; inside a row, today's relative order (radar under the slicks)
  const byPanel = (list) => list.map((l, i) => [l, i]).sort(([a, i], [b, j]) => group(b.id) - group(a.id)
    || (a.id === 'slick-radar' ? -1 : b.id === 'slick-radar' ? 1 : i - j)).map(([l]) => l.id)
  const area = byPanel(layers.filter((l) => !isSelectionLayer(l.id) && group(l.id) >= 0 && !isPointLayer(l)))
  const point = byPanel(layers.filter((l) => !isSelectionLayer(l.id) && group(l.id) >= 0 && isPointLayer(l)))
  const sel = layers.filter((l) => isSelectionLayer(l.id)).map((l) => l.id)
  const base = layers.filter((l) => !ours(l)).map((l) => l.id)
  const cut = labels ? base.indexOf(labels.id) : base.length
  const want = [...base.slice(0, cut), ...area, ...base.slice(cut), ...point, ...sel]
  if (want.join() === layers.map((l) => l.id).join()) return
  for (const id of area) map.moveLayer(id, labels?.id)
  for (const id of [...point, ...sel]) map.moveLayer(id)
}
const raiseTopLayers = applyPanelOrder
function srkwPopupHTML(p) {
  if (p.ag === 'dfo') return srkwDfoPopupHTML(p)
  const s = styles
  const row = (k, v) => (v == null || v === '' ? '' : `<div class="${s.popupRow}"><span class="${s.popupK}">${k}</span><span class="${s.popupV}">${escapeHtml(v)}</span></div>`)
  const year = String(p.PUBDATE || '').slice(-4)
  const rule = SRKW_RULES[year]
  const day = (d) => { const [m, dd, y] = String(d || '').split('/'); return y ? new Date(Date.UTC(+y, +m - 1, +dd)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : null }
  return (
    `<div class="${s.popup}">` +
    `<div class="${s.popupHead}">Critical habitat (Endangered Species Act)</div>` +
    `<div class="${s.popupTitle}">${escapeHtml(p.UNIT || 'Critical habitat area')}</div>` +
    `<div class="${s.popupMeta}">Southern Resident killer whales · ${escapeHtml(p.LISTSTATUS || '')}${p.CHSTATUS ? ` · ${escapeHtml(p.CHSTATUS.toLowerCase())} designation` : ''}</div>` +
    (rule || p.PUBDATE ? `<div class="${s.popupRow}"><span class="${s.popupK}">Designated</span><span class="${s.popupV}">${escapeHtml(day(p.PUBDATE) || '')}${rule ? `, <a href="${rule[1]}" target="_blank" rel="noopener noreferrer">${rule[0]}</a>` : ''}</span></div>` : '') +
    row('In effect', day(p.EFFECTDATE)) +
    row('Area', p.AREASqKm != null ? `${fmtN(Math.round(p.AREASqKm))} km²` : null) +
    row('Depths', p.NOTES) +
    `<div class="${s.popupMeta}"><a href="${SRKW.sourceUrl}" target="_blank" rel="noopener noreferrer">About this critical habitat</a> · <a href="${SRKW.cfrUrl}" target="_blank" rel="noopener noreferrer">Legal description (50 CFR 226.206)</a></div>` +
    `<div class="${s.popupNote}">Data: <a href="${SRKW.dataUrl}" target="_blank" rel="noopener noreferrer">${SRKW.sourceName}</a> (record ${escapeHtml(String(p.ID ?? '?'))}, data as of ${fmtIsoDay(trackSource.srkw.noaaAsOf)}), US government work.</div>` +
    `</div>`
  )
}
// ─── Oil slicks (SkyTruth Cerulean; Josh 2026-10-14) ─────────────────────────
// Live tiles from SkyTruth's API through /api/cerulean, which applies SkyTruth's own "credible" rule (lib/ships/cerulean.js),
// for the same months as the tracks and dark vessels. Alarm red (Josh 2026-10-14: oil slicks are bad), deeper the
// stronger the slick's best source match, and always the top layer of the map (above labels and every other layer); a dot
// per slick when zoomed out (most slicks are a few km² and vanish below z7). Click → the ranked likely sources; a ship
// opens its card. Every slick and source links to its page on Cerulean.
const SLICK_ICON = '<path d="M12 3c3 4 6 7.4 6 10.8a6 6 0 0 1-12 0C6 10.4 9 7 12 3z"/><path d="M3 21c2-1 4-1 6 0s4 1 6 0 4-1 6 0"/>'
const SLICKS = {
  id: 'slicks', name: 'Oil slicks', sub: 'seen by satellite radar, with likely sources', hue: '#ff1a1a', iconSvg: SLICK_ICON,
  sourceName: 'SkyTruth Cerulean', sourceUrl: CERULEAN_APP,
}
// "Narrow to" chips: [url code, label, what the slick must carry]. Picking several shows slicks with any of them.
const SLICK_KINDS = [
  ['v', 'Ships', ['has', 'source_type_1_ids']],
  ['i', 'Infrastructure', ['has', 'source_type_2_ids']],
  ['d', 'Unidentified vessels', ['has', 'source_type_3_ids']],
  ['r', 'Reviewed by SkyTruth', ['has', 'hitl_cls']],
]
// SkyTruth reviewers' "not oil" labels (public.cls: Not oil, Land, Sea ice, Artefact) are never drawn, whatever the model said.
const SLICK_NOT_OIL = ['!', ['in', ['coalesce', ['get', 'hitl_cls'], 0], ['literal', [1, 10, 11, 12]]]]
const slickFilter = (kinds) => {
  const picked = SLICK_KINDS.filter(([k]) => kinds.includes(k)).map(([, , f]) => f)
  return picked.length ? ['all', SLICK_NOT_OIL, ['any', ...picked]] : SLICK_NOT_OIL
}
const slickTileUrl = (from, to, pts) => `${TILES_BASE}/api/cerulean?op=tile&from=${from}&to=${to}${pts ? '&g=c' : ''}&z={z}&x={x}&y={y}`
const SLICK_SCORE = ['coalesce', ['get', 'max_source_collated_score'], 0]
const SLICK_FILL = '#ff1a1a'
const SLICK_FILL_OPACITY = ['interpolate', ['linear'], SLICK_SCORE, 0, 0.55, 0.5, 0.72, 1.5, 0.9]
const SLICK_LAYERS = ['slick-fill', 'slick-line', 'slick-dot']
const keepSlicksOnTop = (map) => applyPanelOrder(map) // slicks follow the panel order too (Josh 2026-11-06)
// Slick focus layers (SlickCard.jsx holds the card): the shown ship's track, where it was at the image time, its closest
// approach, the "within" ring around the slick, and the radar image. All under the slick layers (slicks stay on top).
const FOCUS_SRC = 'slick-focus', FOCUS_RADAR = 'slick-radar'
const FOCUS_LAYERS = ['slick-focus-ring', 'slick-focus-casing', 'slick-focus-line', 'slick-focus-est', 'slick-focus-dir', 'slick-focus-pt', 'slick-focus-label']
// ─── Offshore facilities (official registers only; Josh 2026-10-15) ───
// Oil and gas platforms and wind farms from EMODnet (Europe), the US Wind Turbine Database (US offshore turbines) and BOEM
// (US Outer Continental Shelf), baked by scripts/ships/bake-offshore/ into one PMTiles file (/api/ship-tracks?r=offshore).
const OFFSHORE_ICON = '<path d="M5 21h14"/><path d="M8 21V11h8v10"/><path d="M12 11V4"/><path d="M9 7h6"/><path d="M6 11l2-3h8l2 3"/>'
const OFFSHORE = {
  id: 'offshore', name: 'Offshore facilities', sub: 'oil, gas and wind, from official registers', hue: '#fbbf24', iconSvg: OFFSHORE_ICON,
}
const OFF_PLATFORM = '#fbbf24', OFF_WIND = '#e5e7eb'
const offshoreTileUrl = `${TILES_BASE}/api/ship-tracks?r=offshore&v=${trackSource.offshore.version}${import.meta.env.DEV ? '&dev=1' : ''}&z={z}&x={x}&y={y}`
const OFFSHORE_LAYERS = ['offshore-farm-fill', 'offshore-farm-line', 'offshore-pt']
// Each feature's own source: the register, what it is, its licence, and a link to the dataset.
export const OFFSHORE_SOURCES = {
  'emodnet-platforms': { name: 'EMODnet Human Activities, Oil and Gas, Offshore Installations', href: 'https://emodnet.ec.europa.eu/en/human-activities', licence: 'CC BY 4.0',
    credit: 'Downloaded from the EMODnet Portal; data originator Cogea Srl' },
  'emodnet-windfarms': { name: 'EMODnet Human Activities, Energy, Wind Farms', href: 'https://emodnet.ec.europa.eu/en/human-activities', licence: 'CC BY 4.0',
    credit: 'Downloaded from the EMODnet Portal; data originator CETMAR' },
  uswtdb: { name: 'U.S. Wind Turbine Database', href: 'https://energy.usgs.gov/uswtdb', licence: 'Public domain',
    credit: 'U.S. Geological Survey, American Clean Power Association and Lawrence Berkeley National Laboratory' },
  boem: { name: 'BOEM / BSEE platform structures', href: 'https://www.data.boem.gov/', licence: 'Public domain', credit: 'Bureau of Ocean Energy Management' },
}
const OFF_STATUS = { operating: 'Operating', construction: 'Under construction', planned: 'Planned or approved', removed: 'Removed or decommissioned', other: 'Other' }
// ─── Projects that would add vessel traffic (Friends of the San Juans' 2026 projections; Josh 2026-10-20, Lovel's request) ─────
// Numbered points at the terminal each project is at; Roberts Bank Terminal 2 also as an approximate outline traced from its
// Figure 2. Friends' data, so the Friends logo is on the popup and the legend line.
const PROJECT_HUE = '#a3e635'
const PROJECT_NUDGE = [13, -13] // up and right of the terminal badge it belongs to, so both stay clickable
function projectPopupHTML(pj, terminalName) {
  const s = styles
  const src = PROJECTS.source, out = PROJECTS.outlineSource
  return `<div class="${s.popup}">` +
    `<div class="${s.popupHead}" style="display:flex;align-items:center;gap:8px"><img src="${src.logo}" alt="Friends of the San Juans" style="height:20px;width:auto">Project ${pj.n} of ${PROJECTS.projects.length} that would add traffic</div>` +
    `<div class="${s.popupTitle}">${escapeHtml(pj.name)}</div>` +
    `<div class="${s.popupMeta}">${escapeHtml([pj.port, pj.cargo].filter(Boolean).join(' · '))}</div>` +
    `<div class="${s.popupRow}"><span class="${s.popupK}">Projected</span><span class="${s.popupV}">+${pj.transits.toLocaleString('en-US')} ocean-going transits a year</span></div>` +
    `<div class="${s.popupNote}">${escapeHtml(pj.summary)}</div>` +
    (pj.position?.basis === 'outline' ? `<div class="${s.popupNote}">Outline: approximate, traced from <a href="${out.url}" target="_blank" rel="noopener noreferrer">${escapeHtml(out.name)}</a>; ${escapeHtml(out.statedAreas)}.</div>`
      : pj.position?.note ? `<div class="${s.popupNote}">Shown at: ${escapeHtml(pj.position.note)}.</div>` : '') +
    (pj.terminalKey ? `<div class="${s.popupNote}"><button type="button" data-terminal class="${s.inlineLink}" style="color:#2563eb">Open the ${escapeHtml(terminalName || 'terminal')} card →</button></div>` : '') +
    `<div class="${s.popupNote}">Data: <a href="${src.url}" target="_blank" rel="noopener noreferrer">${escapeHtml(src.name)}</a>.</div></div>`
}
function offshorePopupHTML(p) {
  const s = styles
  const src = OFFSHORE_SOURCES[p.src] || {}
  const what = p.k === 'platform' ? 'Oil and gas platform' : p.k === 'turbine' ? 'Offshore wind turbine' : 'Offshore wind farm'
  const row = (k, v) => (v == null || v === '' ? '' : `<div class="${s.popupRow}"><span class="${s.popupK}">${k}</span><span class="${s.popupV}">${escapeHtml(v)}</span></div>`)
  return `<div class="${s.popup}">` +
    `<div class="${s.popupHead}">${what}</div>` +
    `<div class="${s.popupTitle}">${escapeHtml(p.name || 'Unnamed')}</div>` +
    `<div class="${s.popupMeta}">${escapeHtml([p.country, OFF_STATUS[p.status] && `${OFF_STATUS[p.status]}${p.statusRaw && p.statusRaw !== OFF_STATUS[p.status] ? ` (“${p.statusRaw}”)` : ''}`].filter(Boolean).join(' · '))}</div>` +
    row('Operator', p.operator) + row('Kind', p.what) + row('Produces', p.product) + row('Since', p.since) +
    row('Turbines', p.turbines) + row('Capacity', p.mw ? `${Number(p.mw) >= 10 ? Math.round(p.mw) : Number(p.mw).toFixed(1)} MW` : null) +
    row('Water depth', p.depth ? `${Math.round(p.depth)} m` : null) + row('Note', p.note) +
    `<div class="${s.popupNote}">Data: <a href="${src.href}" target="_blank" rel="noopener noreferrer">${escapeHtml(src.name || p.src)}</a>${p.sid ? ` (record ${escapeHtml(p.sid)})` : ''}. ${escapeHtml(src.credit || '')}. ${escapeHtml(src.licence || '')}.</div></div>`
}
// ─── Ports (World Port Index + Global Fishing Watch's named ports; Phase 3 step 3) ────────────────
// One GeoJSON of every port (/api/ships?op=portsLayer, cached a day), sized by WPI harbour size; bigger harbours show
// from further out. GFW-only ports (no WPI entry) are hollow rings. Click → the port card (PortCard.jsx).
const PORT_ICON = '<path d="M12 4v16"/><circle cx="12" cy="5" r="2"/><path d="M5 12H3a9 9 0 0 0 18 0h-2"/><path d="M8 9h8"/>'
const PORTS = {
  id: 'ports', name: 'Ports & terminals', sub: 'harbors, anchorages, refineries and their ships', hue: PORT_HUE, iconSvg: PORT_ICON,
  sourceName: 'World Port Index (NGA Pub 150)', sourceUrl: 'https://msi.nga.mil/Publications/WPI',
}
// [WPI size, min zoom, radius px]. 'X' = ports outside the World Port Index (GFW clusters, GeoNames marinas, DFO harbours,
// Climate TRACE-only): hollow rings from z11.5 only (Josh 2026-10-19: "way too many small ports showing at all zoom levels").
const PORT_TIERS = [['L', 0, 5.5], ['M', 3, 4.2], ['S', 5, 3.2], ['V', 7, 2.4], ['X', 11.5, 2.4]]
const SMALL_PORT_MINZOOM = 11.5
// Oil & gas facilities (Josh 2026-09-27): Climate TRACE's fossil-fuel-operations sources (refineries, oil & gas
// production and transport basins, coal mines), drawn by /inmotion's own facility overlay and card.
const FOSSIL = {
  id: 'fossil', name: 'Oil & gas facilities', sub: 'refineries, oil & gas sites · Climate TRACE', hue: '#f43f5e',
  iconSvg: '<path d="M3 21h18"></path><path d="M5 21V11l4 2.5V11l4 2.5V8l4 2.5V21"></path><path d="M17 8V4h2v6"></path>',
  sourceName: 'Climate TRACE Emissions Inventory', sourceUrl: TRACE_URL,
}
const FOSSIL_SECTORS = new Set(['fossil-fuel-operations'])
// AIS track kinds → EarthAtlas taxonomy groups (lib/ships/taxonomy.js), for the sub-kind chips under each.
const KIND_GROUPS = { cargo: ['cargo'], tanker: ['tanker'], passenger: ['passenger'], fishing: ['fishing'], tug: ['tug_tow', 'port_service'],
  pleasure: ['recreational'], other: ['government', 'port_service', 'research', 'offshore', 'naval', 'other'], unknown: [] }
const portLayerId = (t) => `ports-${t}`
// Terminal pins (Josh 2026-09-28, UI "A + C"): inside the Ports & terminals row, one badge per kind (src/ships/terminalIcons.js).
const TERMINAL_LAYER = 'terminals-icon'
const TERMINAL_SEL = 'terminals-sel'
const BUNKER_SRC = 'anchorage-bunker', BUNKER_LAYER = 'anchorage-bunker'
const TERMINAL_LABEL = 'terminals-label'
const PORT_LAYERS = [...PORT_TIERS.map(([t]) => portLayerId(t)), 'ports-label', 'ports-label-small', TERMINAL_LAYER, TERMINAL_SEL, TERMINAL_LABEL, ANCHORAGE_LABEL] // an anchorage's name opens its popup
// Ports and terminals: a marker under the click wins over tracks, dark cells, protected areas and facilities.
const portHit = (map, pt) => {
  // A port's name opens its card too (Josh 2026-10-19: clicking "Richardson" did nothing).
  const live = PORT_LAYERS.filter((l) => l !== TERMINAL_LABEL && l !== TERMINAL_SEL && map.getLayer(l) && map.getLayoutProperty(l, 'visibility') !== 'none')
  return live.length ? map.queryRenderedFeatures([[pt.x - 5, pt.y - 5], [pt.x + 5, pt.y + 5]], { layers: live }) : []
}
const terminalHit = (map, pt) => portHit(map, pt).filter((f) => f.layer.id === TERMINAL_LAYER)
function terminalPopupHTML(p, { months, summary, error }) {
  const s = styles
  const period = months.length === 1 ? fmtMonth(months[0]) : `${fmtMonth(months[0])} – ${fmtMonth(months[months.length - 1])}`
  const status = p.s && p.s !== 'operating' ? `<div class="${s.popupMeta}" style="color:#b91c1c">${escapeHtml(STATUS_WORDS[p.s] || p.s)}</div>` : ''
  let visits = `<div class="${s.popupMeta}">Counting visits…</div>`
  if (error) visits = `<div class="${s.popupMeta}">Couldn’t count visits right now.</div>`
  else if (summary) {
    // Terminal-card wiring only: counts are our own AIS calls (lib/ships/terminalCalls.js, Josh 2026-09-28).
    const c = summary.coverage, x = summary.summary
    const src = `<a href="${c.bake ? `/ships/source/${c.bake.recordId}` : 'https://hub.marinecadastre.gov/pages/vesseltraffic'}" target="_blank" rel="noopener noreferrer" title="Calls EarthAtlas counted from MarineCadastre AIS positions (CC0): stopped within ${summary.rule?.radiusM ?? 150} m of a berth (more for long berths) for ${summary.rule?.minMinutes ?? 15}+ minutes — click for the bake record">MarineCadastre AIS</a>`
    if (c.notCovered) visits = `<div class="${s.popupMeta}">Outside the area our AIS positions cover, so visits aren’t counted here (not zero). ${src}</div>`
    else if (!c.months.length) visits = `<div class="${s.popupMeta}">No AIS positions for ${period} yet (we have ${fmtMonth(c.aisFrom)} – ${fmtMonth(c.aisTo)}). ${src}</div>`
    else visits = `<div class="${s.popupRow}"><span class="${s.popupK}">Visits</span><span class="${s.popupV}">${fmtN(x.visits)} by ${fmtN(x.ships)} ship${x.ships === 1 ? '' : 's'}</span></div>` +
      `<div class="${s.popupMeta}">${period}, ships whose kind fits this terminal, stopped at a berth${c.months.length < c.of ? ` · ${c.months.length} of ${c.of} months have AIS so far` : ''}. ${src}</div>`
  }
  const op = summary?.terminal
  return `<div class="${s.popup}">` +
    `<div class="${s.popupHead}">Terminal · ${escapeHtml(kindWords(p.t))}</div>` +
    `<div class="${s.popupTitle}">${escapeHtml(p.n)}</div>` + status +
    (op?.operator ? `<div class="${s.popupMeta}">Run by <a href="${escapeHtml(op.operatorSourceUrl)}" target="_blank" rel="noopener noreferrer" title="Checked ${escapeHtml(op.operatorChecked)}">${escapeHtml(op.operator)}</a></div>` : '') +
    visits +
    `<button type="button" class="${s.popupShip}" data-open-terminal="${escapeHtml(p.k)}" style="margin-top:8px"><span class="${s.popupShipKind}">Open card</span>` +
    `<span class="${s.popupShipMeta}">Ships, emissions and sources</span></button></div>`
}
const fmtIsoDay = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' })
const monthStart = (ym) => `${ym}-01`
const monthAfter = (ym) => { const [y, m] = ym.split('-').map(Number); return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01` }

const OWN_SRC = 'shiptrk-own'
const OWN_LINE = 'shiptrk-own-line'
const OWN_CASING = 'shiptrk-own-casing'
// The one track that was clicked, drawn over the ship's other tracks that month (Josh, 2026-09-26:
// option 1). The rest of the month dims while it's set, so "this line" and "where the ship went" both read.
const OWN_HI = 'shiptrk-own-hi'
const OWN_HI_CASING = 'shiptrk-own-hi-casing'
const OWN_HI_WIDTH = ['interpolate', ['linear'], ['zoom'], 6, 2.4, 10, 3.4, 14, 4.6]
const OWN_HI_CASING_WIDTH = ['interpolate', ['linear'], ['zoom'], 6, 4.2, 10, 5.6, 14, 7.2]

/**
 * A track belongs to the picked ship only if its MMSI is one the ship held AND
 * it starts inside that MMSI's observed window (temporal identity,
 * src/ships/CLAUDE.md). An MMSI reused by another boat in another year never
 * lights up.
 */
const inOwnWindow = (f, periods) => periods.some(({ mmsi, from, to }) =>
  f.properties.mmsi === mmsi && (from == null || f.properties.t0 >= from) && (to == null || f.properties.t0 <= to))

// On-state derivations from a hue, as /inmotion: border .6, background .13, icon = hue.
function hueStyle(hex) {
  const n = parseInt(hex.slice(1), 16)
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255
  return { '--hue': hex, '--hue-border': `rgba(${r},${g},${b},0.6)`, '--hue-bg': `rgba(${r},${g},${b},0.13)` }
}
const Icon = ({ svg, size = 19 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: svg }} />
)

//   v   picked vessel (EarthAtlas uuid)     q  ship search text      k  kinds (comma list)
//   id  '0' = Ship identity layer off       tr '0' = tracks off      bm basemap    lat,lng,z camera
//   tm  track months: 'YYYY-MM' or 'YYYY-MM_YYYY-MM' (default: all)   tk  track kinds (comma list; default tanker, 'all' = every kind)
//   mp  '1' = Protected areas on (default off)   dk '1' = Dark vessels on (default off; '0' also read as off)
//   pt  '0' = Ports off (default on; '1' also read as on)      pc  open port card (our port id)      pm  its listed month 'YYYY-MM'      pf '1' = port card folded      pk  port card tab: 'ships' | 'emissions' | 'trade' (default traffic)
//   oy  'a' = the picked ship's tracks for all years (default: selected months only)
//   tl  open terminal card (terminal key, e.g. bc-westridge)   tf '1' = terminal card folded   tb  terminal card tab: 'emissions' | 'permits' | 'about' (default ships)
//   ct  ship card tab: 'history' | 'incidents' | 'ports' | 'emissions' | 'matches' (default overview)       cf  '1' = ship card folded
function readUrlState() {
  if (typeof window === 'undefined') return {}
  const sp = new URLSearchParams(window.location.search)
  const num = (k) => { const v = sp.get(k); const n = v == null || v === '' ? NaN : Number(v); return Number.isFinite(n) ? n : null }
  return {
    v: sp.get('v'), q: sp.get('q'), k: sp.get('k'), id: sp.get('id'), tr: sp.get('tr'), tm: sp.get('tm'), tk: sp.get('tk'), bm: sp.get('bm'),
    dk: sp.get('dk'), mp: sp.get('mp'), ch: sp.get('ch'), sl: sp.get('sl'), of: sp.get('of'), ofr: sp.get('ofr'), sk: sp.get('sk'), sd: sp.get('sd'), slk: sp.get('slk'), tc: sp.get('tc'), sc: sp.get('sc'), oy: sp.get('oy'), ct: sp.get('ct'), cf: sp.get('cf'), pt: sp.get('pt'), pc: sp.get('pc'), pm: sp.get('pm'), pf: sp.get('pf'), pk: sp.get('pk'),
    tl: sp.get('tl'), tf: sp.get('tf'), tb: sp.get('tb'), ts: sp.get('ts'), // ts = tracks of the ships that called at this terminal
    an: sp.get('an'), af: sp.get('af'), ab: sp.get('ab'), pj: sp.get('pj'), // pj '1' = projects that would add traffic
    ph: sp.get('ph'), // photos on the satellite map: best (default) | mapbox | usgs | s2-2024 | sjc-1932 …
    gh: sp.get('gh'), // DEV-ONLY prototype layer (GFW hourly lines), see GH_COLOR
    lat: num('lat'), lng: num('lng'), z: num('z'),
  }
}
function writeUrlQuery(qs) {
  if (typeof window === 'undefined') return
  const url = window.location.pathname + (qs ? '?' + qs : '') + window.location.hash
  if (url === window.location.pathname + window.location.search + window.location.hash) return
  window.history.replaceState(window.history.state, '', url)
}

/**
 * fitBounds padding that keeps a fit clear of what floats over the map: the left panel (or icon dock) and the ship
 * card, which hangs on the right under the search (2026-09-27: the old top-centre assumption squeezed a picked
 * ship's tracks into a thin strip and zoomed far out). Measured live, so it follows whatever is open; if the
 * overlays leave too little map, the padding shrinks rather than zooming out to nothing.
 */
function clearOfOverlays(map, isMobile) {
  const box = map.getContainer().getBoundingClientRect()
  if (isMobile) return { top: 70, bottom: 40, left: 30, right: 30 }
  const edge = (sel, side) => {
    const r = document.querySelector(sel)?.getBoundingClientRect()
    if (!r || !r.width || !r.height) return 0
    return side === 'left' ? r.right - box.left : box.right - r.left
  }
  let left = Math.max(30, edge('#ships-panel', 'left') + 24, edge('#ships-dock', 'left') + 24)
  let right = Math.max(30, edge('[aria-label="Ship card"], [aria-label="Terminal card"], [aria-label="Port card"], [aria-label="Oil slick card"]', 'right') + 24)
  const minMap = 240 // px of map the tracks must get
  if (box.width - left - right < minMap) { const k = Math.max(0, box.width - minMap) / (left + right); left *= k; right *= k }
  return { top: 80, bottom: 40, left: Math.round(left), right: Math.round(right) }
}

// A GFW hourly line whose ship isn't in our records (Josh 2026-10-02): show what the ship broadcast, labelled as such and
// linked to its source, instead of only "no identity record". Not stored as an identity (that's the planned lookup chain).
const GFW_KIND_LABEL = { PASSENGER: 'passenger vessel', CARGO: 'cargo vessel', TANKER: 'tanker', FISHING: 'fishing vessel', CARRIER: 'reefer / carrier',
  BUNKER: 'bunker vessel', SUPPORT: 'support vessel', SEISMIC_VESSEL: 'seismic vessel', GEAR: 'fishing gear' }
function broadcastNote(mmsi, when, line) {
  const bits = [line.flag && `flag ${line.flag}`, line.imo && `IMO ${line.imo}`, GFW_KIND_LABEL[line.vtype]].filter(Boolean)
  return (
    <>
      <b>{line.name}</b> (MMSI {mmsi}){bits.length ? `, ${bits.join(', ')}` : ''}: as broadcast by the ship (AIS), via{' '}
      <a className={styles.sourceLink} href="https://globalfishingwatch.org" target="_blank" rel="noopener noreferrer">Global Fishing Watch</a>, {when.slice(0, 10)}.
      {' '}Not yet in EarthAtlas&rsquo;s ship records, so there is no card for it.
      <ViewIn mmsi={mmsi} imo={line.imo} styles={styles} />
    </>
  )
}

export default function ShipsApp() {
  const containerRef = useRef(null)
  const mapRef = useRef(null)
  const [mapReady, setMapReady] = useState(false)
  const isMobile = useIsMobile()
  const initial = useMemo(() => readUrlState(), [])
  const [basemap, setBasemap] = useState(() => (BASEMAPS.some((b) => b.id === initial.bm) ? initial.bm : 'satellite'))
  // Photos on the satellite map (Josh 2026-10-18): ONE choice, and the map shows exactly that (components/basemap, shared by every site).
  const photos = useMapPhotos(mapRef, { mapReady, basemap, initialPhoto: initial.ph })
  const seafloor = useSeafloor(mapRef, { mapReady, photo: photos.photo })   // seafloor depth, shared by every site (lib/seafloor.js)
  const [mapView, setMapView] = useState(initial.lat != null && initial.lng != null && initial.z != null ? { lat: initial.lat, lng: initial.lng, zoom: initial.z } : null)
  const captureShareImage = () => (mapRef.current ? captureMapImage(mapRef.current) : Promise.resolve(null))

  // Navigation exactly like /inmotion: desktop dock ⇄ panel; phones pill ⇄ dock ⇄ drawer.
  const [panelOpen, setPanelOpen] = useState(true) // Josh 2026-09-26: open on every load; collapsible
  const [mobileView, setMobileView] = useState('dock')
  // Icons per dock row: 2, or up to 6 when the window is too short for the dock (shared panel kit).
  const dockRef = useRef(null)

  const [identityOn, setIdentityOn] = useState(initial.id !== '0')
  const [tracksOn, setTracksOn] = useState(initial.tr != null ? initial.tr !== '0' : !LIVE_MODE)   // the live view opens without past tracks
  const [darkOn, setDarkOn] = useState(initial.dk === '1') // default off (Josh, 2026-09-27); dk=1 on, dk=0 off
  const [mpaOn, setMpaOn] = useState(initial.mp === '1')
  const [srkwOn, setSrkwOn] = useState(initial.ch === '1')
  const [slicksOn, setSlicksOn] = useState(initial.sl === '1')
  const [offshoreOn, setOffshoreOn] = useState(initial.of === '1')
  const [projectsOn, setProjectsOn] = useState(initial.pj === '1')
  const [offRemoved, setOffRemoved] = useState(initial.ofr === '1') // removed / decommissioned facilities (5.8k in the Gulf alone) are off by default
  const [slickDist, setSlickDist] = useState(() => (NEAR_DISTS.includes(Number(initial.sd)) ? Number(initial.sd) : NEAR_DEFAULT))
  // Slick focus (Josh 2026-10-14): while a slick's popup is open, the map shows only the oil and the track Cerulean has
  // for one ship (the most likely source, or the one picked in the popup's list); every other ship track is hidden.
  const [slickId, setSlickId] = useState(/^\d{1,10}$/.test(initial.slk || '') ? initial.slk : null)
  const slickFocus = slickId
  const [slickData, setSlickData] = useState(null) // { near, detail, ships, place }
  const [slickErr, setSlickErr] = useState(false)
  const [slickShown, setSlickShown] = useState(null) // MMSI whose track is on the map
  const [slickRadar, setSlickRadar] = useState(false)
  const [slickFolded, setSlickFolded] = useState(false)
  const [slickKinds, setSlickKinds] = useState(() => String(initial.sk || '').split(',').filter((k) => SLICK_KINDS.some(([c]) => c === k)))
  const openShipRef = useRef(null) // the track click's ship opener, also used by the slick popup
  const fossilRef = useRef(null)       // TraceFacilitiesOverlay, made on first use
  const fossilCanvasRef = useRef(null)
  // A click on a drawn facility is the facility's; the other click handlers step aside.
  const facilityAt = (pt) => (fossilRef.current?.visible ? fossilRef.current.nearest(pt.x, pt.y, 14) : null)
  // What's here (Josh 2026-10-19): every clickable layer that is on registers a picker, (click) → the things of it under
  // the click, [{ label, kind, color, layer, ship?, open }]. One click handler (below) asks them all: one thing opens
  // straight away, two or more give a list to pick from. Only layers that are on register, so only they are listed.
  const pickersRef = useRef(new Map())
  const registerPicker = useCallback((key, fn) => {
    pickersRef.current.set(key, fn)
    return () => { if (pickersRef.current.get(key) === fn) pickersRef.current.delete(key) }
  }, [])
  const herePopupRef = useRef(null)
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady) return
    // Everything the pickers find under the pointer, each tagged with its picker's key
    const itemsAt = (e) => {
      // While the style is being swapped (a basemap change) getStyle() throws "Style is not done loading" and the
      // layers are off the map: nothing to hover or click until it is back.
      let drawn
      try { drawn = map.getStyle()?.layers || [] } catch { return [] }
      let items = []
      for (const [key, fn] of pickersRef.current) {
        try { items.push(...(fn(e) || []).map((it) => Object.assign(it, { pickedBy: key }))) } catch { /* one layer's hit test failing never blocks the rest */ }
      }
      // In the order the map draws them, topmost first (Josh 2026-10-19). layer null = the oil & gas canvas, drawn over the
      // map. Within one layer, the picker's own order. The same ship as a live arrow and as a track: listed once, the upper.
      const order = new Map(drawn.map((l, i) => [l.id, i]))
      const z = (it) => (it.layer == null ? Infinity : order.get(it.layer) ?? -1)
      items = items.map((it, i) => ({ it, i })).sort((a, b) => z(b.it) - z(a.it) || a.i - b.i).map((x) => x.it)
      const ships = new Set()
      return items.filter((it) => { if (it.ship == null) return true; if (ships.has(it.ship)) return false; ships.add(it.ship); return true })
    }
    // Mouseover (Josh 2026-11-09: every item on the map has one): what a click here would open, from the same pickers.
    // Slicks and live ships keep their own richer tips; nothing shows while the picked ship's own track readout does.
    const OWN_TIP_PICKERS = new Set(['slicks', 'live'])
    const OWN_TIP_LAYERS = ['live-ships-trail-pt', 'live-ships-trail', ...FOCUS_LAYERS]
    const offHover = installHoverTip(map, { at: (e) => {
      if (map.getContainer().classList.contains(styles.hoverCrosshair)) return null
      const own = OWN_TIP_LAYERS.filter((l) => map.getLayer(l))
      if (own.length && map.queryRenderedFeatures(e.point, { layers: own }).length) return null
      // a slick or live ship on any part of the stack shows its own tip: one card at a time
      const all = itemsAt(e)
      return all.length && !all.some((it) => OWN_TIP_PICKERS.has(it.pickedBy)) ? hoverHTML(all) : null
    } })
    // Slick focus marks (the candidate ship's track, closest pass, image-time position, ring): each feature carries its tip
    const offFocusHover = installHoverTip(map, { layers: FOCUS_LAYERS.filter((l) => l !== 'slick-focus-label'), html: (feats, ll) => {
      // the slick's own tip (5 px around the pointer) wins where the two meet: one card at a time
      const pt = map.project(ll), slk = SLICK_LAYERS.filter((l) => map.getLayer(l) && map.getLayoutProperty(l, 'visibility') !== 'none')
      if (slk.length && map.queryRenderedFeatures([[pt.x - 5, pt.y - 5], [pt.x + 5, pt.y + 5]], { layers: slk }).length) return null
      const tip = feats.find((f) => f.properties?.tip)?.properties.tip
      return tip ? `<div style="color:#111827;font-size:12px;line-height:1.45">${tip}</div>` : null
    } })
    const onClick = (e) => {
      const items = itemsAt(e)
      herePopupRef.current?.remove()
      if (!items.length) return
      if (items.length === 1) { items[0].open(); return }
      const popup = keepPopupOnMap(new mapboxgl.Popup({ offset: 8, maxWidth: '300px' }).setLngLat(e.lngLat).setHTML(herePopupHTML(items)).addTo(map))
      herePopupRef.current = popup
      const wire = () => popup.getElement()?.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => {
        popup.remove(); items[Number(b.dataset.pick)].open()
      }))
      wire()
      // Ship tracks named only by MMSI: our records' names (and Global Fishing Watch's), as the ships-near list does.
      const ask = items.filter((it) => it.lookup)
      if (!ask.length) return
      fetch(`/api/ships?op=lookup&items=${ask.map((it) => it.lookup).join(',')}`).then((r) => (r.ok ? r.json() : null)).then((d) => {
        if (!d?.ships || herePopupRef.current !== popup) return
        const byMmsi = Object.fromEntries(d.ships.map((x) => [String(x.mmsi), x]))
        for (const it of ask) {
          const x = byMmsi[String(it.ship)]
          if (x && (x.status === 'db' || x.status === 'gfw') && x.name) it.label = titleCase(x.name)
        }
        popup.setHTML(herePopupHTML(items)); wire()
      }).catch(() => {})
    }
    map.on('click', onClick)
    return () => { offHover(); offFocusHover(); map.off('click', onClick); herePopupRef.current?.remove() }
  }, [mapReady])
  // A picked ship's own tracks: just the selected months (default, Josh 2026-11-06) or every year we have.
  const [ownAllYears, setOwnAllYears] = useState(initial.oy === 'a')
  const [ownLoading, setOwnLoading] = useState(false)
  const [portsOn, setPortsOn] = useState(initial.pt !== '0') // default on (Josh, 2026-09-27); pt=0 off, pt=1 on
  // One row, not one per source (Josh 2026-09-27): Climate TRACE's refineries & oil/gas sites ride the Ports row.
  const fossilOn = portsOn
  const [portId, setPortId] = useState(/^\d{1,12}$/.test(initial.pc || '') ? initial.pc : null)
  const [portMonth, setPortMonth] = useState(/^\d{4}-\d{2}$/.test(initial.pm || '') ? initial.pm : null)
  const [portFolded, setPortFolded] = useState(initial.pf === '1')
  const [portTab, setPortTab] = useState(initial.pk || 'traffic') // port card tab (Option A)
  const [backToPort, setBackToPort] = useState(null) // { id, name, terminal? } when a ship was opened from a port or terminal card
  const [terminalKey, setTerminalKey] = useState(/^(wa|bc)-[a-z0-9-]{1,60}$/.test(initial.tl || '') ? initial.tl : null)
  const [terminalFolded, setTerminalFolded] = useState(initial.tf === '1')
  const [terminalTab, setTerminalTab] = useState(['emissions', 'permits', 'about'].includes(initial.tb) ? initial.tb : 'ships')
  const [terminalMonth, setTerminalMonth] = useState(null)
  // Anchorage card (Josh 2026-10-07, replaces the map popup): an = the anchorage's stable key "source_id|source_key".
  const [anchorageKey, setAnchorageKey] = useState(/^[a-z0-9-]{2,60}\|.{1,80}$/.test(initial.an || '') ? initial.an : null)
  const [anchorageFolded, setAnchorageFolded] = useState(initial.af === '1')
  const [anchorageTab, setAnchorageTab] = useState(['about', 'bunkering'].includes(initial.ab) ? initial.ab : 'ships')
  const [styleVersion, setStyleVersion] = useState(0) // bumps on every style.load so layers re-add after a basemap swap
  const [mmsiPeriods, setMmsiPeriods] = useState([])  // the picked ship's MMSIs with their observed windows (epoch s)
  const [trackNote, setTrackNote] = useState(null)    // transient message after a track click
  const [pickedTrack, setPickedTrack] = useState(null) // { mmsi, t0 } of a clicked line, or null
  const [stopFocus, setStopFocus] = useState(null)     // { t0s } the ship's tracks arriving at / leaving a stop opened from the Ports tab
  const stopMarkerRef = useRef(null)
  const [ownTracks, setOwnTracks] = useState([])      // the picked ship's complete tracks (from the per-MMSI pack)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [query, setQuery] = useState(initial.q || '')
  const [kinds, setKinds] = useState(() => (initial.k ? initial.k.split(',').filter(Boolean) : []))
  const [vesselId, setVesselId] = useState(initial.v || null)
  // Every newly opened ship card starts on the selected months (a shared oy=a link keeps All years on load only).
  const ownForRef = useRef(vesselId)
  useEffect(() => {
    if (ownForRef.current === vesselId) return
    ownForRef.current = vesselId
    setOwnAllYears(false)
  }, [vesselId])
  // The ship card reopens where the user left it: tab (ct) and folded (cf).
  const [cardTab, setCardTab] = useState(['history', 'incidents', 'ports', 'matches', 'emissions', 'slicks'].includes(initial.ct) ? initial.ct : 'overview')
  const [cardFolded, setCardFolded] = useState(initial.cf === '1')
  const [vesselName, setVesselName] = useState(null)
  const [vesselShape, setVesselShape] = useState(null)   // { group, cls, lengthM } for the hover icon (shipIcon.js)
  // Phones: the ship / port / terminal card and the ship search span the screen's width, so the icon dock would sit on
  // top of them (Josh 2026-09-30, shared link). While one is open the dock folds to its small button; it comes back
  // when they close, unless the user changed the view meanwhile.
  const cardUp = !!(vesselId || portId || terminalKey || anchorageKey || pickerOpen)
  const dockAutoFolded = useRef(false)
  useEffect(() => {
    if (!isMobile) return
    if (cardUp) setMobileView((v) => { if (v === 'dock') { dockAutoFolded.current = true; return 'pill' } return v })
    else if (dockAutoFolded.current) { dockAutoFolded.current = false; setMobileView((v) => (v === 'pill' ? 'dock' : v)) }
  }, [cardUp, isMobile])

  // ─── Map init (once) — globe + atmosphere, as /inmotion ───────────────────
  useEffect(() => {
    if (!MAPBOX_TOKEN || !containerRef.current || mapRef.current) return
    if (!ensureWebGLSupport(containerRef.current)) return
    mapboxgl.accessToken = MAPBOX_TOKEN
    const map = new mapboxgl.Map({
      container: containerRef.current,
      style: basemapStyleFor(basemap),
      ...(mapView ? { center: [mapView.lng, mapView.lat], zoom: mapView.zoom }
        // Desktop: a fixed z7 view (Josh 2026-10-08): terminals and ports show from z7, and fitting the box landed at z6.x,
        // where the Salish track tiles show a seam at a tile edge (-123.75°). Mobile still fits the box.
        : isMobile ? { bounds: DEFAULT_BOUNDS, fitBoundsOptions: { padding: 20 } } : { center: DEFAULT_CENTER, zoom: DEFAULT_ZOOM }),
      projection: 'globe',
    })
    mapRef.current = map
    if (import.meta.env.DEV) window.__shipsMap = map // dev-only QA handle (as /inmotion's __systemsMap)
    map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'top-right')
    map.on('moveend', () => { const c = map.getCenter(); setMapView({ lat: c.lat, lng: c.lng, zoom: map.getZoom() }) })
    // Every layer add/move/basemap swap → restack once in the panel's order (applyPanelOrder; no-op when already right).
    let orderRaf = 0
    map.on('styledata', () => { if (!orderRaf) orderRaf = setTimeout(() => { orderRaf = 0; applyPanelOrder(map) }, 0) })
    map.on('style.load', () => {
      map.setFog({ color: 'rgb(10, 14, 23)', 'high-color': 'rgb(20, 30, 60)', 'horizon-blend': 0.08, 'space-color': 'rgb(6, 8, 16)', 'star-intensity': 0.7 })
      setMapReady(true)
      setStyleVersion((n) => n + 1)
    })
    return () => { map.remove(); mapRef.current = null; setMapReady(false) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const appliedBasemapRef = useRef(basemap)
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady || appliedBasemapRef.current === basemap) return
    appliedBasemapRef.current = basemap
    map.setStyle(basemapStyleFor(basemap))
  }, [basemap, mapReady])

  useEffect(() => { document.title = 'Ships — the open record of every ship · EarthAtlas' }, [])

  // ─── Track layers (one source per selected month, stacked) ─────────────────
  // Months = the detailed Salish months plus every month the US-wide bake has published (its
  // Blob index grows as the backfill runs). The selection is kept as month names, so it survives
  // the list growing, and is capped at TRACK_MONTH_CAP months (each month is its own map source).
  // null until the index answers, so a linked month (tm=2019-07) isn't first drawn as the default
  // months and then swapped out.
  const [usMonths, setUsMonths] = useState(null)
  useEffect(() => {
    fetch(trackSource.us.index).then((r) => (r.ok ? r.json() : null))
      .then((idx) => {
        for (const [ym, e] of Object.entries(idx?.months || {})) if (e?.classes?.rules) usStamp[ym] = e.classes.rules.replace(/^.*-(cls\d+)$/, '$1')
        setUsMonths(Object.keys(idx?.months || {}))
      }).catch(() => setUsMonths([]))
  }, [])
  // Detailed Salish months: the Blob index NOAA months are added to as they're published (api op=salishindex; Part 1,
  // 2026-10-07), starting from the months written into trackSource.json so the first draw doesn't wait for it.
  const [salishMonths, setSalishMonths] = useState(trackSource.months || [])
  useEffect(() => {
    fetch('/api/ship-tracks?op=salishindex').then((r) => (r.ok ? r.json() : null))
      .then((idx) => { const ms = Object.keys(idx?.months || {}).sort(); if (ms.length) setSalishMonths((cur) => (cur.join() === ms.join() ? cur : ms)) })
      .catch(() => {})
  }, [])
  // GFW months (hourly lines where NOAA has no data): the dev API serves a local bake, else the Blob index.
  const [gfwMonths, setGfwMonths] = useState([])
  const gfwBuiltRef = useRef({}) // month → build time (tile URL cache key)
  useEffect(() => {
    fetch('/api/ship-tracks?op=gfwindex').then((r) => (r.ok ? r.json() : null))
      .then((idx) => {
        gfwBuiltRef.current = Object.fromEntries(Object.entries(idx?.months || {}).map(([m, v]) => [m, v?.built]))
        setGfwMonths(Object.keys(idx?.months || {}).sort())
      }).catch(() => setGfwMonths([]))
  }, [])
  // Recorded live-AIS months (api op=aisindex): the Salish box's minute tracks for months NOAA hasn't published.
  const [aisMonths, setAisMonths] = useState([])
  const aisInfoRef = useRef({}) // month → { built, first, through }
  useEffect(() => {
    fetch('/api/ship-tracks?op=aisindex').then((r) => (r.ok ? r.json() : null))
      .then((idx) => { aisInfoRef.current = idx?.months || {}; setAisMonths(Object.keys(idx?.months || {}).sort()) })
      .catch(() => setAisMonths([]))
  }, [])
  const allTrackMonths = useMemo(() => [...new Set([...salishMonths, ...(usMonths || []), ...gfwMonths, ...aisMonths])].sort(), [salishMonths, usMonths, gfwMonths, aisMonths])
  const dockCols = useDockColumns(dockRef, `${allTrackMonths.length > 0}-${isMobile}-${mobileView}-${panelOpen}`)
  const defaultSel = [salishMonths[Math.max(0, salishMonths.length - TRACK_MONTH_CAP)], salishMonths[salishMonths.length - 1]]
  const [trackSel, setTrackSel] = useState(() => {
    const [a, b] = (initial.tm || '').split('_')
    return a && /^\d{4}-\d{2}$/.test(a) ? [a, b && /^\d{4}-\d{2}$/.test(b) ? b : a].sort() : defaultSel
  })
  const trackRange = useMemo(() => {
    const ia = allTrackMonths.indexOf(trackSel[0]), ib = allTrackMonths.indexOf(trackSel[1])
    if (ia >= 0 && ib >= 0) return [ia, ib]
    const n = allTrackMonths.length
    return [Math.max(0, n - TRACK_MONTH_CAP), Math.max(0, n - 1)]
  }, [allTrackMonths, trackSel])
  const setTrackRange = useCallback(([ia, ib]) => {
    if (ib - ia + 1 > TRACK_MONTH_CAP) ia = ib - TRACK_MONTH_CAP + 1
    setTrackSel([allTrackMonths[ia], allTrackMonths[ib]])
  }, [allTrackMonths])
  // Opens on tankers (Josh 2026-09-28); tk=all = every kind, tk=a,b = those.
  const [trackKinds, setTrackKinds] = useState(() => (initial.tk == null ? DEFAULT_TRACK_KINDS
    : initial.tk === 'all' ? [] : initial.tk.split(',').filter(Boolean)))
  // Sub-kinds (Josh 2026-09-27): EarthAtlas's own classification (registries, Commons, Coast Guard sub-types), e.g.
  // oil tanker / ferry / trawler. Picking any filters the tracks to those ships' MMSIs (api op=classMmsis).
  const [trackClasses, setTrackClasses] = useState(() => (initial.tc ? initial.tc.split(',').filter(Boolean) : []))
  const [classTally, setClassTally] = useState(null)
  const [classMmsis, setClassMmsis] = useState(null) // { key, mmsis }
  // Scrubber-fitted only (sc=1): ships with an IMO GISIS scrubber notification OR on a MEP Alliance list (accepted links only;
  // api op=scrubberMmsis, lib/ships/scrubberFilter.js). Combines with the kinds above (both must hold).
  const [scrubOnly, setScrubOnly] = useState(() => initial.sc === '1')
  const [scrubMmsis, setScrubMmsis] = useState(null) // { vessels, mmsis, vesselOf, by }
  // "Show these ships' tracks" on a terminal card (Lovel 2026-10-15): only the ships whose calls the card counts, by MMSI.
  // mmsis stays null until the card has loaded (a shared ?ts= link restores it once the card opens).
  const [termShips, setTermShips] = useState(() => (initial.ts && initial.ts === initial.tl ? { key: initial.ts, name: null, mmsis: null } : null))
  // The chip's number is a filter preview (Josh 2026-09-30): the scrubber-fitted ships among the track lines on screen now,
  // counted as ships (vesselOf), so switching the filter on leaves exactly that many ships' lines. Loaded with the tracks.
  // In-view counts for every filter chip: { scrub, cls: { class: n }, selected } (ships, not lines), read from the
  // unfiltered ghost track layers so an unpicked chip can say what picking it would draw.
  const [inView, setInView] = useState(null)
  useEffect(() => {
    if (!(scrubOnly || tracksOn) || scrubMmsis) return
    let dead = false
    fetch('/api/ships?op=scrubberMmsis').then((r) => (r.ok ? r.json() : null)).then((d) => { if (!dead && d) setScrubMmsis(d) }).catch(() => {})
    return () => { dead = true }
  }, [scrubOnly, tracksOn, scrubMmsis])
  // Outside the Salish detail area the US tiles carry MMSIs only from z9 (lines merged per kind below that).
  const zoomedOutForKinds = (trackClasses.length > 0 || scrubOnly || !!termShips?.mmsis) && (mapView?.zoom ?? 0) < SALISH_Z && !(mapView && (mapView.zoom ?? 0) >= KIND_HANDOVER_Z
    && mapView.lng >= trackSource.bbox[0] && mapView.lng <= trackSource.bbox[2] && mapView.lat >= trackSource.bbox[1] && mapView.lat <= trackSource.bbox[3])
  useEffect(() => {
    fetch('/api/ships?op=classes').then((r) => (r.ok ? r.json() : null)).then((d) => d && setClassTally(d.classes)).catch(() => {})
  }, [])
  useEffect(() => {
    if (!trackClasses.length) { setClassMmsis(null); return }
    const key = trackClasses.join(',')
    let dead = false
    fetch(`/api/ships?op=classMmsis&classes=${encodeURIComponent(key)}`).then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (!dead && d) setClassMmsis({ key, mmsis: d.mmsis, vessels: d.vessels }) }).catch(() => {})
    return () => { dead = true }
  }, [trackClasses])
  const trackMonths = useMemo(() => allTrackMonths.slice(trackRange[0], trackRange[1] + 1), [allTrackMonths, trackRange])
  // "Narrow to" classes: zoomed-out US lines carry the class in months rebuilt with classes (usStamp, add_classes.py), so
  // the "whole group" caveat holds only when a picked month's US tiles predate that (Josh 2026-10-09: the note was stale).
  const classesZoomedOut = trackClasses.length > 0 && zoomedOutForKinds && trackMonths.some((m) => (usMonths || []).includes(m) && !usStamp[m])
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady || !tracksOn) { setInView(null); return }
    // The same rule as the track layers' kindFilter (track effect below), per feature: scrubber-fitted needs an MMSI on
    // the list AND the picked classes (if any) AND the picked groups; picked classes alone decide lines with an MMSI;
    // otherwise the picked groups.
    const scrubV = (m) => scrubMmsis?.vesselOf[m]
    const groupOk = (p) => !trackKinds.length || trackKinds.includes(p.kind)
    const drawnBy = (pfx) => {
      const layers = map.getStyle().layers.filter((l) => l.id.startsWith(pfx) && map.getLayoutProperty(l.id, 'visibility') !== 'none').map((l) => l.id)
      return layers.length ? map.queryRenderedFeatures({ layers }).map((f) => f.properties) : null
    }
    // Scrubber-fitted: counted here (the scrubber list is public, op=scrubberMmsis); GHOST_S already holds exactly the lines
    // the filter would draw. "Narrow to" classes: the on-screen MMSIs go to the server, which answers with counts only.
    let ctl = null, lastKey = ''
    const count = () => {
      // Zoomed out, the tiles merge lines per kind and carry no MMSIs (US and GFW below z9; the Salish detail tiles from
      // z5 inside their box), so nothing can be counted: show no numbers rather than a misleading 0 (Josh 2026-10-02).
      const z = map.getZoom(), c = map.getCenter(), bb = trackSource.bbox
      const inSalish = c.lng >= bb[0] && c.lng <= bb[2] && c.lat >= bb[1] && c.lat <= bb[3]
      // The Salish exception needs NOAA's detail tiles for EVERY picked month: GFW months (after NOAA's latest) have none, and
      // their zoomed-out tiles carry no MMSIs, so counting there said "0" over drawn cruise-ship lines (Josh 2026-10-07).
      const salishTiles = trackMonths.length > 0 && trackMonths.every((m) => salishMonths.includes(m))
      if (z < SALISH_Z && !(inSalish && salishTiles && z >= KIND_HANDOVER_Z)) { lastKey = ''; setInView({ scrub: null, cls: null, selected: null, uncountable: true }); return }
      setInView((v) => (v?.uncountable ? { ...v, uncountable: false } : v))
      const sFeats = scrubMmsis ? drawnBy(GHOST_S) : null
      const scrub = new Set()
      for (const p of sFeats || []) if (p.mmsi != null && groupOk(p)) scrub.add(scrubV(p.mmsi))
      setInView((v) => ({ ...(v || {}), scrub: sFeats ? scrub.size : scrubMmsis ? 0 : null }))
      if (!trackKinds.length) { setInView((v) => ({ ...(v || {}), cls: null, selected: null })); return }
      const cFeats = drawnBy(GHOST_C)
      const mmsis = [...new Set((cFeats || []).map((p) => p.mmsi).filter((m) => m != null))].sort((a, b) => a - b)
      const key = `${mmsis.length}:${mmsis[0]}:${mmsis[mmsis.length - 1]}:${trackClasses.join(',')}:${scrubOnly}`
      if (key === lastKey) return
      lastKey = key
      ctl?.abort(); ctl = new AbortController()
      fetch('/api/ships?op=classCounts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctl.signal,
        body: JSON.stringify({ mmsis: mmsis.slice(0, 20000), classes: trackClasses, scrub: scrubOnly }) })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => { if (d) setInView((v) => ({ ...(v || {}), cls: d.cls, selected: d.selected })) })
        .catch(() => {})
    }
    // Not 'idle': something on this map keeps repainting, so idle never fires. Recount once the view settles and as
    // track tiles arrive (debounced).
    let t = 0
    const soon = () => { clearTimeout(t); t = setTimeout(count, 250) }
    const onData = (e) => { if (e.sourceId?.startsWith('shiptrk')) soon() }
    soon()
    map.on('moveend', soon)
    map.on('sourcedata', onData)
    return () => { clearTimeout(t); ctl?.abort(); map.off('moveend', soon); map.off('sourcedata', onData) }
  }, [mapReady, styleVersion, tracksOn, scrubMmsis, scrubOnly, trackMonths, trackKinds, trackClasses, salishMonths])
  const addedMonthsRef = useRef(new Set())
  const nearPopupRef = useRef(null)
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady || usMonths === null) return
    // Mid style load (basemap swap, hot reload), addSource throws "Style is not
    // done loading" and would take the whole page down. Wait, then re-run.
    // Only the style JSON must be loaded to add layers. map.isStyleLoaded() also
    // waits for every tile, which on a moving globe can stay false indefinitely
    // (that hid all layers, 2026-09-25). So check the style itself.
    if (!map.style?._loaded) {
      const t = setTimeout(() => setStyleVersion((n) => n + 1), 200)
      return () => clearTimeout(t)
    }
    // Exactly /shiptraffic's rule (ShipTrafficApp.jsx): 0.7 / √(months drawn), floor 0.08.
    // Josh wants the lines identical to /shiptraffic; don't re-tune this.
    const opacity = Math.max(0.08, 0.7 / Math.sqrt(Math.max(1, trackMonths.length)))
    // Drop months no longer selected (a basemap swap already dropped everything).
    for (const ym of [...addedMonthsRef.current]) {
      if (trackMonths.includes(ym) && (map.getSource(usSrc(ym)) || map.getSource(gfwSrc(ym)) || map.getSource(aisSrc(ym)))) continue
      for (const l of [trkLine(ym), usLo(ym), usHi(ym), gfwObs(ym), gfwEst(ym), aisLine(ym)].flatMap((id) => [GHOST_S + id, GHOST_C + id, id])) if (map.getLayer(l)) map.removeLayer(l)
      for (const src of [trkSrc(ym), usSrc(ym), gfwSrc(ym), aisSrc(ym)]) removeSourceSafe(map, src)
      addedMonthsRef.current.delete(ym)
    }
    const byClass = trackClasses.length && classMmsis?.key === trackClasses.join(',')
    const groupFilter = trackKinds.length ? ['in', ['get', 'kind'], ['literal', trackKinds]] : null
    // Exact kinds filter by MMSI. Lines without an MMSI (US tiles below z9 merge lines per broad kind, i.e. outside the
    // Salish detail area when zoomed out) show the picked group instead (Josh 2026-09-27: OK for now).
    const byScrub = scrubOnly && scrubMmsis
    const scrubIn = byScrub ? ['in', ['get', 'mmsi'], ['literal', scrubMmsis.mmsis.length ? scrubMmsis.mmsis : [-1]]] : null
    // Scrubber-fitted: a line without an MMSI can't be checked, so it is hidden (unlike the kind fallback above).
    const kindFilter0 = byScrub
      ? ['case', ['has', 'mmsi'], ['all', scrubIn, byClass ? ['in', ['get', 'mmsi'], ['literal', classMmsis.mmsis.length ? classMmsis.mmsis : [-1]]] : true, groupFilter || true], false]
      : byClass
      // Zoomed-out GFW lines carry no MMSI but our class (bake-gfw, cls): filter them by it; one without a known class is
      // hidden under a "Narrow to" pick rather than shown as its whole group (2026-10-02 QA: ferries under Cruise ship).
      // US-wide months rebuilt with classes (bake-us/add_classes.py, cv: 1) filter the same way (Josh 2026-10-08).
      ? ['case', ['has', 'mmsi'], ['in', ['get', 'mmsi'], ['literal', classMmsis.mmsis.length ? classMmsis.mmsis : [-1]]],
        ['any', ['==', ['get', 'src'], 'gfw'], ['has', 'cv']], ['in', ['coalesce', ['get', 'cls'], ''], ['literal', trackClasses]],
        groupFilter || true]
      : groupFilter
    // A terminal's ships: lines without an MMSI can't be checked, so they are hidden (as with Scrubber-fitted).
    const termIn = termShips?.mmsis ? ['in', ['get', 'mmsi'], ['literal', termShips.mmsis.length ? termShips.mmsis : [-1]]] : null
    const withTerm = (f) => (termIn ? ['all', ['has', 'mmsi'], termIn, f || true] : f)
    const kindFilter = withTerm(kindFilter0)
    // From z5 the detailed Salish tiles draw inside the box; US-wide lines lying ENTIRELY inside it are dropped. Lines
    // that cross the box edge still draw whole (a map filter can't cut a line), so they overlap inside the box until
    // the Salish rebake moves the edge out to sea (hiding them left a gap off Cape Flattery, 2026-09-28).
    const outsideSalish = ['!', ['within', SALISH_BOX]]
    const usHiFilter = kindFilter ? ['all', kindFilter, outsideSalish] : outsideSalish
    // Tracks go under the basemap's labels (place names stay readable), as on /shiptraffic.
    const labelsId = map.getStyle().layers.find((l) => l.type === 'symbol')?.id
    for (const ym of trackMonths) {
      if (gfwMonths.includes(ym) && !map.getSource(gfwSrc(ym))) {
        addedMonthsRef.current.add(ym)
        map.addSource(gfwSrc(ym), { type: 'vector', tiles: [gfwTrackTileUrl(ym, gfwBuiltRef.current[ym])], minzoom: trackSource.gfw.minzoom, maxzoom: trackSource.gfw.maxzoom,
          attribution: GFW_TRACK_ATTRIBUTION })
        map.addLayer({ id: gfwObs(ym), type: 'line', source: gfwSrc(ym), 'source-layer': trackSource.gfw.sourceLayer, filter: ['!=', ['get', 'est'], 1],
          layout: { 'line-join': 'round' }, paint: { 'line-color': TRACK_COLOR, 'line-width': TRACK_WIDTH, 'line-blur': 0.6, 'line-opacity': opacity } }, labelsId)
        map.addLayer({ id: gfwEst(ym), type: 'line', source: gfwSrc(ym), 'source-layer': trackSource.gfw.sourceLayer, filter: ['==', ['get', 'est'], 1],
          paint: { 'line-color': TRACK_COLOR, 'line-width': TRACK_WIDTH, 'line-opacity': opacity * 0.65, 'line-dasharray': [2, 2] } }, labelsId)
      }
      for (const [l, estimated] of [[gfwObs(ym), false], [gfwEst(ym), true]]) {
        if (!map.getLayer(l)) continue
        map.setLayoutProperty(l, 'visibility', tracksOn && !slickFocus ? 'visible' : 'none')
        map.setPaintProperty(l, 'line-opacity', estimated ? opacity * 0.65 : opacity)
        map.setFilter(l, ['all', estimated ? ['==', ['get', 'est'], 1] : ['!=', ['get', 'est'], 1], kindFilter || true])
      }
      // Recorded live AIS in the Salish box (months NOAA hasn't published), from z5 like the NOAA Salish tracks.
      if (aisMonths.includes(ym) && !salishMonths.includes(ym)) {
        if (!map.getSource(aisSrc(ym))) {
          addedMonthsRef.current.add(ym)
          map.addSource(aisSrc(ym), { type: 'vector', tiles: [aisTileUrl(ym, aisInfoRef.current[ym]?.built)], minzoom: 5, maxzoom: 10,
            bounds: trackSource.bbox, attribution: AIS_TRACK_ATTRIBUTION })
          map.addLayer({ id: aisLine(ym), type: 'line', source: aisSrc(ym), 'source-layer': trackSource.sourceLayer, minzoom: KIND_HANDOVER_Z,
            layout: { 'line-join': 'round' }, paint: { 'line-color': TRACK_COLOR, 'line-width': TRACK_WIDTH, 'line-blur': 0.6, 'line-opacity': opacity } }, labelsId)
        }
        map.setLayoutProperty(aisLine(ym), 'visibility', tracksOn && !slickFocus ? 'visible' : 'none')
        map.setPaintProperty(aisLine(ym), 'line-opacity', opacity)
        map.setFilter(aisLine(ym), kindFilter)
      }
      // Months with no US-wide bake (GFW-only months after NOAA's latest) get no US source.
      if (!(usMonths || []).includes(ym) && !salishMonths.includes(ym)) continue
      if (!map.getSource(usSrc(ym))) {
        addedMonthsRef.current.add(ym)
        const paint = { 'line-color': TRACK_COLOR, 'line-width': TRACK_WIDTH, 'line-blur': 0.6, 'line-opacity': opacity }
        map.addSource(usSrc(ym), { type: 'vector', tiles: [usTileUrl(ym)], minzoom: trackSource.us.minzoom, maxzoom: trackSource.us.maxzoom,
          attribution: 'Ship tracks: MarineCadastre AIS (NOAA / BOEM / USCG)' })
        // Months with detailed Salish tracks hand over at SALISH_Z; older months are US-wide only.
        const salish = salishMonths.includes(ym)
        map.addLayer({ id: usLo(ym), type: 'line', source: usSrc(ym), 'source-layer': trackSource.us.sourceLayer,
          ...(salish ? { maxzoom: SALISH_Z } : {}), layout: { 'line-join': 'round' }, paint }, labelsId)
        if (salish) {
          map.addLayer({ id: usHi(ym), type: 'line', source: usSrc(ym), 'source-layer': trackSource.us.sourceLayer, minzoom: SALISH_Z,
            layout: { 'line-join': 'round' }, paint }, labelsId)
          map.addSource(trkSrc(ym), { type: 'vector', tiles: [trackTileUrl(ym)], minzoom: 5, maxzoom: 10,
            bounds: trackSource.bbox, attribution: 'Ship tracks: MarineCadastre AIS (NOAA / BOEM / USCG)' })
          map.addLayer({ id: trkLine(ym), type: 'line', source: trkSrc(ym), 'source-layer': trackSource.sourceLayer, minzoom: SALISH_Z,
            layout: { 'line-join': 'round' }, paint }, labelsId)
        }
      }
      for (const l of [usLo(ym), usHi(ym), trkLine(ym)]) {
        if (!map.getLayer(l)) continue
        map.setLayoutProperty(l, 'visibility', tracksOn && !slickFocus ? 'visible' : 'none')
        map.setPaintProperty(l, 'line-opacity', opacity)
      }
      if (map.getLayer(trkLine(ym))) map.setFilter(trkLine(ym), kindFilter)
      if (map.getLayer(usLo(ym))) map.setFilter(usLo(ym), kindFilter)
      if (map.getLayer(usHi(ym))) map.setFilter(usHi(ym), usHiFilter)
      // Exact kinds (Josh 2026-09-27): the Salish detail tiles keep every line's MMSI from z5, so hand over there at
      // z5 instead of z9 and the picked ships show at regional zoom; the US tiles still draw outside the Salish box.
      if (map.getLayer(trkLine(ym))) {
        const hand = KIND_HANDOVER_Z // detailed Salish tiles from z5 (they carry every line from there)
        map.setLayerZoomRange(trkLine(ym), hand, 24)
        map.setLayerZoomRange(usLo(ym), 0, hand)
        if (map.getLayer(usHi(ym))) map.setLayerZoomRange(usHi(ym), hand, 24)
      }
    }
    // Filter-chip count copies (GHOST_S / GHOST_C above); their filters mirror kindFilter's rules.
    const scrubAny = scrubMmsis ? ['in', ['get', 'mmsi'], ['literal', scrubMmsis.mmsis.length ? scrubMmsis.mmsis : [-1]]] : null
    const ghostS0 = scrubAny && ['all', scrubAny, byClass ? ['in', ['get', 'mmsi'], ['literal', classMmsis.mmsis.length ? classMmsis.mmsis : [-1]]] : true, groupFilter || true]
    const ghostC0 = trackKinds.length ? ['all', ['has', 'mmsi'], byScrub ? scrubAny : true] : null
    const ghostS = ghostS0 && withTerm(ghostS0), ghostC = ghostC0 && withTerm(ghostC0)
    // Source, source-layer and zoom range from the style JSON (map.getLayer() is a runtime object without 'source-layer';
    // reading it there left the copies with none, and Mapbox refused them).
    const styleLayer = Object.fromEntries(map.getStyle().layers.map((l) => [l.id, l]))
    for (const ym of trackMonths) {
      for (const [id, structural] of [[gfwObs(ym), ['!=', ['get', 'est'], 1]], [gfwEst(ym), ['==', ['get', 'est'], 1]],
        [usLo(ym), null], [usHi(ym), outsideSalish], [trkLine(ym), null], [aisLine(ym), null]]) {
        const l = styleLayer[id]
        if (!l) continue
        for (const [pfx, chips] of [[GHOST_S, ghostS], [GHOST_C, ghostC]]) {
          const g = pfx + id
          if (!map.getLayer(g)) {
            map.addLayer({ id: g, type: 'line', source: l.source, 'source-layer': l['source-layer'],
              paint: { 'line-width': TRACK_WIDTH, 'line-opacity': 0 } }, labelsId)
          }
          map.setFilter(g, chips ? (structural ? ['all', structural, chips] : chips) : false)
          map.setLayerZoomRange(g, l.minzoom ?? 0, l.maxzoom ?? 24)
          map.setLayoutProperty(g, 'visibility', tracksOn && chips && !slickFocus ? 'visible' : 'none')
        }
      }
    }
    if (!map.getSource(OWN_SRC)) {
      map.addSource(OWN_SRC, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      map.addLayer({ id: OWN_CASING, type: 'line', source: OWN_SRC, layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#0a0e17', 'line-width': OWN_CASING_WIDTH, 'line-opacity': 0.85 } }, labelsId)
      map.addLayer({ id: OWN_LINE, type: 'line', source: OWN_SRC, layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': OWN_COLOR, 'line-width': OWN_WIDTH, 'line-opacity': 1 } }, labelsId)
      map.addLayer({ id: OWN_HI_CASING, type: 'line', source: OWN_SRC, filter: ['==', ['get', 't0'], -1], layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#0a0e17', 'line-width': OWN_HI_CASING_WIDTH, 'line-opacity': 0.9 } }, labelsId)
      map.addLayer({ id: OWN_HI, type: 'line', source: OWN_SRC, filter: ['==', ['get', 't0'], -1], layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': OWN_COLOR, 'line-width': OWN_HI_WIDTH, 'line-opacity': 1 } }, labelsId)
    }
    // A picked ship's own (blue) tracks show even with the Ship tracks layer off (Josh, 2026-09-27).
    const ownVis = identityOn && vesselId && !slickFocus ? 'visible' : 'none'
    for (const l of [OWN_CASING, OWN_LINE, OWN_HI_CASING, OWN_HI]) map.setLayoutProperty(l, 'visibility', ownVis)
    const hi = pickedTrack ? ['all', ['==', ['get', 'mmsi'], pickedTrack.mmsi], ['==', ['get', 't0'], pickedTrack.t0]]
      : stopFocus?.t0s?.length ? ['in', ['get', 't0'], ['literal', stopFocus.t0s]] : ['==', ['get', 't0'], -1]
    const dim = !!(pickedTrack || stopFocus?.t0s?.length)
    map.setFilter(OWN_HI_CASING, hi); map.setFilter(OWN_HI, hi)
    map.setPaintProperty(OWN_LINE, 'line-opacity', dim ? 0.55 : 1)
    map.setPaintProperty(OWN_CASING, 'line-opacity', dim ? 0.5 : 0.85)
    // Keep the picked ship above month layers added later, and still under the labels.
    for (const l of [OWN_CASING, OWN_LINE, OWN_HI_CASING, OWN_HI]) if (map.getLayer(l)) map.moveLayer(l, labelsId)
  }, [mapReady, styleVersion, trackMonths, trackKinds, trackClasses, classMmsis, scrubOnly, scrubMmsis, termShips, tracksOn, identityOn, vesselId, usMonths, gfwMonths, salishMonths, aisMonths, pickedTrack, stopFocus, slickFocus])

  // Where NOAA's minute-by-minute positions stop (Lovel 2026-10-13): the Salish detail box's north and west edges, drawn
  // with the tracks. Beyond them lines come from hourly positions (Global Fishing Watch); the panel note says so.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady) return
    if (!map.getSource(NOAA_EDGE_SRC)) {
      const [w, s, e, n] = trackSource.bbox
      map.addSource(NOAA_EDGE_SRC, { type: 'geojson', data: { type: 'Feature', properties: {},
        geometry: { type: 'LineString', coordinates: [[w, s], [w, n], [e, n]] } } })
      map.addLayer({ id: NOAA_EDGE_LINE, type: 'line', source: NOAA_EDGE_SRC, minzoom: 5,
        paint: { 'line-color': '#e2e8f0', 'line-opacity': 0.7, 'line-width': 1.2, 'line-dasharray': [4, 3] } })
      map.addLayer({ id: NOAA_EDGE_LABEL, type: 'symbol', source: NOAA_EDGE_SRC, minzoom: 6,
        layout: { 'symbol-placement': 'line', 'symbol-spacing': 420, 'text-field': 'NOAA minute-by-minute positions end here',
          'text-size': 11, 'text-offset': [0, -0.8], 'text-keep-upright': true, 'text-font': ['DIN Pro Medium', 'Arial Unicode MS Regular'] },
        paint: { 'text-color': '#e2e8f0', 'text-halo-color': 'rgba(15,23,42,0.85)', 'text-halo-width': 1.4 } })
    }
    for (const l of [NOAA_EDGE_LINE, NOAA_EDGE_LABEL]) map.setLayoutProperty(l, 'visibility', tracksOn && !slickFocus ? 'visible' : 'none')
  }, [mapReady, styleVersion, tracksOn, slickFocus])

  // The picked ship's own tracks, for every MMSI it held: all years in one request per MMSI (the server reads
  // every month; api/ship-tracks op=all), or every selected month.
  useEffect(() => {
    if (!vesselId || !mmsiPeriods.length || (ownAllYears ? usMonths === null : !trackMonths.length)) { setOwnTracks([]); return }
    const ctl = new AbortController()
    const mmsis = [...new Set(mmsiPeriods.map((p) => p.mmsi))]
    const get = (url) => fetch(url, { signal: ctl.signal }).then((r) => (r.ok ? r.json() : { features: [] })).catch(() => ({ features: [] }))
    const done = (fcs) => { if (!ctl.signal.aborted) { setOwnTracks(fcs.flatMap((fc) => fc.features).filter((f) => inOwnWindow(f, mmsiPeriods))); setOwnLoading(false) } }
    setOwnLoading(true)
    if (ownAllYears) {
      // The key changes when a month is added to either bake, so the CDN copy is never stale.
      const key = `${trackSource.version}.${trackSource.us.rules}.${trackSource.gfw.rules}.${allTrackMonths.length}`
      Promise.all(mmsis.map((m) => get(`/api/ship-tracks?op=all&mmsi=${m}&v=${key}`))).then(done)
      return () => ctl.abort()
    }
    const [w, s, e, n] = trackSource.bbox
    const insideSalish = (f) => f.geometry.coordinates.every(([x, y]) => x >= w && x <= e && y >= s && y <= n)
    const salishM = new Set(salishMonths)
    Promise.all(trackMonths.flatMap((ym) => mmsis.flatMap((m) => [
      ...(salishM.has(ym) ? [get(`/api/ship-tracks?t=${ym}&mmsi=${m}&v=${trackSource.version}`)] : []),
      // US-wide pack: in Salish months only the tracks outside the box (the detailed pack covers inside).
      get(`/api/ship-tracks?r=us&t=${ym}&mmsi=${m}&v=${trackSource.us.rules}`)
        .then((fc) => ({ features: salishM.has(ym) ? fc.features.filter((f) => !insideSalish(f)) : fc.features })),
      ...(gfwMonths.includes(ym) ? [get(`/api/ship-tracks?r=gfw&t=${ym}&mmsi=${m}&v=${trackSource.gfw.rules}`)] : []),
      // Recorded live AIS (minute positions); where it covers a stretch, that ship's hourly GFW lines step aside (below).
      ...(aisMonths.includes(ym) && !salishM.has(ym) ? [get(`/api/ship-tracks?r=aism&t=${ym}&mmsi=${m}&b=${encodeURIComponent(aisInfoRef.current[ym]?.built || '')}`)] : []),
    ])))
      .then((fcs) => {
        const all = fcs.flatMap((fc) => fc.features)
        const ais = all.filter((f) => f.properties.src === 'ais')
        done([{ features: all.filter((f) => f.properties.src !== 'gfw' || !ais.some((a) => a.properties.mmsi === f.properties.mmsi
          && a.properties.t0 <= f.properties.t1 && a.properties.t1 >= f.properties.t0)) }])
      })
    return () => ctl.abort()
  }, [vesselId, mmsiPeriods, trackMonths, ownAllYears, usMonths, gfwMonths, salishMonths, aisMonths, allTrackMonths.length])
  const fitToOwnRef = useRef(false) // set when a ship is picked from search; a track click doesn't move the map
  useEffect(() => {
    const map = mapRef.current
    const src = map?.getSource(OWN_SRC)
    if (src) src.setData({ type: 'FeatureCollection', features: ownTracks })
    if (map && ownTracks.length && fitToOwnRef.current) {
      fitToOwnRef.current = false
      const b = new mapboxgl.LngLatBounds()
      for (const f of ownTracks) for (const c of f.geometry.coordinates) b.extend(c)
      map.fitBounds(b, { padding: clearOfOverlays(map, isMobile), maxZoom: 12, duration: 1200 })
    }
  }, [ownTracks, mapReady, styleVersion, isMobile])

  // Hover readout on the picked ship's own tracks (Josh 2026-10-02, after GFW's vessel view): a ship icon on the line,
  // pointing along it, with the time and speed there. GFW lines baked since 2026-10-02 carry the hour of each vertex
  // (pack 'ts'): exact time, and speed from one hourly position to the next. Otherwise (NOAA lines, older GFW months,
  // dashed estimated paths) the time is spread along the line from its start/end and marked ≈, with the line's average speed.
  const shipName = vesselName
  // Local time where the ship was (Josh 2026-10-02: not UTC). The time-zone lookup (offline, nautical zones at sea) loads on
  // the first hover only, so it costs the page nothing until then.
  const tzLookupRef = useRef(null)
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady || !vesselId || !ownTracks.length) return
    const el = document.createElement('div')
    el.className = styles.hoverShip
    // Inline, so no stylesheet can undo it: the icon sits right under the cursor, and if it took the pointer the map
    // would see the mouse "leave" and hide the readout at once (2026-10-02: it vanished as soon as it appeared).
    el.style.pointerEvents = 'none'
    // A top-down silhouette of this kind of ship, sized by its length (shipIcon.js), pointing up; the marker rotates it.
    const icon = shipIcon(vesselShape || {})
    el.innerHTML = icon.svg
    const marker = new mapboxgl.Marker({ element: el, rotationAlignment: 'map', pitchAlignment: 'map' })
    // Clear of the icon whatever its heading: half its length plus a little.
    const tip = new mapboxgl.Popup({ closeButton: false, closeOnClick: false, offset: Math.round(icon.h / 2) + 6, className: styles.hoverTip, maxWidth: '260px' })
    const R = 6371008.8, rad = Math.PI / 180
    const dist = (a, b) => { const dl = (b[1] - a[1]) * rad, dn = (b[0] - a[0]) * rad, x = Math.sin(dl / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dn / 2) ** 2; return 2 * R * Math.asin(Math.min(1, Math.sqrt(x))) }
    const bearing = (a, b) => { const y = Math.sin((b[0] - a[0]) * rad) * Math.cos(b[1] * rad), x = Math.cos(a[1] * rad) * Math.sin(b[1] * rad) - Math.sin(a[1] * rad) * Math.cos(b[1] * rad) * Math.cos((b[0] - a[0]) * rad); return (Math.atan2(y, x) / rad + 360) % 360 }
    const key = (p) => `${p.month}|${p.t0}|${p.t1}|${p.est ? 1 : 0}`
    const byKey = new Map(ownTracks.map((f) => [key(f.properties), f]))
    let shown = false
    const hide = () => { map.getContainer().classList.remove(styles.hoverCrosshair); if (shown) { marker.remove(); tip.remove(); shown = false } }
    const onMove = (e) => {
      if (map.getLayer(OWN_LINE) && map.getLayoutProperty(OWN_LINE, 'visibility') === 'none') { hide(); return } // hidden (slick focus)
      const hits = map.getLayer(OWN_LINE) ? map.queryRenderedFeatures([[e.point.x - 8, e.point.y - 8], [e.point.x + 8, e.point.y + 8]], { layers: [OWN_LINE] }) : []
      let best = null
      for (const h of hits) {
        const f = byKey.get(key(h.properties))
        if (!f) continue
        const c = f.geometry.coordinates
        for (let i = 0; i + 1 < c.length; i++) {
          const A = map.project(c[i]), B = map.project(c[i + 1])
          const dx = B.x - A.x, dy = B.y - A.y, L2 = dx * dx + dy * dy
          const u = L2 ? Math.max(0, Math.min(1, ((e.point.x - A.x) * dx + (e.point.y - A.y) * dy) / L2)) : 0
          const d2 = (A.x + u * dx - e.point.x) ** 2 + (A.y + u * dy - e.point.y) ** 2
          if (!best || d2 < best.d2) best = { d2, f, i, u }
        }
      }
      if (!best || best.d2 > 144) { hide(); return }
      const { f, i, u } = best, c = f.geometry.coordinates, p = f.properties
      const a = c[i], b = c[i + 1], pt = [a[0] + u * (b[0] - a[0]), a[1] + u * (b[1] - a[1])]
      let t, kn, exact = false
      if (Array.isArray(p.ts) && p.ts.length === c.length && !p.est) {
        exact = true
        t = p.ts[i] + u * (p.ts[i + 1] - p.ts[i])
        kn = p.ts[i + 1] > p.ts[i] ? dist(a, b) / (p.ts[i + 1] - p.ts[i]) * 1.943844 : null
      } else {
        const seg = c.slice(1).map((q, k) => dist(c[k], q)), total = seg.reduce((x, y) => x + y, 0)
        const along = seg.slice(0, i).reduce((x, y) => x + y, 0) + u * seg[i]
        t = p.t0 + (total ? along / total : 0) * (p.t1 - p.t0)
        kn = p.t1 > p.t0 ? total / (p.t1 - p.t0) * 1.943844 : null
      }
      const hdg = Math.round(bearing(a, b))
      marker.setLngLat(pt).setRotation(hdg)
      let when
      if (tzLookupRef.current) {
        let tz = 'UTC'
        try { tz = tzLookupRef.current(pt[1], pt[0]) } catch { /* keep UTC */ }
        when = new Date(t * 1000).toLocaleString('en-US', { timeZone: tz, month: 'short', day: 'numeric', year: 'numeric',
          hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })
      } else {
        when = new Date(t * 1000).toISOString().replace('T', ' ').slice(0, 16) + ' UTC'
        import('@photostructure/tz-lookup').then((m) => { tzLookupRef.current = m.default || m }).catch(() => {})
      }
      // The shared white popup card (src/index.css); this body supplies its own padding and dark text.
      tip.setLngLat(pt).setHTML(`<div style="padding:6px 10px;color:#111827;font-size:12px;line-height:1.45">`
        + `<b>${(shipName || '').replace(/[<>&]/g, '')}</b>`
        + `${vesselShape?.kindLabel ? `<br><span style="color:#4b5563">${vesselShape.kindLabel.replace(/[<>&]/g, '')}</span>` : ''}`
        + `<br>${exact ? '' : '≈ '}${when}<br>`
        + `${kn != null ? `${exact ? '' : 'avg '}${kn.toFixed(1)} kn · ` : ''}heading ${String(hdg).padStart(3, '0')}°`
        + `${p.est ? '<br><span style="color:#6b7280">estimated path (dashed)</span>' : ''}</div>`)
      // The ship icon replaces the cursor while it shows (Josh 2026-10-02: the hand covered it). A class with an !important
      // rule on the whole map: Mapbox and the other hover handlers set grab / pointer cursors on its parts.
      map.getContainer().classList.add(styles.hoverCrosshair)
      if (!shown) {
        marker.addTo(map); tip.addTo(map); shown = true
        const pe = tip.getElement(); if (pe) pe.style.pointerEvents = 'none'
      }
    }
    // Only when the pointer really leaves the map, not when it passes over the icon or label.
    const onOut = (e) => { const to = e.originalEvent?.relatedTarget; if (!to || !map.getContainer().contains(to)) hide() }
    map.on('mousemove', onMove)
    map.on('mouseout', onOut)
    return () => { map.off('mousemove', onMove); map.off('mouseout', onOut); hide() }
  }, [mapReady, vesselId, ownTracks, shipName, vesselShape])

  // ─── Worldwide GFW layers, driven by the same month grid as the tracks ─────
  const gfwRange = useMemo(() => (trackMonths.length && usMonths !== null
    ? { from: monthStart(trackMonths[0]), to: monthAfter(trackMonths[trackMonths.length - 1]) } : null), [trackMonths, usMonths])
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady || !gfwRange) return
    // Only the style JSON must be loaded to add layers. map.isStyleLoaded() also
    // waits for every tile, which on a moving globe can stay false indefinitely
    // (that hid all layers, 2026-09-25). So check the style itself.
    if (!map.style?._loaded) {
      const t = setTimeout(() => setStyleVersion((n) => n + 1), 200)
      return () => clearTimeout(t)
    }
    const labelsId = map.getStyle().layers.find((l) => l.type === 'symbol')?.id
    // Under our tracks (and the labels): the first track layer if present.
    const below = () => map.getStyle().layers.find((l) => l.id.startsWith('shiptrk'))?.id || labelsId
    // Ship presence was removed (Josh, 2026-09-26); only dark vessels remain.
    if (map.getLayer('gfw-presence-fill')) map.removeLayer('gfw-presence-fill')
    removeSourceSafe(map, 'gfw-presence')
    const src = 'gfw-dark', lyr = 'gfw-dark-fill'
    const url = gfwTileUrl('dark', gfwRange.from, gfwRange.to)
    const cur = map.getSource(src)
    // Swap the URL in place (the range changes as the US month list loads) instead of
    // re-creating the source; see removeSourceSafe.
    if (cur && cur.tiles?.[0] !== url) cur.setTiles([url])
    const paint = darkPaint(trackMonths.length)
    if (!map.getSource(src)) {
      map.addSource(src, { type: 'vector', tiles: [url], minzoom: 0, maxzoom: 12,
        attribution: '<a href="https://globalfishingwatch.org" target="_blank" rel="noopener">Powered by Global Fishing Watch.</a>' })
      map.addLayer({ id: lyr, type: 'fill', source: src, 'source-layer': 'main',
        paint: { ...paint, 'fill-antialias': false } }, below())
    }
    map.setLayoutProperty(lyr, 'visibility', darkOn ? 'visible' : 'none')
    map.setPaintProperty(lyr, 'fill-color', paint['fill-color'])
    map.setPaintProperty(lyr, 'fill-opacity', paint['fill-opacity'])
  }, [mapReady, styleVersion, gfwRange, darkOn, trackMonths.length])

  // Click a track → which ship held that MMSI when the track started → its card.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady || !trackMonths.length) return
    // Lines with an MMSI (Salish tracks, US-wide from z9) open their ship. Zoomed-out US tiles
    // merge lines per type (no MMSI), so a click there lists the ships that passed (op=near).
    const layers = trackMonths.flatMap((ym) => [trkLine(ym), usHi(ym), usLo(ym), gfwObs(ym), gfwEst(ym), aisLine(ym)])
    const hit = (pt) => {
      const live = layers.filter((l) => map.getLayer(l))
      if (!live.length) return []
      return map.queryRenderedFeatures([[pt.x - 4, pt.y - 4], [pt.x + 4, pt.y + 4]], { layers: live })
    }
    const onMove = (e) => { map.getCanvas().style.cursor = hit(e.point).length ? 'pointer' : '' }
    // line: the clicked line's own properties. GFW hourly lines carry the name, flag, IMO and GFW type that came with the
    // positions (what the ship's AIS broadcast, as GFW serves it), so an unidentified ship still gets its name shown.
    // slick: a SkyTruth slick id that lists this MMSI as a likely source (proof for op=save when there's no track).
    const openShip = async (mmsi, t0, month, line = null, slick = null) => {
      setPickedTrack(t0 ? { mmsi: Number(mmsi), t0: Number(t0) } : null)
      setStopFocus(null); stopMarkerRef.current?.remove()
      const when = new Date(t0 * 1000).toISOString()
      // fresh: the re-ask after a save bypasses the browser and edge caches, which may still hold the first "unresolved".
      // A position under 30 days old (a live report) may be newer than our identity data: ask for the ship that last held the MMSI.
      const recent = Date.now() - Date.parse(when) < 30 * 86400000 ? '&recent=1' : ''
      const resolve = async (fresh = false) => (await fetch(`/api/ships?op=mmsi&mmsi=${mmsi}&at=${encodeURIComponent(when)}${recent}${fresh ? `&fresh=${Date.now()}` : ''}`,
        fresh ? { cache: 'no-store' } : undefined)).json()
      try {
        let d = await resolve()
        // Not in our database yet: save what Global Fishing Watch knows (server checks the track
        // is real), then resolve again, so the ship opens with a full card (Josh, 2026-09-26).
        if (d.status === 'unresolved' && month) {
          setIdentityOn(true); setPickerOpen(false); setVesselId(null); setTrackNote(`Looking up MMSI ${mmsi} with Global Fishing Watch…`)
          const sv = await fetch(`/api/ships?op=save&items=${mmsi}:${month}${slick ? `&slick=${slick}` : ''}`, { method: 'POST' }).catch(() => null)
          if (sv?.ok) d = await resolve(true)
        }
        // Several of our ships share this MMSI: GFW's identity for this exact time may settle it.
        if (d.status === 'ambiguous' && month) {
          const lr = await fetch(`/api/ships?op=lookup&items=${mmsi}:${month}:${t0}`).catch(() => null)
          const hit = lr?.ok ? (await lr.json()).ships?.[0] : null
          if (hit?.status === 'db' && hit.vesselId) d = { status: 'resolved', vesselIds: [hit.vesselId] }
        }
        if (d.status === 'resolved') {
          setIdentityOn(true); setPickerOpen(false); setVesselName(null); setVesselId(d.vesselIds[0]); setTrackNote(null)
        } else {
          setIdentityOn(true); setPickerOpen(false); setVesselId(null); setMmsiPeriods([])
          setTrackNote(d.status === 'ambiguous'
            ? `MMSI ${mmsi} was used by ${d.vesselIds.length} different ships at ${when.slice(0, 10)}, so EarthAtlas won't guess which one this track is.`
            : line?.src === 'gfw' && line.name ? broadcastNote(mmsi, when, line)
            : `No identity record for MMSI ${mmsi} on ${when.slice(0, 10)}, here or at Global Fishing Watch. Its AIS track is real; the ship just isn't identified.`)
        }
      } catch { setTrackNote('Could not look up this track’s ship.') }
    }
    openShipRef.current = openShip
    // One row per ship under the click; zoomed out (merged lines, no MMSI), one row that lists the ships that passed.
    const pick = (e) => {
      const hits = hit(e.point)
      if (!hits.length) return []
      const seen = new Set(), items = []
      for (const h of hits) {
        const q = h.properties, m = q.mmsi
        if (m == null || seen.has(String(m))) continue
        seen.add(String(m))
        items.push({ layer: h.layer.id, ship: Number(m), label: q.name ? titleCase(String(q.name)) : `MMSI ${m}`, kind: `Ship track${q.month ? `, ${fmtMonth(q.month)}` : ''}`,
          color: TRACKS.hue, lookup: q.t0 && q.month ? `${m}:${q.month}:${q.t0}` : null,
          open: () => { nearPopupRef.current?.remove(); openShip(m, q.t0, q.month, q) } })
      }
      if (!items.length) items.push({ layer: hits[0].layer.id, label: 'Ships that passed here', kind: 'Ship tracks', color: TRACKS.hue, open: () => nearList(e) })
      return items
    }
    const nearList = async (e) => {
      // Zoomed out: ~6 px around the click, in metres (512 px tiles).
      const mpp = (40075016.686 * Math.cos((e.lngLat.lat * Math.PI) / 180)) / (512 * 2 ** map.getZoom())
      const tol = Math.round(Math.min(25000, Math.max(200, 6 * mpp)))
      const months = trackMonths
      nearPopupRef.current?.remove()
      const popup = keepPopupOnMap(new mapboxgl.Popup({ offset: 8, maxWidth: '300px' }).setLngLat(e.lngLat)
        .setHTML(nearPopupHTML({ loading: true })).addTo(map))
      nearPopupRef.current = popup
      let d = null
      try {
        const r = await fetch(`${TILES_BASE}/api/ship-tracks?op=near&t=${months.join(',')}&lng=${e.lngLat.lng.toFixed(4)}&lat=${e.lngLat.lat.toFixed(4)}&tol=${tol}`)
        d = r.ok ? await r.json() : null
      } catch { d = null }
      if (nearPopupRef.current !== popup) return
      const render = (ids) => {
        popup.setHTML(nearPopupHTML(d ? { ...d, tol, months, ids } : { error: true }))
        popup.getElement()?.querySelectorAll('[data-mmsi]').forEach((b) => b.addEventListener('click', () => {
          popup.remove(); openShip(Number(b.dataset.mmsi), Number(b.dataset.t0), b.dataset.month)
        }))
      }
      render(null)
      if (!d?.ships?.length) return
      // Names + kinds: our database first, then Global Fishing Watch; GFW finds are saved.
      const items = d.ships.filter((v) => v.t0).map((v) => `${v.mmsi}:${v.months[0]}:${v.t0}`)
      try {
        const lr = await fetch(`/api/ships?op=lookup&items=${items.join(',')}`)
        const ids = lr.ok ? Object.fromEntries((await lr.json()).ships.map((x) => [x.mmsi, x])) : {}
        if (nearPopupRef.current === popup) render(ids)
        const toSave = d.ships.filter((v) => ids[v.mmsi]?.status === 'gfw')
        for (let i = 0; i < toSave.length; i += 10) {
          fetch(`/api/ships?op=save&items=${toSave.slice(i, i + 10).map((v) => `${v.mmsi}:${v.months[0]}`).join(',')}`, { method: 'POST' }).catch(() => {})
        }
      } catch { /* names are a bonus; the list still works by MMSI */ }
    }
    map.on('mousemove', onMove)
    const unpick = registerPicker('tracks', pick)
    return () => { map.off('mousemove', onMove); unpick(); nearPopupRef.current?.remove() }
  }, [mapReady, trackMonths, gfwMonths, aisMonths])

  // ─── Dark-vessel cell popup: regional context for one grid cell ───────────
  // (nearPopupRef: the zoomed-out "ships that passed here" popup, opened by the tracks click handler)
  // Track lines win a click (their handler opens the ship); otherwise a dark cell opens this.
  const darkPopupRef = useRef(null)
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady || !darkOn || !gfwRange) return
    const pick = (e) => {
      const f = map.getLayer('gfw-dark-fill') && map.queryRenderedFeatures(e.point, { layers: ['gfw-dark-fill'] })[0]
      return f ? [{ layer: 'gfw-dark-fill', label: `${fmtN(f.properties.count)} radar detection${f.properties.count === 1 ? '' : 's'} with no AIS`, kind: 'Dark vessels', color: DARK.hue, open: () => openCell(e, f) }] : []
    }
    const openCell = async (e, f) => {
      const [z, x, y, cell] = String(f.properties.id).split('/').map(Number)
      const count = f.properties.count
      // Rank among the dark cells currently drawn (real counts, same period).
      const inView = map.queryRenderedFeatures({ layers: ['gfw-dark-fill'] }).map((g) => g.properties.count)
      const below = inView.filter((c) => c < count).length
      const pct = inView.length > 20 ? Math.round((100 * below) / inView.length) : null
      const months = trackMonths.length
      const period = months === 1 ? fmtMonth(trackMonths[0]) : `${fmtMonth(trackMonths[0])} – ${fmtMonth(trackMonths[months - 1])}`
      darkPopupRef.current?.remove()
      const popup = keepPopupOnMap(new mapboxgl.Popup({ offset: 8, maxWidth: '290px' }).setLngLat(e.lngLat)
        .setHTML(darkPopupHTML({ count, months, period, pct, detail: null })).addTo(map))
      darkPopupRef.current = popup
      try {
        const r = await fetch(`${TILES_BASE}/api/gfw-tiles?op=cell&from=${gfwRange.from}&to=${gfwRange.to}&z=${z}&x=${x}&y=${y}&cell=${cell}`)
        const detail = r.ok ? await r.json() : { error: true }
        if (darkPopupRef.current === popup) popup.setHTML(darkPopupHTML({ count, months, period, pct, detail }))
      } catch {
        if (darkPopupRef.current === popup) popup.setHTML(darkPopupHTML({ count, months, period, pct, detail: { error: true } }))
      }
    }
    const onMove = (e) => {
      if (!map.getLayer('gfw-dark-fill') || map.getCanvas().style.cursor === 'pointer') return
      if (map.queryRenderedFeatures(e.point, { layers: ['gfw-dark-fill'] }).length) map.getCanvas().style.cursor = 'pointer'
    }
    const unpick = registerPicker('dark', pick)
    map.on('mousemove', onMove)
    return () => { unpick(); map.off('mousemove', onMove); darkPopupRef.current?.remove() }
  }, [mapReady, darkOn, gfwRange, trackMonths])

  // ─── Oil & gas facilities: /inmotion's Climate TRACE overlay, fossil-fuel operations only ───
  // Sized by the last month picked on the map (the overlay draws one month; clamped to Climate TRACE's latest).
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady || !fossilCanvasRef.current) return
    if (!fossilOn) { fossilRef.current?.setVisible(false); return }
    let dead = false
    const ym = trackMonths[trackMonths.length - 1]
    const t = ym ? Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1, 15) : null
    if (fossilRef.current) { fossilRef.current.setVisible(true); fossilRef.current.setTime(t); return }
    loadTraceIndex().then((index) => {
      if (dead || fossilRef.current) return
      fossilRef.current = new TraceFacilitiesOverlay(map, fossilCanvasRef.current, index, { sectors: FOSSIL_SECTORS })
      if (import.meta.env.DEV) window.__shipsFossil = fossilRef.current // dev-only QA handle
      fossilRef.current.setTime(t)
    }).catch(() => {})
    return () => { dead = true }
  }, [mapReady, fossilOn, trackMonths])
  useEffect(() => () => { fossilRef.current?.destroy(); fossilRef.current = null }, [])
  const fossilPopupRef = useRef(null)
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady) return
    const pick = (e) => {
      const ev = facilityAt(e.point)
      return ev ? [{ layer: null, label: ev.name || 'Oil & gas site', kind: 'Oil & gas facility (Climate TRACE)', color: FOSSIL.hue, open: () => openFacility(e, ev) }] : []
    }
    const openFacility = (e, ev) => {
      fossilPopupRef.current?.remove()
      const bodyId = `ships-trace-${ev.id}-${Date.now()}`
      const popup = keepPopupOnMap(new mapboxgl.Popup({ offset: 10, maxWidth: 'min(460px, calc(100vw - 24px))', focusAfterOpen: false })
        .setLngLat(e.lngLat).setHTML(`<div class="${styles.traceCardWrap}">${traceCardShell(ev, bodyId)}</div>`).addTo(map))
      fossilPopupRef.current = popup
      traceCardBody(ev).then((res) => {
        const el = document.getElementById(bodyId)
        if (!el) return
        if (!res) { el.innerHTML = ''; return }
        el.innerHTML = res.body
        const card = el.closest('[data-trace-card]')
        const rest = card?.querySelector('[data-trace-rest]'); if (rest) rest.innerHTML = res.rest
        const ident = card?.querySelector('[data-trace-ident]'); if (ident) ident.innerHTML = res.ident
      }).catch(() => { const el = document.getElementById(bodyId); if (el) el.innerHTML = '' })
    }
    const onMove = (e) => { if (facilityAt(e.point)) map.getCanvas().style.cursor = 'pointer' }
    const unpick = registerPicker('fossil', pick)
    map.on('mousemove', onMove)
    return () => { unpick(); map.off('mousemove', onMove); fossilPopupRef.current?.remove() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady])

  // ─── Marine protected areas ────────────────────────────────────────────────────
  // Protected areas on top of every other layer (Josh 2026-10-19), fill then outline. Other layers are added later and at
  // different times (tracks when the months change, ports, terminals, live ships…), so they are moved back to the top
  // whenever the style changes and they are no longer last.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady) return
    // Same gate as the track layers: only the style JSON must be loaded (see there).
    if (!map.style?._loaded) {
      const t = setTimeout(() => setStyleVersion((n) => n + 1), 200)
      return () => clearTimeout(t)
    }
    const layers = map.getStyle().layers
    if (!map.getSource('mpa')) {
      const below = layers.find((l) => l.id === 'gfw-dark-fill' || l.id.startsWith('shiptrk'))?.id || layers.find((l) => l.type === 'symbol')?.id
      map.addSource('mpa', { type: 'vector', tiles: [mpaTileUrl], minzoom: 0, maxzoom: trackSource.mpa.maxzoom,
        attribution: `<a href="${MPA.sourceUrl}" target="_blank" rel="noopener">NOAA MPA Inventory</a>` })
      map.addLayer({ id: 'mpa-fill', type: 'fill', source: 'mpa', 'source-layer': trackSource.mpa.sourceLayer,
        paint: { 'fill-color': MPA_FILL_COLOR, 'fill-opacity': MPA_FILL_OPACITY } }, below)
      map.addLayer({ id: 'mpa-line', type: 'line', source: 'mpa', 'source-layer': trackSource.mpa.sourceLayer, layout: { 'line-join': 'round' },
        paint: { 'line-color': MPA_FILL_COLOR, 'line-opacity': MPA_LINE_OPACITY, 'line-width': MPA_LINE_WIDTH } }, below)
    }
    const toTop = () => raiseTopLayers(map)
    toTop()
    for (const id of ['mpa-fill', 'mpa-line']) map.setLayoutProperty(id, 'visibility', mpaOn ? 'visible' : 'none')
    map.on('styledata', toTop)
    return () => { map.off('styledata', toTop) }
  }, [mapReady, styleVersion, mpaOn, trackMonths])

  // Click inside a protected area → its rules. Tracks and dark-vessel cells take the click first.
  const mpaPopupRef = useRef(null)
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady || !mpaOn) return
    // Each site under the click (a reserve inside a sanctuary: both), smallest (most specific) first.
    const pick = (e) => {
      if (!map.getLayer('mpa-fill')) return []
      const seen = new Set()
      return map.queryRenderedFeatures(e.point, { layers: ['mpa-fill'] })
        .filter((f) => { const k = f.properties.Site_ID || f.properties.Site_Name; if (seen.has(k)) return false; seen.add(k); return true })
        .sort((a, b) => (a.properties.AreaKm ?? Infinity) - (b.properties.AreaKm ?? Infinity))
        .map((f) => ({ layer: f.layer.id, label: f.properties.Site_Name || 'Protected area', kind: 'Protected area', color: MPA.hue, open: () => {
          mpaPopupRef.current?.remove()
          mpaPopupRef.current = keepPopupOnMap(new mapboxgl.Popup({ offset: 8, maxWidth: '310px' }).setLngLat(e.lngLat).setHTML(mpaPopupHTML(f.properties)).addTo(map))
        } }))
    }
    const onMove = (e) => {
      if (!map.getLayer('mpa-fill') || map.getCanvas().style.cursor === 'pointer') return
      if (map.queryRenderedFeatures(e.point, { layers: ['mpa-fill'] }).length) map.getCanvas().style.cursor = 'pointer'
    }
    const unpick = registerPicker('mpa', pick)
    map.on('mousemove', onMove)
    return () => { unpick(); map.off('mousemove', onMove); mpaPopupRef.current?.remove() }
  }, [mapReady, mpaOn])

  // Orca critical habitat: added on first use, kept on top with the protected areas (raiseTopLayers).
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady) return
    if (!map.style?._loaded) {
      const t = setTimeout(() => setStyleVersion((n) => n + 1), 200)
      return () => clearTimeout(t)
    }
    if (!srkwOn && !map.getSource('srkw')) return
    if (!map.getSource('srkw')) {
      map.addSource('srkw', { type: 'vector', tiles: [srkwTileUrl], minzoom: 0, maxzoom: trackSource.srkw.maxzoom,
        attribution: `<a href="${SRKW.dataUrl}" target="_blank" rel="noopener">NOAA Fisheries</a> and <a href="${SRKW.dfoDataUrl}" target="_blank" rel="noopener">Fisheries and Oceans Canada</a> critical habitat` })
      map.addLayer({ id: 'srkw-fill', type: 'fill', source: 'srkw', 'source-layer': trackSource.srkw.sourceLayer,
        paint: { 'fill-color': SRKW.hue, 'fill-opacity': 0.35 } })
      map.addLayer({ id: 'srkw-line', type: 'line', source: 'srkw', 'source-layer': trackSource.srkw.sourceLayer, layout: { 'line-join': 'round' },
        paint: { 'line-color': SRKW.hue, 'line-opacity': 1, 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.8, 8, 1.3, 12, 1.8] } })
    }
    const toTop = () => raiseTopLayers(map)
    toTop()
    for (const id of SRKW_LAYERS) map.setLayoutProperty(id, 'visibility', srkwOn ? 'visible' : 'none')
    map.on('styledata', toTop)
    return () => { map.off('styledata', toTop) }
  }, [mapReady, styleVersion, srkwOn, trackMonths])

  // Click inside the critical habitat → its unit (listed with everything else under the click: What's here).
  const srkwPopupRef = useRef(null)
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady || !srkwOn) return
    const pick = (e) => {
      const f = map.getLayer('srkw-fill') && map.queryRenderedFeatures(e.point, { layers: ['srkw-fill'] })[0]
      return f ? [{ layer: f.layer.id, label: f.properties.UNIT || (f.properties.ag === 'dfo' ? `${String(f.properties.POP || '').replace('Northeast Pacific ', '')} killer whales (Canada)` : 'Critical habitat'), kind: 'Orca critical habitat', color: SRKW.hue, open: () => {
        srkwPopupRef.current?.remove()
        srkwPopupRef.current = keepPopupOnMap(new mapboxgl.Popup({ offset: 8, maxWidth: '310px' }).setLngLat(e.lngLat).setHTML(srkwPopupHTML(f.properties)).addTo(map))
      } }] : []
    }
    const onMove = (e) => {
      if (!map.getLayer('srkw-fill') || map.getCanvas().style.cursor === 'pointer') return
      if (map.queryRenderedFeatures(e.point, { layers: ['srkw-fill'] }).length) map.getCanvas().style.cursor = 'pointer'
    }
    const unpick = registerPicker('srkw', pick)
    map.on('mousemove', onMove)
    return () => { unpick(); map.off('mousemove', onMove); srkwPopupRef.current?.remove() }
  }, [mapReady, srkwOn])

  // ─── Offshore facilities layer + click popup ───
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady) return
    if (!map.style?._loaded) { const t = setTimeout(() => setStyleVersion((n) => n + 1), 200); return () => clearTimeout(t) }
    if (!offshoreOn && !map.getSource('offshore')) return
    if (!map.getSource('offshore')) {
      map.addSource('offshore', { type: 'vector', tiles: [offshoreTileUrl], minzoom: 0, maxzoom: trackSource.offshore.maxzoom,
        attribution: 'Offshore facilities: <a href="https://emodnet.ec.europa.eu/en/human-activities" target="_blank" rel="noopener">EMODnet</a>, <a href="https://energy.usgs.gov/uswtdb" target="_blank" rel="noopener">USWTDB</a>, <a href="https://www.data.boem.gov/" target="_blank" rel="noopener">BOEM</a>' })
      const L = trackSource.offshore.sourceLayer
      const poly = ['==', ['geometry-type'], 'Polygon'], gone = ['==', ['get', 'status'], 'removed'], later = ['in', ['get', 'status'], ['literal', ['planned', 'construction']]]
      map.addLayer({ id: 'offshore-farm-fill', type: 'fill', source: 'offshore', 'source-layer': L, filter: poly,
        paint: { 'fill-color': OFF_WIND, 'fill-opacity': ['case', later, 0.05, gone, 0.03, 0.16] } })
      map.addLayer({ id: 'offshore-farm-line', type: 'line', source: 'offshore', 'source-layer': L, filter: poly,
        paint: { 'line-color': OFF_WIND, 'line-width': 1.2, 'line-opacity': ['case', later, 0.5, gone, 0.3, 0.9], 'line-dasharray': ['case', later, ['literal', [2, 2]], ['literal', [1, 0]]] } })
      const plat = ['==', ['get', 'k'], 'platform'], turb = ['==', ['get', 'k'], 'turbine']
      const color = ['case', plat, OFF_PLATFORM, OFF_WIND]
      map.addLayer({ id: 'offshore-pt', type: 'circle', source: 'offshore', 'source-layer': L, filter: ['==', ['geometry-type'], 'Point'],
        paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, ['case', turb, 1, 1.8], 8, ['case', turb, 2.2, 3.5], 13, ['case', turb, 4, 6]],
          'circle-color': ['case', gone, 'rgba(0,0,0,0)', color], 'circle-opacity': ['case', later, 0.45, 1],
          'circle-stroke-color': ['case', gone, color, '#0a0e17'], 'circle-stroke-width': ['case', gone, 1.4, 0.8], 'circle-stroke-opacity': ['case', gone, 0.7, 1] } })
    }
    const kind = { 'offshore-farm-fill': ['==', ['geometry-type'], 'Polygon'], 'offshore-farm-line': ['==', ['geometry-type'], 'Polygon'], 'offshore-pt': ['==', ['geometry-type'], 'Point'] }
    for (const id of OFFSHORE_LAYERS) {
      map.setFilter(id, offRemoved ? kind[id] : ['all', kind[id], ['!=', ['get', 'status'], 'removed']])
      map.setLayoutProperty(id, 'visibility', offshoreOn ? 'visible' : 'none')
    }
    keepSlicksOnTop(map)
  }, [mapReady, styleVersion, offshoreOn, offRemoved])
  const offshorePopupRef = useRef(null)
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady || !offshoreOn) return
    const hitAt = (pt) => {
      const live = OFFSHORE_LAYERS.filter((l) => map.getLayer(l))
      return live.length ? map.queryRenderedFeatures([[pt.x - 5, pt.y - 5], [pt.x + 5, pt.y + 5]], { layers: live })[0] : null
    }
    const pick = (e) => {
      const f = hitAt(e.point)
      if (!f) return []
      const q = f.properties
      return [{ layer: f.layer.id, label: q.name || (q.k === 'platform' ? 'Oil and gas platform' : q.k === 'turbine' ? 'Offshore wind turbine' : 'Offshore wind farm'),
        kind: q.k === 'platform' ? 'Offshore platform' : 'Offshore wind', color: OFFSHORE.hue, open: () => {
          offshorePopupRef.current?.remove()
          offshorePopupRef.current = keepPopupOnMap(new mapboxgl.Popup({ offset: 8, maxWidth: '310px' }).setLngLat(e.lngLat).setHTML(offshorePopupHTML(q)).addTo(map))
        } }]
    }
    const onMove = (e) => { if (map.getCanvas().style.cursor !== 'pointer' && hitAt(e.point)) map.getCanvas().style.cursor = 'pointer' }
    const unpick = registerPicker('offshore', pick)
    map.on('mousemove', onMove)
    return () => { unpick(); map.off('mousemove', onMove); offshorePopupRef.current?.remove() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady, offshoreOn])

  // ─── Oil slicks (SkyTruth Cerulean): same months as the dark vessels (gfwRange) ───
  // Always the top layer of the map (keepSlicksOnTop); a dot per slick when zoomed out, outlines from z6.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady || !gfwRange) return
    if (!map.style?._loaded) {
      const t = setTimeout(() => setStyleVersion((n) => n + 1), 200)
      return () => clearTimeout(t)
    }
    if (!slicksOn && !map.getSource('slicks')) return // never asked for: don't call SkyTruth at all
    const url = slickTileUrl(gfwRange.from, gfwRange.to), ptsUrl = slickTileUrl(gfwRange.from, gfwRange.to, true)
    for (const [id, u] of [['slicks', url], ['slick-pts', ptsUrl]]) { const cur = map.getSource(id); if (cur && cur.tiles?.[0] !== u) cur.setTiles([u]) }
    if (!map.getSource('slicks')) {
      if (!map.hasImage('slick-dot')) {
        const n = 40, c = document.createElement('canvas'); c.width = c.height = n
        const g = c.getContext('2d')
        g.beginPath(); g.arc(n / 2, n / 2, n / 2 - 4, 0, Math.PI * 2)
        g.fillStyle = SLICKS.hue; g.fill(); g.lineWidth = 3; g.strokeStyle = '#0a0e17'; g.stroke()
        map.addImage('slick-dot', g.getImageData(0, 0, n, n), { pixelRatio: 2 })
      }
      // z2+ only: SkyTruth takes 20–30 s for a z0–1 tile (lib/ships/cerulean.js).
      map.addSource('slicks', { type: 'vector', tiles: [url], minzoom: 2, maxzoom: 12,
        attribution: `Oil slicks: <a href="${CERULEAN_APP}" target="_blank" rel="noopener">SkyTruth Cerulean</a> (contains modified Copernicus Sentinel data)` })
      // Dots: one centroid per slick (an outline's own parts would each get a dot); only needed up to z9.
      map.addSource('slick-pts', { type: 'vector', tiles: [ptsUrl], minzoom: 2, maxzoom: 9 })
      map.addLayer({ id: 'slick-fill', type: 'fill', source: 'slicks', 'source-layer': 'default', minzoom: 6,
        paint: { 'fill-color': SLICK_FILL, 'fill-opacity': SLICK_FILL_OPACITY } })
      map.addLayer({ id: 'slick-line', type: 'line', source: 'slicks', 'source-layer': 'default', minzoom: 6,
        paint: { 'line-color': SLICK_FILL, 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 1.2, 12, 2.4], 'line-opacity': 1 } })
      map.addLayer({ id: 'slick-dot', type: 'symbol', source: 'slick-pts', 'source-layer': 'default', maxzoom: 9,
        layout: { 'icon-image': 'slick-dot', 'icon-allow-overlap': true, 'icon-ignore-placement': true,
          'icon-size': ['interpolate', ['linear'], ['zoom'], 2, 0.3, 6, 0.5, 8, 0.8] },
        paint: { 'icon-opacity': ['interpolate', ['linear'], ['zoom'], 7, 1, 9, 0] } })
    }
    for (const id of SLICK_LAYERS) {
      map.setFilter(id, slickFilter(slickKinds))
      map.setLayoutProperty(id, 'visibility', slicksOn ? 'visible' : 'none')
    }
    keepSlicksOnTop(map)
  }, [mapReady, styleVersion, gfwRange, slicksOn, slickKinds, trackMonths])
  // Always the top layer (Josh 2026-10-14): other layers get added or re-added later (tracks when the months change, ports,
  // aerials), so put the slicks back on top whenever the style changes. Moving only when out of place keeps this cheap
  // and stops it re-triggering itself.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady) return
    const onStyle = () => keepSlicksOnTop(map)
    map.on('styledata', onStyle)
    return () => map.off('styledata', onStyle)
  }, [mapReady])

  // ─── Slick card + slick focus (Josh 2026-10-14) ───
  // A click on a slick opens its card (SlickCard.jsx) and puts the map in slick focus: every other ship track hides,
  // the other slicks fade, and only one ship's track draws (SkyTruth's most likely source first; the card's chart swaps it).
  const slickAt = (pt) => {
    const map = mapRef.current
    const live = SLICK_LAYERS.filter((l) => map?.getLayer(l) && map.getLayoutProperty(l, 'visibility') !== 'none')
    return live.length ? map.queryRenderedFeatures([[pt.x - 5, pt.y - 5], [pt.x + 5, pt.y + 5]], { layers: live })[0] || null : null
  }
  const openSlickCard = (id) => {
    if (id == null) return
    setPortId(null); setTerminalKey(null); setAnchorageKey(null)
    setSlickFolded(false); setSlickShown(null); setSlickRadar(false); setSlickId(String(id))
  }
  // From a ship card's Oil slicks tab: turn the layer on and open the slick (the card's data fits the map to it).
  const showSlick = useCallback((r) => { setSlicksOn(true); openSlickCard(r.slick_id) /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [])
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady || !slicksOn) return
    // Hover: a one-line hint, so a slick reads as clickable before anyone clicks it.
    const tip = new mapboxgl.Popup({ closeButton: false, closeOnClick: false, offset: 10, maxWidth: '260px' })
    let tipFor = null
    const pick = (e) => {
      const f = slickAt(e.point)
      if (f?.properties?.id == null) return []
      const t = f.properties.slick_timestamp ? new Date(`${String(f.properties.slick_timestamp).replace(' ', 'T')}Z`) : null
      const day = t && !Number.isNaN(t.getTime()) ? t.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : null
      return [{ layer: f.layer.id, label: `Oil slick${day ? `, ${day} (UTC)` : ''}`, kind: 'Oil slick (SkyTruth Cerulean)', color: SLICKS.hue,
        open: () => { tip.remove(); tipFor = null; openSlickCard(f.properties.id) } }]
    }
    const onMove = (e) => {
      const f = slickAt(e.point)
      if (!f) { if (tipFor) { tip.remove(); tipFor = null } return }
      map.getCanvas().style.cursor = 'pointer'
      if (tipFor === f.properties.id) { tip.setLngLat(e.lngLat); return }
      tipFor = f.properties.id
      const t = f.properties.slick_timestamp ? new Date(`${String(f.properties.slick_timestamp).replace(' ', 'T')}Z`) : null
      // The local date where the slick is, as on its card (the time-zone lookup loads on the first hover; UTC until then).
      let tz = null
      if (tzLookupRef.current) { try { tz = tzLookupRef.current(e.lngLat.lat, e.lngLat.lng) } catch { tz = null } }
      else import('@photostructure/tz-lookup').then((m) => { tzLookupRef.current = m.default || m }).catch(() => {})
      const day = t && !Number.isNaN(t.getTime()) ? `${t.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: tz || 'UTC' })}${tz ? '' : ' (UTC)'}` : ''
      tip.setLngLat(e.lngLat).setHTML(`<div style="padding:6px 10px;color:#111827;font-size:12px;line-height:1.4"><strong style="color:#b91c1c">Oil slick</strong>${day ? ` · ${day}` : ''}<br>Click for the ships that were near it</div>`).addTo(map)
      const pe = tip.getElement(); if (pe) pe.style.pointerEvents = 'none'
    }
    const onOut = () => { tip.remove(); tipFor = null }
    const unpick = registerPicker('slicks', pick)
    map.on('mousemove', onMove)
    map.on('mouseout', onOut)
    return () => { unpick(); map.off('mousemove', onMove); map.off('mouseout', onOut); tip.remove() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady, slicksOn])

  // The card's data: SkyTruth's candidate ships + tracks, its ranked sources, our identities, a place name.
  useEffect(() => {
    setSlickData(null); setSlickErr(false)
    if (!slickId) return
    const ctl = new AbortController()
    const get = (u) => fetch(u, { signal: ctl.signal }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    const merge = (part) => setSlickData((d) => ({ ...(d || {}), ...part }))
    get(`${TILES_BASE}/api/cerulean?op=near&id=${slickId}`).then((near) => {
      merge({ near })
      const [lng, lat] = near.slick.lnglat
      get(`/api/geo/reverse?lat=${lat.toFixed(2)}&lng=${lng.toFixed(2)}`).then((g) => merge({ place: g?.name || null })).catch(() => {})
    }).catch((e) => { if (e.name !== 'AbortError') setSlickErr(true) })
    get(`${TILES_BASE}/api/cerulean?op=slick&id=${slickId}`).then((detail) => merge({ detail })).catch(() => {})
    get(`/api/ships?op=slickShips&slick=${slickId}`).then((x) => merge({ ships: x.ships || {} })).catch(() => merge({ ships: {} }))
    return () => ctl.abort()
  }, [slickId])
  // First ship shown: SkyTruth's most likely source, else the ship that came closest.
  useEffect(() => {
    if (!slickData?.near || slickShown) return
    const top = topShip(slickData.near)
    // When SkyTruth's best candidate isn't a ship (a platform, an unidentified vessel), no ship track is drawn until one is picked.
    const best = rankedSources(slickData.near).find((x) => Number(x.source_collated_score) > 0)
    const nearest = (slickData.near.ships || []).find((x) => x.dist != null)
    // In a wind farm the "structure" may be a vessel working on it (Josh 2026-10-15), so lead with the best-ranked ship there.
    const bestOther = best && best.source_type !== 'VESSEL' ? (slickData.near.others || []).find((o) => o.extId === String(best.mmsi_or_structure_id)) : null
    const inWindFarm = ['windfarm', 'turbine'].includes(bestOther?.registered?.facility?.k)
    const bestShip = rankedSources(slickData.near).find((x) => x.source_type === 'VESSEL')
    setSlickShown(top?.mmsi || (inWindFarm ? bestShip?.mmsi_or_structure_id || nearest?.mmsi : best && best.source_type !== 'VESSEL' ? '' : nearest?.mmsi) || '')
  }, [slickData, slickShown])
  // Esc leaves slick focus.
  useEffect(() => {
    if (!slickId) return
    const onKey = (e) => { if (e.key === 'Escape') setSlickId(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [slickId])

  // The map in slick focus: selected slick bright with a white edge, the others faded; the shown ship's track; the ring.
  const fittedRef = useRef(null)
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady || !map.style?._loaded) return
    const sel = slickId ? Number(slickId) : null
    if (map.getLayer('slick-fill')) {
      map.setPaintProperty('slick-fill', 'fill-opacity', sel == null ? SLICK_FILL_OPACITY : ['case', ['==', ['get', 'id'], sel], 0.95, 0.22])
      map.setPaintProperty('slick-line', 'line-width', sel == null ? ['interpolate', ['linear'], ['zoom'], 6, 1.2, 12, 2.4] : ['case', ['==', ['get', 'id'], sel], 3, 1.2])
      map.setPaintProperty('slick-line', 'line-opacity', sel == null ? 1 : ['case', ['==', ['get', 'id'], sel], 1, 0.3])
      map.setPaintProperty('slick-dot', 'icon-opacity', sel == null ? ['interpolate', ['linear'], ['zoom'], 7, 1, 9, 0]
        : ['case', ['==', ['get', 'id'], sel], ['interpolate', ['linear'], ['zoom'], 7, 1, 9, 0], 0.25])
    }
    const near = slickId ? slickData?.near : null
    const ship = near?.ships?.find((x) => x.mmsi === slickShown)
    const feats = []
    if (near?.slick?.bbox) {
      // "Within" ring: the slick's box grown by the distance, corners rounded by it (a stadium around the slick).
      const [w, so, e, n] = near.slick.bbox, lat0 = (so + n) / 2
      const kx = 111320 * Math.cos((lat0 * Math.PI) / 180), ky = 111320
      const dx = slickDist / kx, dy = slickDist / ky, ring = []
      const corners = [[e, n, 0], [w, n, 90], [w, so, 180], [e, so, 270]]
      for (const [cx, cy, a0] of corners) for (let a = a0; a <= a0 + 90; a += 10) ring.push([cx + dx * Math.cos((a * Math.PI) / 180), cy + dy * Math.sin((a * Math.PI) / 180)])
      ring.push(ring[0])
      feats.push({ type: 'Feature', properties: { k: 'ring', tip: `<b>Search ring</b><br>Ships within ${distWords(slickDist)} of the slick` }, geometry: { type: 'LineString', coordinates: ring } })
    }
    if (ship?.track?.length) {
      let run = []
      const shipName = (slickData?.ships?.[ship.mmsi]?.name || ship.name || `MMSI ${ship.mmsi}`).toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase())
      const trackTip = (est) => `<b>${escapeHtml(shipName)}</b><br>${est ? 'Estimated path (dashed): a gap between AIS positions' : 'AIS track'} before the radar image` +
        `<br><span style="color:#6b7280">Closest pass: ${ship.dist === 0 ? 'crossed the slick' : distWords(ship.dist)} · SkyTruth Cerulean</span>`
      const flush = (est) => { if (run.length > 1) feats.push({ type: 'Feature', properties: { k: 'track', est, tip: trackTip(est) }, geometry: { type: 'LineString', coordinates: run } }) }
      ship.track.forEach((q, i) => {
        if (i > 0 && q[3] !== ship.track[i - 1][3]) { run.push([q[0], q[1]]); flush(ship.track[i - 1][3]); run = [] }
        run.push([q[0], q[1]])
      })
      flush(ship.track[ship.track.length - 1][3])
      const c = ship.track.find((q) => q[2] * 1000 === Date.parse(ship.closest))
      if (c) {
        const label = `${ship.dist === 0 ? 'crossed it' : distWords(ship.dist)} · ${beforeWords(ship.closest, near.slick.at)} before`
        feats.push({ type: 'Feature', properties: { k: 'pt', label, tip: `<b>${escapeHtml(shipName)}: closest to the slick</b><br>${escapeHtml(label)} the radar image` }, geometry: { type: 'Point', coordinates: [c[0], c[1]] } })
      }
      const last = ship.track[ship.track.length - 1]
      feats.push({ type: 'Feature', properties: { k: 'now', label: `${shipName} at the image time`, tip: `<b>${escapeHtml(shipName)}</b><br>Where it was when the radar image was taken` }, geometry: { type: 'Point', coordinates: [last[0], last[1]] } })
    }
    // SkyTruth's best candidate when it's a structure: a ring on it, named from the official register when one matches.
    const best = rankedSources(near).find((x) => Number(x.source_collated_score) > 0)
    const infra = slickId && best?.source_type === 'INFRA' ? (near?.others || []).find((o) => o.extId === String(best.mmsi_or_structure_id) && o.lnglat) : null
    if (infra) {
      const f = infra.registered?.facility
      const label = f ? [f.name, f.operator].filter(Boolean).join(' · ') : 'Structure (not on the register)'
      feats.push({ type: 'Feature', properties: { k: 'infra', label, tip: `<b>${escapeHtml(label)}</b><br>SkyTruth Cerulean’s most likely source for this slick` }, geometry: { type: 'Point', coordinates: infra.lnglat } })
    }
    const data = { type: 'FeatureCollection', features: feats }
    if (map.getSource(FOCUS_SRC)) map.getSource(FOCUS_SRC).setData(data)
    else {
      map.addSource(FOCUS_SRC, { type: 'geojson', data })
      const lt = (k) => ['all', ['==', ['geometry-type'], 'LineString'], ['==', ['get', 'k'], k]]
      const pt = ['==', ['geometry-type'], 'Point']
      map.addLayer({ id: 'slick-focus-ring', type: 'line', source: FOCUS_SRC, filter: lt('ring'), paint: { 'line-color': '#e2e8f0', 'line-opacity': 0.55, 'line-width': 1.2, 'line-dasharray': [3, 3] } })
      map.addLayer({ id: 'slick-focus-casing', type: 'line', source: FOCUS_SRC, filter: lt('track'), layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#0a0e17', 'line-width': 6, 'line-opacity': 0.8 } })
      map.addLayer({ id: 'slick-focus-line', type: 'line', source: FOCUS_SRC, filter: ['all', lt('track'), ['==', ['get', 'est'], 0]], layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': NEAR_COLOR, 'line-width': 3 } })
      map.addLayer({ id: 'slick-focus-est', type: 'line', source: FOCUS_SRC, filter: ['all', lt('track'), ['==', ['get', 'est'], 1]], paint: { 'line-color': NEAR_COLOR, 'line-width': 2.2, 'line-dasharray': [1.5, 1.5] } })
      map.addLayer({ id: 'slick-focus-dir', type: 'symbol', source: FOCUS_SRC, filter: lt('track'),
        layout: { 'symbol-placement': 'line', 'symbol-spacing': 90, 'text-field': '▶', 'text-size': 11, 'text-keep-upright': false, 'text-rotation-alignment': 'map', 'text-allow-overlap': true },
        paint: { 'text-color': NEAR_COLOR, 'text-halo-color': '#0a0e17', 'text-halo-width': 1 } })
      map.addLayer({ id: 'slick-focus-pt', type: 'circle', source: FOCUS_SRC, filter: pt,
        paint: { 'circle-radius': ['match', ['get', 'k'], 'now', 7, 'infra', 11, 5], 'circle-color': ['match', ['get', 'k'], 'now', '#0a0e17', 'infra', 'rgba(0,0,0,0)', NEAR_COLOR],
          'circle-stroke-width': ['match', ['get', 'k'], 'infra', 3, 2.5], 'circle-stroke-color': ['match', ['get', 'k'], 'infra', OFF_PLATFORM, NEAR_COLOR] } })
      map.addLayer({ id: 'slick-focus-label', type: 'symbol', source: FOCUS_SRC, filter: pt,
        layout: { 'text-field': ['get', 'label'], 'text-size': 11.5, 'text-allow-overlap': false, 'symbol-sort-key': ['case', ['==', ['get', 'k'], 'pt'], 0, 1],
          'text-anchor': ['match', ['get', 'k'], 'now', 'left', 'infra', 'left', 'top'], 'text-offset': ['match', ['get', 'k'], 'now', ['literal', [1.1, 0]], 'infra', ['literal', [1.6, 0]], ['literal', [0, 1.2]]] },
        paint: { 'text-color': ['match', ['get', 'k'], 'infra', '#fde68a', '#cffafe'], 'text-halo-color': '#0a0e17', 'text-halo-width': 1.6 } })
    }
    // Radar image: Cerulean's Sentinel-1 tiles for this slick's scene, under the focus layers and the slick.
    const radarUrl = slickId && slickRadar && near?.slick?.radar ? `${TILES_BASE}/api/cerulean?op=radar&id=${slickId}&z={z}&x={x}&y={y}` : null
    if (map.getLayer(FOCUS_RADAR) && (!radarUrl || map.getSource(FOCUS_RADAR)?.tiles?.[0] !== radarUrl)) { map.removeLayer(FOCUS_RADAR); removeSourceSafe(map, FOCUS_RADAR) }
    if (radarUrl && !map.getSource(FOCUS_RADAR)) {
      map.addSource(FOCUS_RADAR, { type: 'raster', tiles: [radarUrl], tileSize: 256, minzoom: 6, maxzoom: 16,
        attribution: 'Radar image: contains modified Copernicus Sentinel data, via <a href="https://cerulean.skytruth.org" target="_blank" rel="noopener">SkyTruth Cerulean</a>' })
      map.addLayer({ id: FOCUS_RADAR, type: 'raster', source: FOCUS_RADAR, paint: { 'raster-opacity': 0.9 } }, 'slick-focus-ring')
    }
    // Order: radar, ring, track…, then the slick layers on top (keepSlicksOnTop).
    for (const id of [FOCUS_RADAR, ...FOCUS_LAYERS]) if (map.getLayer(id)) map.moveLayer(id)
    keepSlicksOnTop(map)
    // Fit once per slick: the slick and the shown ship's track in the window, clear of the panel and the card.
    if (near && slickShown != null && fittedRef.current !== `${slickId}:${slickShown}`) {
      fittedRef.current = `${slickId}:${slickShown}`
      const b = new mapboxgl.LngLatBounds()
      const [w, so, e, n] = near.slick.bbox || [...near.slick.lnglat, ...near.slick.lnglat]
      b.extend([w, so]); b.extend([e, n])
      // Only the stretch of track near the slick (within 15 km): a ship can come from far away, and the slick must stay readable.
      const [lng0, lat0] = near.slick.lnglat, kx0 = 111320 * Math.cos((lat0 * Math.PI) / 180)
      for (const q of ship?.track || []) if (Math.hypot((q[0] - lng0) * kx0, (q[1] - lat0) * 111320) <= 15000) b.extend([q[0], q[1]])
      if (infra) b.extend(infra.lnglat)
      map.fitBounds(b, { padding: clearOfOverlays(map, isMobile), maxZoom: 13, duration: 1000 })
    }
    if (!slickId) fittedRef.current = null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady, styleVersion, slickId, slickData, slickShown, slickDist, slickRadar])

  // ─── DEV-ONLY PROTOTYPE: GFW hourly lines (?gh=raw|routed on localhost; see GH_COLOR) ───
  // The water-routed version is now part of the normal Ship tracks row (GFW months); gh=raw stays for comparison.
  const ghProto = import.meta.env.DEV && initial.gh === 'raw' ? 'raw' : null
  const ghPopupRef = useRef(null)
  const [ghStamp, setGhStamp] = useState(null) // the bake's file stamp: a new bake gets new tile URLs
  useEffect(() => {
    if (!ghProto) return
    fetch(`/api/ship-tracks?r=gfwproto&t=${ghProto}&meta=1`).then((r) => (r.ok ? r.json() : null)).then((d) => d?.stamp && setGhStamp(d.stamp)).catch(() => {})
  }, [ghProto])
  useEffect(() => {
    const map = mapRef.current
    if (!ghProto || !ghStamp || !map || !mapReady) return
    if (!map.style?._loaded) {
      const t = setTimeout(() => setStyleVersion((n) => n + 1), 200)
      return () => clearTimeout(t)
    }
    if (!map.getSource('gfwproto')) {
      const labelsId = map.getStyle().layers.find((l) => l.type === 'symbol')?.id
      map.addSource('gfwproto', { type: 'vector', tiles: [ghTileUrl(ghProto, ghStamp)], minzoom: 5, maxzoom: 10,
        attribution: '<a href="https://globalfishingwatch.org" target="_blank" rel="noopener">Powered by Global Fishing Watch.</a>' })
      // /shiptraffic's opacity rule for one month (0.7 / sqrt(1)); estimated stretches dashed and fainter.
      map.addLayer({ id: 'gfwproto-obs', type: 'line', source: 'gfwproto', 'source-layer': 'tracks', filter: ['!=', ['get', 'est'], 1],
        layout: { 'line-join': 'round' }, paint: { 'line-color': GH_COLOR, 'line-width': TRACK_WIDTH, 'line-blur': 0.6, 'line-opacity': 0.7 } }, labelsId)
      map.addLayer({ id: 'gfwproto-est', type: 'line', source: 'gfwproto', 'source-layer': 'tracks', filter: ['==', ['get', 'est'], 1],
        paint: { 'line-color': GH_COLOR, 'line-width': TRACK_WIDTH, 'line-opacity': 0.45, 'line-dasharray': [2, 2] } }, labelsId)
    }
    const onMove = (e) => {
      const f = map.queryRenderedFeatures([[e.point.x - 3, e.point.y - 3], [e.point.x + 3, e.point.y + 3]], { layers: GH_LAYERS.filter((l) => map.getLayer(l)) })[0]
      ghPopupRef.current?.remove()
      if (!f) return
      const p = f.properties
      const st = styles
      const row = (k, v) => (v == null || v === '' ? '' : `<div class="${st.popupRow}"><span class="${st.popupK}">${k}</span><span class="${st.popupV}">${ghEsc(v)}</span></div>`)
      ghPopupRef.current = keepPopupOnMap(new mapboxgl.Popup({ closeButton: false, offset: 8, maxWidth: '300px' }).setLngLat(e.lngLat).setHTML(
        `<div class="${st.popup}">` +
        `<div class="${st.popupHead}">${p.est === 1 ? 'Estimated path (prototype)' : 'GFW hourly track (prototype)'}</div>` +
        `<div class="${st.popupTitle}">${ghEsc(p.name || 'Unnamed vessel')}</div>` +
        `<div class="${st.popupMeta}">${[p.mmsi && `MMSI ${p.mmsi}`, p.imo && `IMO ${p.imo}`, p.flag].filter(Boolean).map(ghEsc).join(' · ')}</div>` +
        row('Type', p.gtype ? `${p.gtype} (${p.kind})` : p.kind) +
        row('From', ghTime(p.t0)) + row('To', ghTime(p.t1)) +
        (p.est === 1 ? '' : row('Positions', `${p.n} hourly`)) +
        `<div class="${st.popupMeta}">` + (p.est === 1 ? 'Path between hourly positions estimated along the water (EarthAtlas)'
          : 'Hourly positions: <a href="https://globalfishingwatch.org" target="_blank" rel="noopener noreferrer">Global Fishing Watch</a>') + '</div></div>').addTo(map))
    }
    map.on('mousemove', onMove)
    return () => { map.off('mousemove', onMove); ghPopupRef.current?.remove() }
  }, [ghProto, ghStamp, mapReady, styleVersion])

  // ─── Ports layer ──────────────────────────────────────────────────────────────
  // Loaded once when first switched on (one cached request, ~3,000 points). Drawn above tracks, dark cells and
  // protected areas (re-seated when track months change, as those are re-added under the labels), under the labels.
  const [portsData, setPortsData] = useState(null)
  const [terminalsData, setTerminalsData] = useState(null)
  useEffect(() => {
    if (!portsOn || portsData) return
    // v: bumped when port names or positions change, so no day-old cached copy is served.
    fetch('/api/ships?op=portsLayer&v=2026-10-19').then((r) => (r.ok ? r.json() : null)).then((d) => d && setPortsData(d)).catch(() => {})
  }, [portsOn, portsData])
  useEffect(() => {
    if (!portsOn || terminalsData) return
    fetch('/api/ships?op=terminalsLayer').then((r) => (r.ok ? r.json() : null)).then((d) => d && setTerminalsData(d)).catch(() => {})
  }, [portsOn, terminalsData])
  // Terminal pins: above the port dots, under the basemap labels; muted badges for closed / idle / under construction.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady || !terminalsData) return
    if (!map.style?._loaded) {
      const t = setTimeout(() => setStyleVersion((n) => n + 1), 200)
      return () => clearTimeout(t)
    }
    let dead = false
    addTerminalImages(map).then(() => {
      if (dead || !map.style?._loaded) return
      if (!map.getSource('terminals')) {
        map.addSource('terminals', { type: 'geojson', data: terminalsData })
        map.addLayer({ id: TERMINAL_SEL, type: 'circle', source: 'terminals', minzoom: 6, filter: ['==', ['get', 'k'], ''],
          paint: { 'circle-radius': 17, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2.5 } })
        map.addLayer({ id: TERMINAL_LAYER, type: 'symbol', source: 'terminals', minzoom: 6,
          layout: { 'icon-image': iconExpression(), 'icon-size': ['interpolate', ['linear'], ['zoom'], 6, 0.7, 9, 0.9, 12, 1],
            'icon-allow-overlap': ['step', ['zoom'], false, 9, true], 'icon-ignore-placement': false, 'symbol-sort-key': ['case', ['in', ['get', 's'], ['literal', NOT_OPERATING]], 1, 0] },
          paint: { 'icon-opacity': ['case', ['in', ['get', 's'], ['literal', NOT_OPERATING]], 0.5, 1] } })
        map.addLayer({ id: TERMINAL_LABEL, type: 'symbol', source: 'terminals', minzoom: 11,
          layout: { 'text-field': ['get', 'n'], 'text-size': ['interpolate', ['linear'], ['zoom'], 11, 14, 14, 16], 'text-offset': [0, 1.2], 'text-anchor': 'top', 'text-optional': true,
            'text-max-width': 12, 'text-font': ['DIN Pro Medium', 'Arial Unicode MS Regular'] },
          paint: { 'text-color': '#fed7aa', 'text-halo-color': '#0a0e17', 'text-halo-width': 1.6 } })
      }
      for (const l of [TERMINAL_SEL, TERMINAL_LAYER, TERMINAL_LABEL]) {
        map.moveLayer(l)
        map.setLayoutProperty(l, 'visibility', portsOn ? 'visible' : 'none')
      }
      map.setFilter(TERMINAL_SEL, ['==', ['get', 'k'], terminalKey || ''])
    }).catch(() => {})
    return () => { dead = true }
  }, [mapReady, styleVersion, terminalsData, portsOn, terminalKey, trackMonths, portsData])
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady || !portsData) return
    if (!map.style?._loaded) {
      const t = setTimeout(() => setStyleVersion((n) => n + 1), 200)
      return () => clearTimeout(t)
    }
    const labelsId = map.getStyle().layers.find((l) => l.type === 'symbol' && !l.id.startsWith('ports'))?.id
    if (!map.getSource('ports')) {
      map.addSource('ports', { type: 'geojson', data: portsData,
        attribution: '<a href="https://msi.nga.mil/Publications/WPI" target="_blank" rel="noopener">World Port Index (NGA)</a>' })
      const gfw = ['==', ['get', 'g'], 1]
      for (const [t, minzoom, r] of PORT_TIERS) {
        const filter = t === 'X' ? gfw
          : ['all', ['!', gfw], t === 'V' ? ['any', ['==', ['get', 's'], 'V'], ['!', ['has', 's']], ['==', ['get', 's'], null]] : ['==', ['get', 's'], t]]
        map.addLayer({ id: portLayerId(t), type: 'circle', source: 'ports', minzoom, filter,
          paint: {
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 2, r, 10, r * 1.6],
            'circle-color': ['case', gfw, 'rgba(0,0,0,0)', PORT_HUE],
            'circle-stroke-color': ['case', gfw, PORT_HUE, '#0a0e17'],
            'circle-stroke-width': ['case', gfw, 1.6, 1],
            'circle-opacity': 0.95,
          } }, labelsId)
      }
      // Same size as the terminal labels (Josh 2026-09-29), a touch smaller while zoomed out where harbours crowd.
      const labelLayout = { 'text-field': ['get', 'n'], 'text-size': ['interpolate', ['linear'], ['zoom'], 8, 13, 11, 14, 14, 16], 'text-offset': [0, 0.9], 'text-anchor': 'top', 'text-optional': true,
          'text-font': ['DIN Pro Medium', 'Arial Unicode MS Regular'] }
      const labelPaint = { 'text-color': '#fed7aa', 'text-halo-color': '#0a0e17', 'text-halo-width': 1.6 }
      map.addLayer({ id: 'ports-label', type: 'symbol', source: 'ports', minzoom: 8, filter: ['!', gfw], layout: labelLayout, paint: labelPaint })
      map.addLayer({ id: 'ports-label-small', type: 'symbol', source: 'ports', minzoom: SMALL_PORT_MINZOOM, filter: gfw, layout: labelLayout, paint: labelPaint })
    }
    for (const l of PORT_TIERS.map(([t]) => portLayerId(t))) if (map.getLayer(l)) map.moveLayer(l, labelsId)
    for (const l of PORT_LAYERS) if (map.getLayer(l)) map.setLayoutProperty(l, 'visibility', portsOn ? 'visible' : 'none')
    // The open port, ringed.
    const sel = portId ? ['==', ['get', 'i'], Number(portId)] : ['==', ['get', 'i'], -1]
    for (const [t] of PORT_TIERS) {
      if (!map.getLayer(portLayerId(t))) continue
      map.setPaintProperty(portLayerId(t), 'circle-stroke-color', ['case', sel, '#ffffff', ['==', ['get', 'g'], 1], PORT_HUE, '#0a0e17'])
      map.setPaintProperty(portLayerId(t), 'circle-stroke-width', ['case', sel, 2.5, ['==', ['get', 'g'], 1], 1.6, 1])
    }
  }, [mapReady, styleVersion, portsData, portsOn, portId, trackMonths])

  // Click a port → its card. Ports win over tracks, dark cells and protected areas underneath (see those handlers).
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady || !portsOn) return
    const pick = (e) => {
      const seen = new Set()
      return portHit(map, e.point).filter((h) => h.layer.id !== TERMINAL_LAYER && h.layer.id !== ANCHORAGE_LABEL && h.properties.i != null)
        .filter((h) => { if (seen.has(h.properties.i)) return false; seen.add(h.properties.i); return true })
        .map((h) => ({ layer: h.layer.id, label: h.properties.n || 'Port', kind: 'Port', color: PORT_HUE, open: () => {
          setTerminalKey(null)
          setPortId(String(h.properties.i)); setPortMonth(null); setPortFolded(false); setBackToPort(null); setAnchorageKey(null)
          setVesselId(null); setPickerOpen(false)
        } }))
    }
    const onMove = (e) => { if (portHit(map, e.point).length) map.getCanvas().style.cursor = 'pointer' }
    const unpick = registerPicker('ports', pick)
    map.on('mousemove', onMove)
    return () => { unpick(); map.off('mousemove', onMove) }
  }, [mapReady, portsOn])

  // Click a terminal pin → a small popup (shared popup frame + keepPopupOnMap) with its headline; "Open card" opens the card.
  const terminalPopupRef = useRef(null)
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady || !portsOn) return
    const pick = (e) => {
      const seen = new Set()
      return terminalHit(map, e.point).filter((f) => { if (seen.has(f.properties.k)) return false; seen.add(f.properties.k); return true })
        .map((f) => ({ layer: f.layer.id, label: f.properties.n || 'Terminal', kind: 'Terminal', color: PORT_HUE, open: () => openTerminal(f) }))
    }
    const openTerminal = async (f) => {
      const p = f.properties
      const months = trackMonths
      terminalPopupRef.current?.remove()
      const popup = keepPopupOnMap(new mapboxgl.Popup({ offset: 14, maxWidth: '300px' }).setLngLat(f.geometry.coordinates)
        .setHTML(terminalPopupHTML(p, { months })).addTo(map))
      terminalPopupRef.current = popup
      const wire = () => popup.getElement()?.querySelector('[data-open-terminal]')?.addEventListener('click', () => {
        popup.remove(); setPortId(null); setVesselId(null); setPickerOpen(false); setBackToPort(null)
        setTerminalKey(p.k); setTerminalFolded(false); setTerminalTab('ships'); setTerminalMonth(null); setAnchorageKey(null)
      })
      wire()
      let d = null, error = false
      try {
        const r = await fetch(`/api/ships?op=terminal&key=${encodeURIComponent(p.k)}&from=${months[0]}&to=${months[months.length - 1]}&summary=1`)
        d = r.ok ? await r.json() : null; error = !d
      } catch { error = true }
      if (terminalPopupRef.current !== popup) return
      popup.setHTML(terminalPopupHTML(p, { months, summary: d, error }))
      wire()
    }
    const unpick = registerPicker('terminals', pick)
    return () => { unpick(); terminalPopupRef.current?.remove() }
  }, [mapReady, portsOn, trackMonths])

  // ─── Projects that would add vessel traffic (Friends' 2026 projections) ─────
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady || !map.style?._loaded) return
    const on = projectsOn && portsOn
    if (!on && !map.getLayer('projects-pt')) return
    if (on && !terminalsData) return
    const at = new Map((terminalsData?.features || []).map((f) => [f.properties.k, f.geometry.coordinates]))
    const ring = RBT2_OUTLINE.features[0].geometry.coordinates[0]
    const where = (pj) => (pj.terminalKey ? at.get(pj.terminalKey)
      : pj.position?.basis === 'place' ? [pj.position.lon, pj.position.lat]
      : pj.position?.basis === 'outline' ? [ring.reduce((a, q) => a + q[0], 0) / ring.length, ring.reduce((a, q) => a + q[1], 0) / ring.length] : null)
    const pts = { type: 'FeatureCollection', features: PROJECTS.projects.map((pj) => {
      const c = where(pj)
      return c ? { type: 'Feature', geometry: { type: 'Point', coordinates: c }, properties: { id: pj.id, n: pj.n } } : null
    }).filter(Boolean) }
    if (!map.getSource('projects')) {
      map.addSource('projects-outline', { type: 'geojson', data: RBT2_OUTLINE })
      map.addLayer({ id: 'projects-fill', type: 'fill', source: 'projects-outline', paint: { 'fill-color': PROJECT_HUE, 'fill-opacity': 0.2 } })
      map.addLayer({ id: 'projects-line', type: 'line', source: 'projects-outline', paint: { 'line-color': PROJECT_HUE, 'line-width': 1.6, 'line-dasharray': [3, 2] } })
      map.addSource('projects', { type: 'geojson', data: pts })
      map.addLayer({ id: 'projects-pt', type: 'circle', source: 'projects', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 8, 11, 11],
        'circle-color': PROJECT_HUE, 'circle-stroke-color': '#0a0e17', 'circle-stroke-width': 1.5,
        'circle-translate': PROJECT_NUDGE } })
      map.addLayer({ id: 'projects-n', type: 'symbol', source: 'projects', layout: { 'text-field': ['to-string', ['get', 'n']],
        'text-size': ['interpolate', ['linear'], ['zoom'], 5, 10, 11, 12], 'text-font': ['DIN Pro Bold', 'Arial Unicode MS Bold'], 'text-allow-overlap': true },
        paint: { 'text-color': '#0a0e17', 'text-translate': PROJECT_NUDGE } })
    } else map.getSource('projects').setData(pts)
    for (const id of ['projects-fill', 'projects-line', 'projects-pt', 'projects-n']) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none')
  }, [mapReady, styleVersion, projectsOn, portsOn, terminalsData])
  const projectPopupRef = useRef(null)
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady || !projectsOn || !portsOn) return
    const hitAt = (pt) => {
      const live = ['projects-pt', 'projects-fill'].filter((l) => map.getLayer(l))
      return live.length ? map.queryRenderedFeatures([[pt.x - 6, pt.y - 6], [pt.x + 6, pt.y + 6]], { layers: live })[0] : null
    }
    const pick = (e) => {
      const f = hitAt(e.point)
      const pj = f && PROJECTS.projects.find((x) => x.id === (f.properties.id || 'rbt2'))
      if (!pj) return []
      return [{ layer: f.layer.id, label: pj.name, kind: 'Project that would add traffic', color: PROJECT_HUE, open: () => {
        projectPopupRef.current?.remove()
        const tName = (terminalsData?.features || []).find((t) => t.properties.k === pj.terminalKey)?.properties.n
        const popup = keepPopupOnMap(new mapboxgl.Popup({ offset: 10, maxWidth: '320px' }).setLngLat(e.lngLat).setHTML(projectPopupHTML(pj, tName)).addTo(map))
        popup.getElement()?.querySelector('[data-terminal]')?.addEventListener('click', () => {
          popup.remove(); setPortId(null); setVesselId(null); setPickerOpen(false); setBackToPort(null)
          setTerminalKey(pj.terminalKey); setTerminalFolded(false); setTerminalTab('ships'); setTerminalMonth(null); setAnchorageKey(null)
        })
        projectPopupRef.current = popup
      } }]
    }
    const onMove = (e) => { if (hitAt(e.point)) map.getCanvas().style.cursor = 'pointer' }
    const unpick = registerPicker('projects', pick)
    map.on('mousemove', onMove)
    return () => { unpick?.(); map.off('mousemove', onMove); projectPopupRef.current?.remove() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady, projectsOn, portsOn, terminalsData])

  // ─── Anchorage areas (Josh 2026-09-30; src/ships/anchoragePopup.js, lib/ships/anchorageCard.js) ─────────────
  // Inside the Ports & terminals row: outlines from zoom 8 (loaded once, the first time the map is that close), a click inside
  // one opens its popup: also-known-as names and the stays EarthAtlas counted from MarineCadastre AIS. Tracks, dark cells,
  // ports, terminals and facilities take the click first; anchorages win over protected areas (the smaller, specific area).
  const [anchoragesData, setAnchoragesData] = useState(null)
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady || !portsOn || anchoragesData) return
    let dead = false
    const load = () => {
      if (dead || map.getZoom() < ANCHORAGE_MINZOOM - 1) return
      dead = true
      fetch('/api/ships?op=anchoragesLayer').then((r) => (r.ok ? r.json() : null)).then((d) => d && setAnchoragesData(d)).catch(() => {})
    }
    load()
    map.on('moveend', load)
    return () => { dead = true; map.off('moveend', load) }
  }, [mapReady, portsOn, anchoragesData])
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady || !anchoragesData) return
    if (!map.style?._loaded) {
      const t = setTimeout(() => setStyleVersion((n) => n + 1), 200)
      return () => clearTimeout(t)
    }
    const layers = map.getStyle().layers
    const below = layers.find((l) => l.id.startsWith('shiptrk') || l.id === 'gfw-dark-fill' || l.id.startsWith('ports-'))?.id || layers.find((l) => l.type === 'symbol')?.id
    if (!map.getSource(ANCHORAGE_SRC)) {
      map.addSource(ANCHORAGE_SRC, { type: 'geojson', data: anchoragesData })
      map.addLayer({ id: ANCHORAGE_FILL, type: 'fill', source: ANCHORAGE_SRC, minzoom: ANCHORAGE_MINZOOM,
        paint: { 'fill-color': ANCHORAGE_COLOR, 'fill-opacity': ['case', ['has', 'x'], 0.02, 0.07] } }, below)
      map.addLayer({ id: ANCHORAGE_LINE, type: 'line', source: ANCHORAGE_SRC, minzoom: ANCHORAGE_MINZOOM, layout: { 'line-join': 'round' },
        paint: { 'line-color': ANCHORAGE_COLOR, 'line-opacity': 0.8, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.8, 12, 1.6],
          'line-dasharray': ['case', ['==', ['get', 'l'], 'n'], ['literal', [1, 2]], ['has', 'x'], ['literal', [0.5, 3]], ['literal', [3, 2]]] } }, below)
      map.addLayer({ id: ANCHORAGE_LABEL, type: 'symbol', source: ANCHORAGE_SRC, minzoom: ANCHORAGE_LABEL_MINZOOM,
        layout: { 'text-field': ['get', 'n'], 'text-size': 12.5, 'text-max-width': 10, 'text-optional': true, 'text-font': ['DIN Pro Medium', 'Arial Unicode MS Regular'] },
        paint: { 'text-color': ANCHORAGE_COLOR, 'text-halo-color': '#0a0e17', 'text-halo-width': 1.4 } })
    } else if (below) { map.moveLayer(ANCHORAGE_FILL, below); map.moveLayer(ANCHORAGE_LINE, below) }
    if (map.getLayer(ANCHORAGE_LABEL)) map.moveLayer(ANCHORAGE_LABEL)
    for (const id of [ANCHORAGE_FILL, ANCHORAGE_LINE, ANCHORAGE_LABEL]) map.setLayoutProperty(id, 'visibility', portsOn ? 'visible' : 'none')
  }, [mapReady, styleVersion, anchoragesData, portsOn, trackMonths, portsData])
  const anchoragePopupRef = useRef(null)
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady || !portsOn) return
    // Each anchorage under the click (its name or its area): anchorages before no-anchoring areas, then smallest first.
    const pick = (e) => {
      if (!map.getLayer(ANCHORAGE_FILL)) return []
      const label = portHit(map, e.point).filter((h) => h.layer.id === ANCHORAGE_LABEL)
      const hits = [...label, ...map.queryRenderedFeatures(e.point, { layers: [ANCHORAGE_FILL] })]
      const size = (f) => { if (f.geometry.type === 'Point') return 0
        const b = f.geometry.coordinates.flat(2); let a = Infinity, c = -Infinity, d = Infinity, g = -Infinity
        for (let k = 0; k < b.length; k += 2) { a = Math.min(a, b[k]); c = Math.max(c, b[k]); d = Math.min(d, b[k + 1]); g = Math.max(g, b[k + 1]) } return (c - a) * (g - d) }
      const seen = new Set()
      return hits.filter((f) => { if (seen.has(f.properties.k)) return false; seen.add(f.properties.k); return true })
        .sort((x, y) => (x.properties.x ? 1 : 0) - (y.properties.x ? 1 : 0) || size(x) - size(y))
        .map((f) => ({ layer: f.layer.id, label: f.properties.n || 'Anchorage',
          kind: f.properties.x ? 'No-anchoring area' : 'Anchorage', color: ANCHORAGE_COLOR, open: () => {
            // Opens the anchorage card (Josh 2026-10-07: the dark side card terminals and ports have, not a white popup).
            anchoragePopupRef.current?.remove()
            setPortId(null); setTerminalKey(null); setVesselId(null); setPickerOpen(false); setBackToPort(null)
            setAnchorageKey(f.properties.k); setAnchorageFolded(false); setAnchorageTab('ships')
          } }))
    }
    const onMove = (e) => {
      if (!map.getLayer(ANCHORAGE_FILL) || map.getCanvas().style.cursor === 'pointer') return
      if (map.queryRenderedFeatures(e.point, { layers: [ANCHORAGE_FILL] }).length) map.getCanvas().style.cursor = 'pointer'
    }
    const unpick = registerPicker('anchorages', pick)
    map.on('mousemove', onMove)
    return () => { unpick(); map.off('mousemove', onMove); anchoragePopupRef.current?.remove() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady, portsOn, trackMonths])

  // ─── Likely bunkering at anchorages (Josh 2026-10-18; lib/ships/bunkerEvents.js) ─────
  // A fuel badge in the anchorage hue at each anchorage with likely fuelings in the picked months; click → its Bunkering tab.
  const [bunkerAnch, setBunkerAnch] = useState(null)
  useEffect(() => {
    if (!portsOn || !trackMonths.length) return
    let dead = false
    fetch(`/api/ships?op=bunkerAnchorages&from=${trackMonths[0]}&to=${trackMonths[trackMonths.length - 1]}`)
      .then((r) => (r.ok ? r.json() : null)).then((d) => { if (!dead && d) setBunkerAnch(d) }).catch(() => {})
    return () => { dead = true }
  }, [portsOn, trackMonths])
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady || !anchoragesData || !bunkerAnch) return
    if (!map.style?._loaded) return
    const n = new Map(bunkerAnch.anchorages.map((x) => [x.k, x.n]))
    const pts = { type: 'FeatureCollection', features: anchoragesData.features.filter((f) => n.has(f.properties.k)).map((f) => {
      const c = f.geometry.coordinates.flat(Infinity)
      let w = Infinity, e = -Infinity, so = Infinity, no = -Infinity
      for (let i = 0; i < c.length; i += 2) { w = Math.min(w, c[i]); e = Math.max(e, c[i]); so = Math.min(so, c[i + 1]); no = Math.max(no, c[i + 1]) }
      return { type: 'Feature', geometry: { type: 'Point', coordinates: [(w + e) / 2, (so + no) / 2] }, properties: { k: f.properties.k, n: n.get(f.properties.k), name: f.properties.n } }
    }) }
    let dead = false
    addBadgeImage(map, 'anchorage-fuel', GLYPH.fuel, ANCHORAGE_COLOR).then(() => {
      if (dead || !map.style?._loaded) return
      if (map.getSource(BUNKER_SRC)) map.getSource(BUNKER_SRC).setData(pts)
      else {
        map.addSource(BUNKER_SRC, { type: 'geojson', data: pts })
        map.addLayer({ id: BUNKER_LAYER, type: 'symbol', source: BUNKER_SRC, minzoom: ANCHORAGE_MINZOOM,
          layout: { 'icon-image': 'anchorage-fuel', 'icon-size': ['interpolate', ['linear'], ['zoom'], 8, 0.75, 12, 1], 'icon-allow-overlap': true } })
      }
      map.setLayoutProperty(BUNKER_LAYER, 'visibility', portsOn ? 'visible' : 'none')
    })
    const pick = (e) => {
      const f = map.getLayer(BUNKER_LAYER) && map.queryRenderedFeatures(e.point, { layers: [BUNKER_LAYER] })[0]
      return f ? [{ layer: f.layer.id, label: f.properties.name || 'Anchorage', kind: 'Likely bunkering', color: ANCHORAGE_COLOR, open: () => {
        setPortId(null); setTerminalKey(null); setVesselId(null); setPickerOpen(false); setBackToPort(null)
        setAnchorageKey(f.properties.k); setAnchorageFolded(false); setAnchorageTab('bunkering')
      } }] : []
    }
    const onMove = (e) => { if (map.getLayer(BUNKER_LAYER) && map.queryRenderedFeatures(e.point, { layers: [BUNKER_LAYER] }).length) map.getCanvas().style.cursor = 'pointer' }
    const unpick = registerPicker('bunkering', pick)
    map.on('mousemove', onMove)
    return () => { dead = true; unpick(); map.off('mousemove', onMove) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady, styleVersion, anchoragesData, bunkerAnch, portsOn])

  // ─── A stop from the Ports tab on the map (Josh, 2026-09-27) ────────────────
  // Marker on GFW's stop point (the anchorage cell, not the exact berth), the ship's own track arriving
  // before and leaving after highlighted, the view fitted to them, and AIS silences around the stop named.
  const showStop = useCallback((v) => {
    const map = mapRef.current
    if (!map || !Number.isFinite(v.lat) || !Number.isFinite(v.lon)) return
    const s = Date.parse(v.start_at) / 1000, e = v.end_at ? Date.parse(v.end_at) / 1000 : s
    const month = String(v.start_at).slice(0, 7)
    const before = ownTracks.filter((f) => f.properties.t1 <= s + 3600).sort((a, b) => b.properties.t1 - a.properties.t1)[0]
    const after = ownTracks.filter((f) => f.properties.t0 >= e - 3600).sort((a, b) => a.properties.t0 - b.properties.t0)[0]
    const hrs = (h) => (h < 48 ? `${Math.round(h)} hours` : `${(h / 24).toFixed(1)} days`)
    const notes = []
    if (!trackMonths.includes(month)) notes.push(`${fmtMonth(month)} isn’t among the months shown, so the ship’s tracks around this stop aren’t drawn. Pick it under When.`)
    else {
      const gapIn = before ? (s - before.properties.t1) / 3600 : null, gapOut = after ? (after.properties.t0 - e) / 3600 : null
      if (!before) notes.push('No AIS track before this stop in the months shown.')
      else if (gapIn > 3) notes.push(`AIS was silent for ${hrs(gapIn)} before the ship arrived.`)
      if (!after) notes.push('No AIS track after this stop in the months shown.')
      else if (gapOut > 3) notes.push(`AIS was silent for ${hrs(gapOut)} after the ship left.`)
    }
    setPickedTrack(null)
    setStopFocus({ t0s: [before, after].filter(Boolean).map((f) => f.properties.t0) })
    stopMarkerRef.current?.remove()
    const el = document.createElement('div')
    el.className = styles.stopMarker
    const day = (t) => (t ? String(t).slice(0, 16).replace('T', ' ') : '?')
    const popup = new mapboxgl.Popup({ offset: 12, maxWidth: '290px' }).setHTML(
      `<div class="${styles.popup}">` +
      // Which ship: its name and IMO from the card, and the MMSI it was broadcasting on at this stop (GFW).
      (v.ship?.name ? `<div class="${styles.popupShipHead}">${escapeHtml(v.ship.name)}</div>` : '') +
      `<div class="${styles.popupMeta}">${[v.ship?.imo && `IMO ${escapeHtml(v.ship.imo)}`, (v.ssvid || v.ship?.mmsi) && `MMSI ${escapeHtml(v.ssvid || v.ship.mmsi)}`].filter(Boolean).join(' · ')}</div>` +
      `<div class="${styles.popupHead}" style="margin-top:8px">Stop · ${escapeHtml(v.stop_kind_text || 'port visit')}</div>` +
      `<div class="${styles.popupTitle}">${escapeHtml(v.title || v.port_label || 'Stop')}</div>` +
      `<div class="${styles.popupMeta}">${escapeHtml(day(v.start_at))} → ${escapeHtml(day(v.end_at))} UTC</div>` +
      notes.map((n) => `<div class="${styles.popupNote}">${escapeHtml(n)}</div>`).join('') +
      `<div class="${styles.popupNote}">The marker is Global Fishing Watch’s point for this anchorage (a grid cell about 0.5 km across), not the ship’s exact berth. A ship sitting still draws no track line.</div></div>`)
    stopMarkerRef.current = new mapboxgl.Marker({ element: el }).setLngLat([v.lon, v.lat]).setPopup(popup).addTo(map)
    stopMarkerRef.current.togglePopup()
    keepPopupOnMap(popup)
    // Fit to the stop plus the nearby ends of the arriving / leaving tracks (within 20 km); after a long
    // AIS silence those ends can be far away, so they don't count, and the view stays on the stop.
    const km = (c) => Math.hypot((c[0] - v.lon) * 111.32 * Math.cos((v.lat * Math.PI) / 180), (c[1] - v.lat) * 111.32)
    const near = [...(before ? before.geometry.coordinates.slice(-60) : []), ...(after ? after.geometry.coordinates.slice(0, 60) : [])].filter((c) => km(c) <= 20)
    const b = new mapboxgl.LngLatBounds([v.lon - 0.01, v.lat - 0.006], [v.lon + 0.01, v.lat + 0.006])
    near.forEach((c) => b.extend(c))
    map.fitBounds(b, { padding: clearOfOverlays(map, isMobile), maxZoom: 14, duration: 1200 })
  }, [ownTracks, trackMonths, isMobile])
  useEffect(() => () => { stopMarkerRef.current?.remove() }, [])
  useEffect(() => { setStopFocus(null); stopMarkerRef.current?.remove() }, [vesselId])

  const handlePlace = useCallback((r) => { flyToSearchResult(mapRef.current, r) }, [])
  // Our own places in the "Fly to a place" box, above Mapbox's (api op=places; Josh 2026-10-07): ports, terminals, anchorages and
  // facilities by name or another name. Picking one flies there (the canonical camera helper) and opens its card.
  const PLACE_KIND = { terminal: ['Terminal', 'poi', 14.5], anchorage: ['Anchorage', 'region', 13], facility: ['Facility', 'pin', 14], port: ['Port', 'city', 12.5] }
  const localPlaces = useCallback(async (text, { signal }) => {
    const r = await fetch(`/api/ships?op=places&q=${encodeURIComponent(text)}`, { signal })
    if (!r.ok) return []
    const { places } = await r.json()
    return (places || []).map((p) => ({ local: true, ...p, id: `${p.kind}:${p.id}`, placeId: p.id, typeLabel: PLACE_KIND[p.kind]?.[0] || p.kind,
      iconCat: PLACE_KIND[p.kind]?.[1] || 'pin', meta: [p.matched && `also called “${p.matched}”`, p.area].filter(Boolean).join(' · ') }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const pickPlace = useCallback((p) => {
    flyToSearchResult(mapRef.current, { lat: p.lat, lng: p.lon, zoom: PLACE_KIND[p.kind]?.[2] ?? 12 })
    setPortsOn(true); setVesselId(null); setPickerOpen(false); setBackToPort(null)
    setPortId(null); setTerminalKey(null); setAnchorageKey(null)
    if (p.kind === 'terminal') { setTerminalKey(p.placeId); setTerminalFolded(false); setTerminalTab('ships'); setTerminalMonth(null) }
    else if (p.kind === 'facility' && p.terminalKey) { setTerminalKey(p.terminalKey); setTerminalFolded(false); setTerminalTab('permits'); setTerminalMonth(null) }
    else if (p.kind === 'anchorage') { setAnchorageKey(p.placeId); setAnchorageFolded(false); setAnchorageTab('ships') }
    else if (p.kind === 'port') { setPortId(String(p.placeId)); setPortMonth(null); setPortFolded(false) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ─── Shareable URL ────────────────────────────────────────────────────────
  useEffect(() => {
    const sp = new URLSearchParams()
    if (!identityOn) sp.set('id', '0')
    if (!tracksOn) sp.set('tr', '0')
    if (LIVE_MODE) sp.set('live', '1')
    if (darkOn) sp.set('dk', '1')
    if (mpaOn) sp.set('mp', '1')
    if (srkwOn) sp.set('ch', '1')
    if (slicksOn) sp.set('sl', '1')
    if (offshoreOn) sp.set('of', '1')
    if (offshoreOn && offRemoved) sp.set('ofr', '1')
    if (slicksOn && slickKinds.length) sp.set('sk', slickKinds.join(','))
    if (slicksOn && slickDist !== NEAR_DEFAULT) sp.set('sd', String(slickDist))
    if (slicksOn && slickId) sp.set('slk', slickId)
    if (vesselId && ownAllYears) sp.set('oy', 'a')
    if (!portsOn) sp.set('pt', '0')
    if (ghProto) sp.set('gh', ghProto)
    if (terminalKey) { sp.set('tl', terminalKey); if (terminalFolded) sp.set('tf', '1'); if (terminalTab !== 'ships') sp.set('tb', terminalTab) }
    if (anchorageKey) { sp.set('an', anchorageKey); if (anchorageFolded) sp.set('af', '1'); if (anchorageTab !== 'ships') sp.set('ab', anchorageTab) }
    if (portId) { sp.set('pc', portId); if (portMonth) sp.set('pm', portMonth); if (portFolded) sp.set('pf', '1'); if (portTab !== 'traffic') sp.set('pk', portTab) }
    if (trackSel[0] !== defaultSel[0] || trackSel[1] !== defaultSel[1]) {
      const [a, b] = trackSel
      sp.set('tm', a === b ? a : `${a}_${b}`)
    }
    if (!trackKinds.length) sp.set('tk', 'all')
    else if (trackKinds.join(',') !== DEFAULT_TRACK_KINDS.join(',')) sp.set('tk', trackKinds.join(','))
    if (trackClasses.length) sp.set('tc', trackClasses.join(','))
    if (scrubOnly) sp.set('sc', '1')
    if (termShips) sp.set('ts', termShips.key)
    if (projectsOn && portsOn) sp.set('pj', '1')
    if (vesselId) sp.set('v', vesselId)
    if (vesselId && cardTab !== 'overview') sp.set('ct', cardTab)
    if (vesselId && cardFolded) sp.set('cf', '1')
    if (query.trim()) sp.set('q', query.trim())
    if (kinds.length) sp.set('k', kinds.join(','))
    if (basemap !== 'satellite') sp.set('bm', basemap)
    writePhoto(sp, photos.photo)
    writeSeafloor(sp, seafloor)
    if (mapView) { sp.set('lat', mapView.lat.toFixed(3)); sp.set('lng', mapView.lng.toFixed(3)); sp.set('z', mapView.zoom.toFixed(1)) }
    writeUrlQuery(sp.toString())
    if (mapReady) scheduleViewCard(captureShareImage)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectsOn, photos.photo, seafloor.on, seafloor.available, termShips?.key, identityOn, tracksOn, darkOn, mpaOn, srkwOn, slicksOn, offshoreOn, offRemoved, slickKinds, slickDist, slickId, ownAllYears, portsOn, portId, portMonth, portFolded, portTab, terminalKey, terminalFolded, terminalTab, anchorageKey, anchorageFolded, anchorageTab, trackSel, trackKinds, trackClasses, scrubOnly, vesselId, cardTab, cardFolded, query, kinds, basemap, mapView, mapReady])

  const toggleIdentity = () => {
    const next = !identityOn
    setIdentityOn(next)
    setPickerOpen(next && !vesselId) // turning on with nothing picked → open the search
  }
  const pickShip = (r) => { setPortId(null); setTerminalKey(null); setBackToPort(null); fitToOwnRef.current = true; setPickedTrack(null); setVesselName(r.latest?.name?.value || null); setVesselId(r.id); setPickerOpen(false) }

  if (!MAPBOX_TOKEN) return <div className={styles.tokenError}>Missing <code>VITE_MAPBOX_TOKEN</code>.</div>

  const activeCount = (identityOn ? 1 : 0) + (tracksOn && allTrackMonths.length ? 1 : 0) + (darkOn ? 1 : 0) + (mpaOn ? 1 : 0) + (srkwOn ? 1 : 0) + (slicksOn ? 1 : 0) + (offshoreOn ? 1 : 0) + (portsOn ? 1 : 0)
  return (
    <div className={styles.container}>
      <div className={styles.mapWrap} ref={containerRef} />
      <canvas className={styles.fossilCanvas} ref={fossilCanvasRef} aria-hidden="true" />
      {mapReady && <ZoomIndicator map={mapRef.current} />}
      {LIVE_MODE && mapReady && <LiveShips map={mapRef.current} mapReady={mapReady} styleVersion={styleVersion} openShipRef={openShipRef} tipClass={styles.hoverTip} registerPicker={registerPicker} />}
      {ghProto && (
        <div style={{ position: 'absolute', left: '50%', bottom: 28, transform: 'translateX(-50%)', zIndex: 5, maxWidth: 'min(640px, calc(100vw - 32px))',
          background: 'rgba(10,14,23,0.88)', color: '#e5e7eb', border: `1px solid ${GH_COLOR}`, borderRadius: 8, padding: '6px 10px', font: '12px/1.4 system-ui, sans-serif' }}>
          <b style={{ color: GH_COLOR }}>DEV PROTOTYPE ({ghProto === 'routed' ? 'water-routed' : 'raw straight lines'}):</b>{' '}
          <a href="https://globalfishingwatch.org/our-apis/" target="_blank" rel="noopener" style={{ color: GH_COLOR }}>Global Fishing Watch hourly positions (prototype)</a>,
          {' '}Aug 2026 (Salish Sea: Jun 2026, to compare with our yellow NOAA tracks). Powered by Global Fishing Watch.
          {ghProto === 'routed' && <> Dashed = path between hourly positions estimated along the water (EarthAtlas), using coastlines from{' '}
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener" style={{ color: GH_COLOR }}>© OpenStreetMap contributors</a>,{' '}
            <a href="https://arcgis.dnr.alaska.gov/arcgis/rest/services/OpenData/Physical_AlaskaCoast/MapServer/4" target="_blank" rel="noopener" style={{ color: GH_COLOR }}>Alaska Department of Natural Resources</a> and{' '}
            <a href="https://open.canada.ca/data/en/dataset/a4b190fe-e090-4e6d-881e-b87956c07977" target="_blank" rel="noopener" style={{ color: GH_COLOR }}>Natural Resources Canada, National Hydro Network</a>.</>}
        </div>
      )}

      <SiteBrand styles={styles}>
        <span className={styles.subBadge}>Ships</span>
      </SiteBrand>

      {/* Search — the universal place search, as on every EarthAtlas map */}
      <MapSearch className={styles.searchBox}>
        <GeoSearch
          placeholder="Fly to a place on the globe…"
          proximity={() => {
            const m = mapRef.current
            if (!m) return undefined
            try { const c = m.getCenter(); return { lng: c.lng, lat: c.lat } } catch { return undefined }
          }}
          onSelect={handlePlace}
          localSuggest={localPlaces}
          onLocalSelect={pickPlace}
        />
      </MapSearch>

      {/* Ships pill — /inmotion's MeasurePicker construct; the card hangs under it.
          (Track months and kinds live in the left panel, under Ship tracks.) */}
      {identityOn && (
        <ShipPicker onShowKind={(f) => {
          // "Show all oil tankers on the map" (search → the same exact-kind track filter as the left panel).
          setTracksOn(true); setPickerOpen(false)
          if (f.classes?.length) { setTrackKinds(Object.entries(KIND_GROUPS).filter(([, gs]) => gs.includes(f.group)).map(([k]) => k).slice(0, 1)); setTrackClasses(f.classes) }
          else { setTrackClasses([]); setTrackKinds(Object.entries(KIND_GROUPS).filter(([, gs]) => gs.includes(f.group)).map(([k]) => k).slice(0, 1)) }
        }}
         shipName={vesselId ? vesselName : null} query={query} onQuery={setQuery} kinds={kinds} onKinds={setKinds}
          onPick={pickShip} open={pickerOpen} onOpen={setPickerOpen}>
          {!vesselId && trackNote && (
            <div className={styles.trackNote} role="status">{trackNote}{' '}
              <button type="button" className={styles.inlineLink} onClick={() => setTrackNote(null)}>dismiss</button>
            </div>
          )}
          {vesselId && backToPort && (
            <button type="button" className={styles.trackNote} style={{ textAlign: 'left', cursor: 'pointer' }}
              onClick={() => { if (backToPort.slick) { setSlicksOn(true); setSlickShown(null); setSlickId(backToPort.id) } else if (backToPort.anchorage) setAnchorageKey(backToPort.id); else if (backToPort.terminal) setTerminalKey(backToPort.id); else setPortId(backToPort.id); setVesselId(null); setBackToPort(null) }}>← Back to the {backToPort.slick ? 'oil slick' : backToPort.anchorage ? 'anchorage' : backToPort.terminal ? 'terminal' : 'port'} card{backToPort.slick ? '' : `: ${backToPort.name}`}</button>
          )}
          {vesselId && (
            <VesselCard vesselId={vesselId} tab={cardTab} onTab={setCardTab} folded={cardFolded} onFold={setCardFolded}
              onClose={() => { setBackToPort(null); setVesselId(null); setVesselName(null); setMmsiPeriods([]); setCardTab('overview'); setCardFolded(false); setPickedTrack(null) }}
              onSelectVessel={(id) => setVesselId(id)}
              tracksControl={identityOn && (
                <div className={styles.ownYears} role="group" aria-label="This ship's tracks">
                  <span>Tracks:</span>
                  {[[true, 'All years'], [false, 'Selected months']].map(([all, label]) => (
                    <button key={label} type="button" aria-pressed={ownAllYears === all}
                      className={ownAllYears === all ? styles.ownYearsOn : styles.ownYearsBtn}
                      onClick={() => { if (ownAllYears !== all) { fitToOwnRef.current = true; setOwnAllYears(all) } }}>{label}</button>
                  ))}
                  {ownLoading && <span className={styles.ownYearsNote}><LoadingInline kind="quick" size={11} /></span>}
                </div>
              )}
              onShowPlace={showStop}
              onShowSlick={showSlick}
              getMap={() => mapRef.current}
              onLoaded={(v) => {
                setVesselName(currentIdentity(v).name?.value_raw || 'Unnamed vessel')
                const len = v.assertions.filter((a) => a.attribute === 'length_m' && Number(a.value_norm) > 0)
                  .sort((x, y) => String(y.to || '9999').localeCompare(String(x.to || '9999')))[0]
                const c = v.classification
                // The same wording as the card's "Kind of ship" line (VesselCard TypeLine).
                const kindLabel = !c || !c.group || c.group === 'unknown' ? null
                  : c.class && !String(c.class).endsWith('_unspecified') ? `${c.groupLabel} · ${c.classLabel}` : c.groupLabel
                setVesselShape({ group: c?.group || null, cls: c?.class || null, lengthM: len ? Number(len.value_norm) : null, kindLabel })
                const secs = (x) => (x ? Math.floor(new Date(x).getTime() / 1000) : null)
                setMmsiPeriods(v.assertions.filter((a) => a.attribute === 'mmsi' && /^\d{9}$/.test(a.value_norm) && a.period_kind !== 'unknown')
                  .map((a) => ({ mmsi: Number(a.value_norm), from: secs(a.from), to: secs(a.to) })))
              }} />
          )}
        </ShipPicker>
      )}

      {portId && !vesselId && trackMonths.length > 0 && (
        <div className={styles.portWrap}>
          <PortCard portId={portId} months={trackMonths} month={portMonth} onMonth={setPortMonth} folded={portFolded} onFold={setPortFolded}
            tab={portTab} onTab={setPortTab}
            onClose={() => { setPortId(null); setPortMonth(null); setPortFolded(false); setPortTab('traffic') }}
            onOpenPort={(id) => { setPortId(id); setPortMonth(null) }}
            onSelectVessel={(id) => {
              const name = document.querySelector('[aria-label="Port card"] [class*="vesselName"]')?.firstChild?.textContent?.trim() || 'port'
              setBackToPort({ id: portId, name }); setIdentityOn(true); setPickerOpen(false); setVesselName(null); setPickedTrack(null)
              fitToOwnRef.current = true; setVesselId(id)
            }} />
        </div>
      )}

      {terminalKey && !portId && !vesselId && trackMonths.length > 0 && (
        <div className={styles.portWrap}>
          <TerminalCard terminalKey={terminalKey} months={trackMonths} month={terminalMonth} onMonth={setTerminalMonth}
            shipsShown={termShips?.key === terminalKey}
            onShowShips={(sel) => { setTermShips(sel); if (sel) setTracksOn(true) }}
            autoLocate={terminalKey === initial.tl && initial.lat == null}
            folded={terminalFolded} onFold={setTerminalFolded} tab={terminalTab} onTab={setTerminalTab}
            onLocate={(pts) => {
              // "Show on map" (Josh 2026-10-06): fit the terminal's berths (and, from the Permits tab, its refinery) clear of the card.
              const map = mapRef.current
              if (!map || !pts.length) return
              const b = new mapboxgl.LngLatBounds()
              for (const [lon, lat] of pts) b.extend([lon - 0.004, lat - 0.0025]).extend([lon + 0.004, lat + 0.0025])
              map.fitBounds(b, { padding: clearOfOverlays(map, isMobile), maxZoom: 15, duration: 1200 })
            }}
            onClose={() => { setTerminalKey(null); setTerminalFolded(false); setTerminalTab('ships'); setTerminalMonth(null) }}
            onSelectVessel={(id) => {
              const name = document.querySelector('[aria-label="Terminal card"] [class*="vesselName"]')?.firstChild?.textContent?.trim() || 'terminal'
              setBackToPort({ id: terminalKey, name, terminal: true }); setIdentityOn(true); setPickerOpen(false); setVesselName(null); setPickedTrack(null)
              fitToOwnRef.current = true; setVesselId(id)
            }} />
        </div>
      )}

      {slickId && !vesselId && (
        <div className={styles.portWrap}>
          <SlickCard id={slickId} data={slickData} error={slickErr} dist={slickDist} onDist={setSlickDist}
            shown={slickShown} onShow={setSlickShown} radarOn={slickRadar} onRadar={setSlickRadar}
            folded={slickFolded} onFold={setSlickFolded} onClose={() => setSlickId(null)}
            onLocate={() => { fittedRef.current = null; setSlickData((d) => (d ? { ...d } : d)) }}
            onOpenShip={(mmsi) => {
              const at = slickData?.near?.slick?.at
              if (!at) return
              const id = slickId
              setBackToPort({ slick: true, id, name: 'oil slick' })
              setSlickId(null)
              openShipRef.current?.(Number(mmsi), Math.floor(Date.parse(at) / 1000), at.slice(0, 7), null, id)
            }} />
        </div>
      )}

      {anchorageKey && !portId && !vesselId && !terminalKey && trackMonths.length > 0 && (
        <div className={styles.portWrap}>
          <AnchorageCard anchorageKey={anchorageKey} months={trackMonths} folded={anchorageFolded} onFold={setAnchorageFolded} tab={anchorageTab} onTab={setAnchorageTab}
            onLocate={() => {
              const map = mapRef.current
              const fs = map?.querySourceFeatures(ANCHORAGE_SRC, { filter: ['==', ['get', 'k'], anchorageKey] }) || []
              if (!fs.length) return
              const b = new mapboxgl.LngLatBounds()
              for (const f of fs) for (const c of f.geometry.coordinates.flat(2).reduce((acc, v, k, arr) => (k % 2 ? acc : [...acc, [v, arr[k + 1]]]), [])) b.extend(c)
              map.fitBounds(b, { padding: clearOfOverlays(map, isMobile), maxZoom: 15, duration: 1200 })
            }}
            onClose={() => { setAnchorageKey(null); setAnchorageFolded(false); setAnchorageTab('ships') }}
            onSelectVessel={(id) => {
              const name = document.querySelector('[aria-label="Anchorage card"] [class*="vesselName"]')?.firstChild?.textContent?.trim() || 'anchorage'
              setBackToPort({ id: anchorageKey, name, anchorage: true }); setIdentityOn(true); setPickerOpen(false); setVesselName(null); setPickedTrack(null)
              fitToOwnRef.current = true; setVesselId(id)
            }} />
        </div>
      )}

      <BasemapMenu basemaps={BASEMAPS} basemap={basemap} onBasemap={setBasemap} photos={photos} className={styles.basemapMenu} />
      <ImageryLine photos={photos} mapRef={mapRef} />

      {mapReady && <ShareControl capture={captureShareImage} className={styles.shareCtl} />}
      {/* Record a clip of this view: pans, zooms, clicks, popups and pins (components/clip). Credits follow the layers that are on. */}
      {mapReady && (
        <MapClip mapRef={mapRef} label="Ships" photos={photos}
          sources={() => [
            tracksOn && 'Ship tracks: NOAA MarineCadastre, Global Fishing Watch, aisstream.io, Open Waters AIS',
            portsOn && 'Ports: NGA World Port Index',
            darkOn && 'Dark vessels: Global Fishing Watch',
            slicksOn && 'Oil slicks: SkyTruth Cerulean',
            offshoreOn && 'Offshore facilities: BOEM, EMODnet, USGS',
            mpaOn && 'Protected areas: NOAA MPA Inventory',
            srkwOn && 'Orca critical habitat: NOAA Fisheries, Fisheries and Oceans Canada',
          ].filter(Boolean)} />
      )}

      {/* Icon dock — default navigation on every screen size (as /inmotion). */}
      {((!isMobile && !panelOpen) || (isMobile && mobileView === 'dock')) && (
        <div ref={dockRef} id="ships-dock" data-ea-left-nav="" style={{ '--dock-cols': dockCols }} className={`${styles.dock} ${isMobile ? styles.dockMobile : ''}`} role="toolbar" aria-label="Ship data">
          <div className={styles.dockTitle}>I want to see…</div>
          <div className={styles.dockMeta}>
            <span className={styles.countChip}>{activeCount} on</span>
            <div className={styles.dockCtl}>
              {isMobile && <button type="button" className={styles.dockBtnSm} onClick={() => setMobileView('pill')} aria-label="Hide icons">«</button>}
              <button type="button" className={styles.dockBtnSm} onClick={() => { if (isMobile) setMobileView('drawer'); else setPanelOpen(true) }} aria-label="Expand panel">▸</button>
            </div>
          </div>
          {/* One flat list in the panel's order (Josh 2026-09-27): Ship tracks, Ports, Protected areas, Ship identity, Dark vessels, Oil slicks. */}
          <div className={styles.dockGroup}>
            <div className={styles.dockGrid}>
              {[
                allTrackMonths.length > 0 && [TRACKS, tracksOn, () => setTracksOn((o) => !o)],
                [PORTS, portsOn, () => setPortsOn((o) => !o)],
                [MPA, mpaOn, () => setMpaOn((o) => !o)],
                [SRKW, srkwOn, () => setSrkwOn((o) => !o)],
                [IDENTITY, identityOn, toggleIdentity],
                [DARK, darkOn, () => setDarkOn((o) => !o)],
                [SLICKS, slicksOn, () => setSlicksOn((o) => !o)],
                [OFFSHORE, offshoreOn, () => setOffshoreOn((o) => !o)],
              ].filter(Boolean).map(([def, on, toggle]) => (
                <button key={def.id || def.name} type="button" className={`${styles.dockBtn} ${on ? styles.dockOn : ''}`}
                  style={on ? hueStyle(def.hue) : undefined} onClick={toggle} aria-pressed={on} aria-label={def.name}>
                  <Icon svg={def.iconSvg} size={isMobile ? 16 : 19} />
                  {on && <span className={styles.liveDotHue} aria-hidden="true" />}
                  {!isMobile && <span className={styles.dockTip} aria-hidden="true">{def.name} <span>· {def.sub}</span></span>}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      {isMobile && mobileView === 'pill' && (
        <button type="button" className={styles.pill} onClick={() => setMobileView('dock')} aria-label="Show ship data">
          <Icon svg={SHIP_ICON} size={20} />
          {activeCount > 0 && <span className={styles.pillBadge}>{activeCount}</span>}
        </button>
      )}

      {(!isMobile || mobileView === 'drawer') && (
        <MapSheet id="ships-panel" title="I want to see…" summary={`${activeCount} on`}
          className={`${styles.panel} ${!isMobile && !panelOpen ? styles.panelHidden : ''}`}
          desktopCollapsible={false}
          onSnapChange={(snap) => { if (isMobile && snap === 'peek' && mobileView === 'drawer') setMobileView('dock') }}>
          <div className={styles.panelHead}>
            <span className={styles.dockTitle}>I want to see…</span>
            <span className={styles.countChip}>{activeCount} on</span>
            <button className={styles.panelCollapse} onClick={() => { if (isMobile) setMobileView('dock'); else setPanelOpen(false) }} aria-label="Back to icon bar" title="Back to icon bar">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <polyline points="15 18 9 12 15 6" />
              </svg>
            </button>
          </div>
          {(panelOpen || isMobile) && (
            <div className={styles.panelBody}>
              {/* Shared panel standard (src/components/panel): name toggles, ⌄ = options, Legend turndown, (i) = about + sources. */}
              {/* One flat list in Josh's order (2026-09-27): Ship tracks, Ports, Protected areas, Ship identity, Dark vessels. */}
              {/* The months drive tracks, dark vessels and port cards, so the picker sits above every row, always visible (Josh 2026-09-27). */}
              {allTrackMonths.length > 0 && (
                <div className={styles.panelWhen} title="Applies to ship tracks, dark vessels and port cards">
                  <TrackMonths months={allTrackMonths} range={trackRange} onRange={setTrackRange} styles={styles} cap={TRACK_MONTH_CAP} />
                </div>
              )}
                {allTrackMonths.length > 0 && (
                  <DatasetRow storageKey="ships.tracks" name={TRACKS.name} sub={TRACKS.sub} hue={TRACKS.hue}
                    icon={<Icon svg={TRACKS.iconSvg} size={16} />} on={tracksOn} onToggle={() => setTracksOn((o) => !o)}
                    controls={<>
                      <div className={styles.kindFilter}>
                        <div className={styles.fieldLabel}>Kind of ship</div>
                        <div className={styles.chipRow}>
                          <button type="button" className={!trackKinds.length ? styles.chipTrack : styles.chip} onClick={() => { setTrackKinds([]); setTrackClasses([]) }}>Every kind</button>
                          {TRACK_KINDS.map(([k, name]) => (
                            <button key={k} type="button" className={trackKinds.includes(k) ? styles.chipTrack : styles.chip}
                              onClick={() => {
                                const next = trackKinds.includes(k) ? trackKinds.filter((x) => x !== k) : [...trackKinds, k]
                                setTrackKinds(next)
                                // Exact kinds only live under a picked group: drop any whose group is no longer picked.
                                const keep = next.flatMap((x) => KIND_GROUPS[x] || [])
                                setTrackClasses((cs) => cs.filter((c) => keep.includes(classTally?.find((x) => x.class === c)?.group)))
                              }}>{name}</button>
                          ))}
                        </div>
                        {classTally && trackKinds.length > 0 && (() => {
                          // Drill-down only (Josh 2026-09-27): a group's exact kinds appear once that group is picked.
                          const groups = trackKinds.flatMap((k) => KIND_GROUPS[k] || [])
                          const subs = classTally.filter((c) => c.n > 0 && groups.includes(c.group))
                          if (!subs.length) return null
                          return <>
                            <div className={styles.fieldLabel} style={{ marginTop: 8 }}>Narrow to</div>
                            <div className={styles.chipRow}>
                              {subs.map((c) => (
                                <button key={c.class} type="button" className={trackClasses.includes(c.class) ? styles.chipTrack : styles.chip}
                                  onClick={() => setTrackClasses(trackClasses.includes(c.class) ? trackClasses.filter((x) => x !== c.class) : [...trackClasses, c.class])}>
                                  {c.label.replace(/\s*\(.*\)$/, '')}{inView?.cls && <> <span className={styles.chipCount}>{(inView.cls[c.class] || 0).toLocaleString()}</span></>}
                                </button>
                              ))}
                            </div>
                          </>
                        })()}
                        {trackClasses.length > 0 && (
                        <div className={styles.legendNoteText}>
                          <>{inView?.selected != null ? `${inView.selected.toLocaleString()} ${inView.selected === 1 ? 'ship' : 'ships'} with tracks in view` : inView?.uncountable ? 'Zoom in to count the ships in view' : '…'}{classesZoomedOut && ' (whole group outside the Salish Sea until you zoom in, for months before 2024)'}.{' '}
                                <button type="button" className={styles.inlineLink} onClick={() => setTrackClasses([])}>Clear</button></>
                        </div>)}
                        {termShips && (
                          <div className={styles.legendNoteText} style={{ marginTop: 8 }}>
                            Only ships that called at <b>{termShips.name || 'this terminal'}</b> in these months
                            {termShips.mmsis ? ` (${termShips.mmsis.length.toLocaleString()} ${termShips.mmsis.length === 1 ? 'MMSI' : 'MMSIs'})` : ''}
                            {zoomedOutForKinds && ' (zoom in outside the Salish Sea)'}.{' '}
                            <button type="button" className={styles.inlineLink} onClick={() => setTermShips(null)}>Show all ships</button>
                          </div>)}
                        <div className={styles.chipRow} style={{ marginTop: 8 }}>
                          <button type="button" className={scrubOnly ? styles.chipTrack : styles.chip} onClick={() => setScrubOnly((v) => !v)}
                            title="Only ships with an exhaust scrubber: notified to IMO by their flag (IMO GISIS), on the MEP Alliance scrubber lists, or declared to EPA in an active discharge permit. Combines with the kinds above.">
                            Scrubber-fitted{inView?.scrub != null && <> <span className={styles.chipCount}>{inView.scrub.toLocaleString()}</span></>}
                          </button>
                        </div>
                        {scrubOnly && (
                          <div className={styles.legendNoteText}>
                            {inView?.scrub != null ? `${inView.scrub.toLocaleString()} ${inView.scrub === 1 ? 'ship' : 'ships'} with tracks in view, of ` : ''}
                            {scrubMmsis ? scrubMmsis.vessels.toLocaleString() : '…'} scrubber-fitted ships on record: notified to{' '}
                            <a className={styles.sourceLink} href="https://gisis.imo.org/Public/MARPOL6/Notifications.aspx?Reg=4.2" target="_blank" rel="noopener noreferrer"
                              title={`IMO GISIS, MARPOL Annex VI Reg. 4.2 scrubber notifications by flag Administrations${scrubMmsis ? `: ${scrubMmsis.by.gisis.toLocaleString()} ships` : ''}`}>IMO</a>{' '}
                            or listed by{' '}
                            <a className={styles.sourceLink} href="https://www.mepalliance.org/list-of-scrubber-fitted-ships" target="_blank" rel="noopener noreferrer"
                              title={`MEP Alliance scrubber lists, reported by an advocacy group${scrubMmsis ? `: ${scrubMmsis.by.mep.toLocaleString()} ships (${scrubMmsis.by.both.toLocaleString()} also notified to IMO; ${scrubMmsis.by.mep_inferred.toLocaleString()} matched by name only, inferred)` : ''}`}>MEP Alliance</a>
                            {scrubMmsis?.by?.epa != null && <>{' '}or declared to{' '}
                              <a className={styles.sourceLink} href="https://vgpenoi.epa.gov/ords/vgpenoi/f?p=vgp:search" target="_blank" rel="noopener noreferrer"
                                title={`EPA Vessel General Permit filings, declared by the operator: ${scrubMmsis.by.epa.toLocaleString()} ships (${scrubMmsis.by.epa_only.toLocaleString()} on neither other list)`}>EPA</a></>}
                            {zoomedOutForKinds && ' (zoom in outside the Salish Sea)'}.{' '}
                            <button type="button" className={styles.inlineLink} onClick={() => setScrubOnly(false)}>Clear</button>
                            {' · '}<a className={styles.sourceLink} href={SCRUBBER_REPORT.path}>See the scrubber report →</a>
                          </div>
                        )}
                      </div>
                    </>}
                    legend={<>
                      {/* One row (panel must fit with every dataset on): the dashed swatch joins the track line when hourly data shows;
                          coverage detail + "Powered by Global Fishing Watch" live in (i) and the map attribution. */}
                      <LegendSwatchRow swatch={<span style={{ display: 'inline-flex', flexDirection: 'column', gap: 3 }}>
                        <span style={{ width: 18, height: 2, borderRadius: 1, background: TRACK_COLOR }} />
                        {gfwMonths.length > 0 && <span style={{ width: 18, height: 0, borderTop: `2px dashed ${TRACK_COLOR}`, opacity: 0.7 }} />}
                      </span>}>{gfwMonths.length > 0 ? 'Brighter = busier; dashed = estimated' : 'Ship tracks; busier lanes glow brighter'}</LegendSwatchRow>
                    </>}
                    info={<>
                      {gfwMonths.length > 0 && <>
                        Salish Sea: NOAA per-minute tracks to {fmtMonth(salishMonths[salishMonths.length - 1])}, then hourly positions
                        (<a href="https://globalfishingwatch.org" target="_blank" rel="noopener noreferrer">Powered by Global Fishing Watch</a>) until
                        NOAA publishes each month. The white dashed line on the map is where NOAA’s per-minute positions stop
                        (just north of Howe Sound, and off western Vancouver Island); beyond it, tracks and terminal visits come from
                        hourly positions only. BC and Alaska: hourly positions from Global Fishing Watch
                        ({fmtMonth(gfwMonths[0])}{gfwMonths.length > 1 ? ` – ${fmtMonth(gfwMonths[gfwMonths.length - 1])}` : ''}); dashed stretches are
                        EarthAtlas’s estimate of the path along the water between two hourly positions.{' '}
                      </>}
                      {aisMonths.length > 0 && <>
                        Since {fmtAisDay(aisInfoRef.current[aisMonths[0]]?.first || AIS_RECORDING_START)}, the Salish Sea also has per-minute tracks
                        from live AIS (<a href="https://aisstream.io" target="_blank" rel="noopener noreferrer">aisstream.io</a> through December 30, 2026,
                        and <a href={OPENWATERS_LICENSE_URL} target="_blank" rel="noopener noreferrer">Open Waters AIS</a>, recorded by EarthAtlas
                        and updated daily) for the months NOAA hasn’t published yet. They are thinner than NOAA’s in the Strait of Juan de Fuca and on
                        the outer coast, and where the hourly positions overlap them, the same ship can show twice.{' '}
                      </>}
                      US waters, {fmtMonth(allTrackMonths[0])} – {fmtMonth(allTrackMonths[allTrackMonths.length - 1])}, with more detailed
                      tracks in the Salish Sea for {fmtMonth(salishMonths[0])} – {fmtMonth(salishMonths[salishMonths.length - 1])}. Zoom in and
                      click a track for its ship; a picked ship’s own tracks show in cyan. The kinds under ⌄ come from the AIS type each ship
                      broadcasts (as NOAA publishes it); pick one to narrow it to exact kinds from registries, Wikimedia Commons and Coast Guard
                      records (ships no source names a kind for aren’t included). Tracks stay yellow; the kinds only filter. Data:{' '}
                      <a href={TRACKS.sourceUrl} target="_blank" rel="noopener noreferrer">{TRACKS.sourceName}</a>, public domain.
                    </>} />
                )}
                <DatasetRow storageKey="ships.ports" name={PORTS.name} sub={PORTS.sub} hue={PORTS.hue}
                  icon={<Icon svg={PORTS.iconSvg} size={16} />} on={portsOn} onToggle={() => setPortsOn((o) => !o)}
                  legend={<>
                    <LegendSwatchRow swatch={<span style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>{PORT_TIERS.slice(0, 3).map(([t, , r]) => (
                      <span key={t} style={{ width: r * 1.6, height: r * 1.6, borderRadius: '50%', background: PORT_HUE, border: '1px solid #0a0e17' }} />))}</span>}>
                      Harbor (bigger dot = bigger)
                    </LegendSwatchRow>
                    <LegendSwatchRow swatch={<span style={{ width: 8, height: 8, borderRadius: '50%', border: `1.6px solid ${PORT_HUE}` }} />}>
                      Port not in the World Port Index (shown from zoom 11.5)
                    </LegendSwatchRow>
                    <LegendSwatchRow swatch={<span style={{ width: 11, height: 11, borderRadius: '50%', background: 'rgba(244,63,94,0.55)', border: '1px solid #f43f5e' }} />}>
                      Refinery or oil &amp; gas site
                    </LegendSwatchRow>
                    <LegendSwatchRow swatch={<span style={{ display: 'inline-flex', width: 20, height: 20, borderRadius: '50%', background: '#0a0e17', border: `2px solid ${PORT_HUE}`, alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box' }}>
                      <Icon svg={TERMINAL_FAMILIES[0][1]} size={12} /></span>}>Terminal (badge = kind)</LegendSwatchRow>
                    {bunkerAnch?.anchorages?.length > 0 && <LegendSwatchRow swatch={<span style={{ display: 'inline-flex', width: 20, height: 20, borderRadius: '50%', background: '#0a0e17', border: `2px solid ${ANCHORAGE_COLOR}`, alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box' }}>
                      <Icon svg={GLYPH.fuel} size={12} /></span>}>Anchorage with likely bunkering</LegendSwatchRow>}
                    {projectsOn && <LegendSwatchRow swatch={<span style={{ display: 'inline-flex', width: 16, height: 16, borderRadius: '50%', background: PROJECT_HUE, border: '1.5px solid #0a0e17', color: '#0a0e17', fontSize: 9, fontWeight: 700, alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box' }}>1</span>}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>Project that would add traffic (Friends’ projections)
                        <a href={PROJECTS.source.url} target="_blank" rel="noopener noreferrer" title={PROJECTS.source.name}><img src={PROJECTS.source.logo} alt="Friends of the San Juans" style={{ height: 14, width: 'auto', verticalAlign: 'middle' }} /></a></span>
                    </LegendSwatchRow>}
                    <div className={styles.chipRow} style={{ marginTop: 4 }}>
                      <button type="button" aria-pressed={projectsOn} className={projectsOn ? styles.chipTrack : styles.chip} onClick={() => setProjectsOn((v) => !v)}
                        title={`The ${PROJECTS.projects.length} projects Friends of the San Juans projects would add ${PROJECTS.totals.increase.toLocaleString('en-US')} ocean-going transits a year`}>Projects that would add traffic</button>
                    </div>
                    {/* The kinds fold away (Josh 2026-09-28: the panel must fit without scrolling). */}
                    <LegendTurndown storageKey="ships.ports.terminalKinds" label={`Terminal kinds (${TERMINAL_FAMILIES.length})`}>
                      {TERMINAL_FAMILIES.map(([id, svg, label]) => (
                        <LegendSwatchRow key={id} swatch={<span style={{ display: 'inline-flex', width: 20, height: 20, borderRadius: '50%', background: '#0a0e17', border: `2px solid ${PORT_HUE}`, alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box' }}>
                          <Icon svg={svg} size={12} /></span>}>{label}</LegendSwatchRow>
                      ))}
                      <LegendSwatchRow swatch={<span style={{ display: 'inline-flex', width: 20, height: 20, borderRadius: '50%', background: '#0a0e17', border: `2px solid ${TERMINAL_MUTED_RING}`, opacity: 0.55, alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box' }}>
                        <Icon svg={TERMINAL_FAMILIES[1][1]} size={12} /></span>}>Faded: closed, idle or under construction</LegendSwatchRow>
                    </LegendTurndown>
                  </>}
                  info={<>
                    Every port in the World Port Index (smaller harbors appear as you zoom in), plus hollow rings for ports only Global Fishing
                    Watch or Climate TRACE knows. Click one for the ships that called there in the months picked above, its ship emissions and,
                    for big cargo ports, trade trends. Pink discs are Climate TRACE’s refineries, oil &amp; gas sites and coal mines, sized by what
                    they emitted; click one for its card. Round badges are EarthAtlas’s hand-checked Salish Sea terminals (oil, fuel, gas, chemicals,
                    coal, grain and other bulk); click one for the ships of a fitting kind that stopped there, its emissions and every source. A fuel badge on an anchorage marks likely
                    bunkering there in the months picked: a tug (a bunker barge has no AIS of its own) alongside an anchored ship for an hour or more,
                    found by EarthAtlas in MarineCadastre AIS; click it for each fueling. Data:{' '}
                    <a href={PORTS.sourceUrl} target="_blank" rel="noopener noreferrer">{PORTS.sourceName}</a>, public domain;
                    port visits <a href="https://globalfishingwatch.org" target="_blank" rel="noopener noreferrer">Powered by Global Fishing Watch</a> (CC BY-NC 4.0);{' '}
                    <a href={FOSSIL.sourceUrl} target="_blank" rel="noopener noreferrer">Climate TRACE</a> (CC BY 4.0).
                    {' '}<strong>Projects that would add traffic</strong>: the {PROJECTS.projects.length} projects in{' '}
                    <a href={PROJECTS.source.url} target="_blank" rel="noopener noreferrer">{PROJECTS.source.name}</a>, numbered by their
                    projected increase (+{PROJECTS.totals.increase.toLocaleString('en-US')} ocean-going transits a year in all, {PROJECTS.totals.pct}% above the {PROJECTS.totals.base2025.toLocaleString('en-US')} of 2025),
                    each at its terminal; Roberts Bank Terminal 2 is an approximate outline traced from Figure 2 of its{' '}
                    <a href={PROJECTS.outlineSource.url} target="_blank" rel="noopener noreferrer">draft project description</a>. NXTClean Fuels is on the Columbia River, outside this map’s area.
                  </>} />
                <DatasetRow storageKey="ships.mpa" name={MPA.name} sub={MPA.sub} hue={MPA.hue}
                  icon={<Icon svg={MPA.iconSvg} size={16} />} on={mpaOn} onToggle={() => setMpaOn((o) => !o)}
                  legend={<>
                    {/* One line while on (Josh 2026-09-28: the panel must fit without scrolling); the six levels fold away. */}
                    <LegendSwatchRow swatch={<span style={{ width: 36, height: 10, borderRadius: 2,
                      background: `linear-gradient(90deg, ${MPA_SHADES.map((c, i) => `${c}${Math.round((0.35 + i * 0.12) * 255).toString(16).padStart(2, '0')}`).join(', ')})` }} />}>
                      Deeper green = stricter protection
                    </LegendSwatchRow>
                    <LegendTurndown storageKey="ships.mpa.levels" label={`The ${MPA_LEVELS.length} levels`}>
                      {MPA_LEVELS.map(([k, name], i) => (
                        <LegendSwatchRow key={k} swatch={<span className={styles.mpaSwatch} style={{ background: MPA_SHADES[i], opacity: 0.35 + i * 0.12 }} />}>{name}</LegendSwatchRow>
                      ))}
                      <div className={styles.legendNoteText} style={{ marginTop: 2 }}>Least to most restrictive, as NOAA ranks them.</div>
                    </LegendTurndown>
                  </>}
                  info={<>
                    Every US marine protected area that meets the IUCN definition: federal, state, territorial, local and jointly run. Deeper
                    green = stricter protection. Click one for its fishing, vessel and anchoring rules. Not for navigation or legal
                    boundaries. Data:{' '}
                    <a href={MPA.sourceUrl} target="_blank" rel="noopener noreferrer">{MPA.sourceName}</a>,
                    as of {fmtIsoDay(trackSource.mpa.version)}, public domain.
                  </>} />
                <DatasetRow storageKey="ships.srkw" name={SRKW.name} sub={SRKW.sub} hue={SRKW.hue}
                  icon={<Icon svg={SRKW.iconSvg} size={16} />} on={srkwOn} onToggle={() => setSrkwOn((o) => !o)}
                  legend={<LegendSwatchRow swatch={<span style={{ width: 22, height: 10, borderRadius: 2, background: SRKW.hue, opacity: 0.35 }} />}>
                    Critical habitat under the Endangered Species Act (US) and the Species at Risk Act (Canada)
                  </LegendSwatchRow>}
                  info={<>
                    Critical habitat NOAA Fisheries designated for the endangered Southern Resident killer whales: in 2006 the inland
                    waters of Washington (the Haro Strait and San Juan Islands summer core area, Puget Sound and the Strait of Juan de
                    Fuca), and in 2021 the coastal waters from the Canadian border to Point Sur, California. Federal agencies must consult
                    NOAA Fisheries on anything they carry out, fund or permit here. Click an area for its rule, dates and depths. Military
                    areas the rules exclude are inside the inland shapes (NOAA did not clip them out). Not the legal boundary:{' '}
                    <a href={SRKW.cfrUrl} target="_blank" rel="noopener noreferrer">50 CFR 226.206</a> is. Data:{' '}
                    <a href={SRKW.dataUrl} target="_blank" rel="noopener noreferrer">{SRKW.sourceName}</a>, as of {fmtIsoDay(trackSource.srkw.noaaAsOf)}, US government work.
                    In Canada, critical habitat Fisheries and Oceans Canada identified for the endangered Southern Residents and the
                    threatened Northern Residents, protected under the Species at Risk Act by Critical Habitat Orders{' '}
                    <a href={SRKW_DFO_ORDERS['Northeast Pacific Southern Resident'][1]} target="_blank" rel="noopener noreferrer">SOR/2018-278</a> and{' '}
                    <a href={SRKW_DFO_ORDERS['Northeast Pacific Northern Resident'][1]} target="_blank" rel="noopener noreferrer">SOR/2018-279</a>. Data:{' '}
                    <a href={SRKW.dfoDataUrl} target="_blank" rel="noopener noreferrer">{SRKW.dfoName}</a>, as of {fmtIsoDay(trackSource.srkw.dfoAsOf)},{' '}
                    <a href={SRKW.dfoLicenseUrl} target="_blank" rel="noopener noreferrer">Open Government Licence – Canada</a>.
                  </>} />
                <DatasetRow storageKey="ships.identity" name={IDENTITY.name} sub={IDENTITY.sub} hue={IDENTITY.hue}
                  icon={<Icon svg={IDENTITY.iconSvg} size={16} />} on={identityOn} onToggle={toggleIdentity}
                  legend={<>
                    <LegendSwatchRow swatch={<Ev c="ais_self_reported" />}>Broadcast by the ship (AIS)</LegendSwatchRow>
                    <LegendSwatchRow swatch={<Ev c="registry" />}>Recorded by a registry</LegendSwatchRow>
                    <LegendSwatchRow swatch={<span style={{ width: 18, height: 3, borderRadius: 2, background: OWN_COLOR }} />}>Your picked ship’s tracks</LegendSwatchRow>
                  </>}
                  info={<>
                    Use the <strong>Ships</strong> pill at the top to find a ship. Every value on its card says whether the ship broadcast it
                    (<Ev c="ais_self_reported" />) or a registry recorded it (<Ev c="registry" />). Data:{' '}
                    <a href={IDENTITY.sourceUrl} target="_blank" rel="noopener noreferrer">Powered by Global Fishing Watch.</a>
                  </>} />
                <DatasetRow storageKey="ships.dark" name={DARK.name} sub={DARK.sub} hue={DARK.hue}
                  icon={<Icon svg={DARK.iconSvg} size={16} />} on={darkOn} onToggle={() => setDarkOn((o) => !o)}
                  legend={<>
                    <LegendSwatchRow swatch={<span style={{ width: 18, height: 10, borderRadius: 2, background: 'linear-gradient(90deg, rgba(217,70,239,0.3), #a21caf)' }} />}>
                      Deeper = more ships seen without AIS
                    </LegendSwatchRow>
                  </>}
                  info={<>
                    Hotspots of vessels seen by Sentinel-1 radar while not broadcasting AIS: the brighter the cell, the more such
                    detections per month. Quiet areas are hidden. Not every dark vessel is doing wrong (many small boats aren’t required
                    to carry AIS), and there are no identities. Radar misses most
                    boats under 15 m and anything within 1 km of shore, doesn’t cover most of the open ocean, and some detections are noise.
                    About 5–6 days behind.{' '}
                    <a href={DARK.sourceUrl} target="_blank" rel="noopener noreferrer">Powered by Global Fishing Watch.</a> CC BY-NC 4.0.
                  </>} />
                <DatasetRow storageKey="ships.slicks" name={SLICKS.name} sub={SLICKS.sub} hue={SLICKS.hue}
                  icon={<Icon svg={SLICKS.iconSvg} size={16} />} on={slicksOn} onToggle={() => setSlicksOn((o) => !o)}
                  legend={<>
                    <LegendSwatchRow swatch={<span style={{ width: 36, height: 10, borderRadius: 2, background: 'linear-gradient(90deg, rgba(255,26,26,0.55), #ff1a1a)' }} />}>
                      Deeper red = stronger match to a likely source
                    </LegendSwatchRow>
                    {/* Folded (the panel must fit without scrolling with every row on). */}
                    <LegendTurndown storageKey="ships.slicks.kinds" label={slickKinds.length ? `Narrowed to ${slickKinds.length} of ${SLICK_KINDS.length}` : 'Narrow to a kind of source'}>
                      <LegendSwatchRow swatch={<span style={{ width: 9, height: 9, borderRadius: '50%', background: SLICKS.hue, border: '1.5px solid #0a0e17' }} />}>
                        Zoomed out: a dot per slick
                      </LegendSwatchRow>
                      <div className={styles.chipRow} style={{ marginTop: 4 }} role="group" aria-label="Narrow oil slicks to">
                        {SLICK_KINDS.map(([k, label]) => (
                          <button key={k} type="button" aria-pressed={slickKinds.includes(k)} className={slickKinds.includes(k) ? styles.chipTrack : styles.chip}
                            onClick={() => setSlickKinds((ks) => (ks.includes(k) ? ks.filter((x) => x !== k) : [...ks, k]))}>{label}</button>
                        ))}
                      </div>
                    </LegendTurndown>
                  </>}
                  info={<>
                    Oil on the sea surface found by SkyTruth’s Cerulean in Sentinel-1 radar images, for the months picked above. Shown when
                    SkyTruth’s model matches a slick to a nearby ship, offshore structure or unidentified (no AIS) vessel, or, for slicks
                    under 3 days old (before ship matching runs), when its shape looks like a ship’s slick. Slicks SkyTruth’s reviewers
                    marked as not oil are left out. Click one for its likely sources, most likely first; a ship opens its card. A model’s
                    match is a lead, not proof of who spilled. Radar covers coastal waters every few days, not everywhere every day.
                    Data:{' '}<a href={SLICKS.sourceUrl} target="_blank" rel="noopener noreferrer">SkyTruth Cerulean</a>; contains
                    modified Copernicus Sentinel data.
                  </>} />
                <DatasetRow storageKey="ships.offshore" name={OFFSHORE.name} sub={OFFSHORE.sub} hue={OFFSHORE.hue}
                  icon={<Icon svg={OFFSHORE.iconSvg} size={16} />} on={offshoreOn} onToggle={() => setOffshoreOn((o) => !o)}
                  legend={<>
                    <LegendSwatchRow swatch={<span style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
                      <span style={{ width: 8, height: 8, borderRadius: '50%', background: OFF_PLATFORM }} />
                      <span style={{ width: 8, height: 8, borderRadius: '50%', border: `1.4px solid ${OFF_PLATFORM}`, boxSizing: 'border-box' }} /></span>}>
                      Oil and gas platform; hollow = removed
                    </LegendSwatchRow>
                    <LegendSwatchRow swatch={<span style={{ width: 16, height: 10, border: `1.2px solid ${OFF_WIND}`, background: 'rgba(229,231,235,0.16)', borderRadius: 2 }} />}>
                      Wind farm (dashed = planned); white dots = turbines or small farms
                    </LegendSwatchRow>
                    <div className={styles.chipRow} style={{ marginTop: 4 }}>
                      <button type="button" aria-pressed={offRemoved} className={offRemoved ? styles.chipTrack : styles.chip} onClick={() => setOffRemoved((v) => !v)}
                        title="Platforms and wind farms that have been removed or decommissioned (over 5,000 in the US Gulf alone)">Show removed</button>
                    </div>
                  </>}
                  info={<>
                    Offshore oil and gas platforms and wind farms from official registers: Europe from{' '}
                    <a href={OFFSHORE_SOURCES['emodnet-platforms'].href} target="_blank" rel="noopener noreferrer">EMODnet</a> (CC BY 4.0), US offshore
                    wind turbines from the <a href={OFFSHORE_SOURCES.uswtdb.href} target="_blank" rel="noopener noreferrer">U.S. Wind Turbine Database</a> (public
                    domain) and US federal-waters platforms from <a href={OFFSHORE_SOURCES.boem.href} target="_blank" rel="noopener noreferrer">BOEM</a> (public
                    domain). Click one for its record: name, operator, status and dates. There are no offshore platforms in the Salish Sea or off
                    British Columbia. Other countries’ registers will be added.
                  </>} />
                <SeafloorRow site="ships" seafloor={seafloor} />
              <SourcesFooter intro={SHIPS_SOURCES_INTRO} sections={seafloor.available ? [...SHIPS_SOURCES, seafloorSourcesSection(seafloor.index)] : SHIPS_SOURCES} notes={SHIPS_SOURCES_NOTES}
                changelog={{ href: '/ships/changelog', label: 'What’s new (changelog)' }}
                reports={[{ href: GENERAL_REPORT.path, label: GENERAL_REPORT.title }, { href: SCRUBBER_REPORT.path, label: SCRUBBER_REPORT.title }]} />
                {/* The oil-transfers and bunkering (anchorage) reports are unlisted (Josh 2026-11-10: Lovel controls, for now, who has
                    their URLs). They stay live at their URLs; don't link them from /ships. */}
            </div>
          )}
        </MapSheet>
      )}
    </div>
  )
}
