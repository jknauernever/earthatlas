/**
 * WA Ecology Shoreline Modifications: the Washington Department of Ecology's Shoreline Condition Survey (ver. 1.0, 2026),
 * the structures survey state law requires (RCW 43.21A.530, Senate Bill 5104 of 2023). Each stretch of shoreline is a
 * segment marked with the kind of modification on it, its materials and its condition.
 *
 * PROTOTYPE, kept in this one file and apart from Friends' own layers on purpose (Josh 2026-12-18): it is Ecology's data,
 * not Friends', so it has its own row, its own card and no Friends logo, and it comes out by removing this file's uses.
 * Segments load live from Ecology's public service: in full for the area in view at zoom 12 and closer, and as one
 * simplified copy of the whole survey (type only, about 9 MB in 27 requests, once per visit) when zoomed farther out.
 * Nothing is stored on our side.
 */
import { useEffect, useRef } from 'react'
import { DatasetRow, LegendTurndown, LegendToggleRow } from '../components/panel/index.js'
import { raiseCollectionLayers } from '../collections/collections.js'
import { buildPopupCard, escapeHtml } from '../friends/popupCard.js'

const SERVICE = 'https://gis.ecology.wa.gov/hosting/rest/services/Hosted/Condition_Survey___Modification_Type3/FeatureServer/0'
export const ECO = {
  name: 'WA Ecology Shoreline Modifications',
  publisher: 'Washington State Department of Ecology',
  credit: 'Washington State Department of Ecology, Shoreline Condition Survey (ver. 1.0, 2026)',
  viewer: 'https://gis.ecology.wa.gov/portal/apps/experiencebuilder/experience/?id=42fc9c8cf4b3498e8b6d44230c9f470a',
  about: 'https://ecology.wa.gov/water-shorelines/shoreline-coastal-management/coastal-research-and-engineering/marine-shoreline-mapping',
  law: 'https://app.leg.wa.gov/RCW/default.aspx?cite=43.21A.530',
  hue: '#E11D48', minZoom: 12,
}
export const ECO_LAYER = 'eco-line'
export const ECO_OVERVIEW_LAYER = 'eco-overview'
const SRC = 'eco-survey', SRC_ALL = 'eco-survey-all'
const TOTAL = 52200   // segments in ver. 1.0, for the overview's page count
const NONE = 'NM'   // our own code for a segment with no modification (the service leaves the type empty)
// Ecology's own type names and map colors (the service's coded values and renderer)
export const ECO_TYPES = [
  { code: 'A', name: 'Armoring', color: '#FF0000' },
  { code: 'BR', name: 'Boat ramp', color: '#004DA8' },
  { code: 'D', name: 'Dock / jetty', color: '#E69800' },
  { code: 'P', name: 'Patio / deck / walkway', color: '#8400A8' },
  { code: 'BS', name: 'Building, small', color: '#73B2FF' },
  { code: 'BH', name: 'Building, house', color: '#B4D79E' },
  { code: 'BC', name: 'Building, commercial / industrial', color: '#267300' },
  { code: 'SP', name: 'Soldier piles', color: '#CA7AF5' },
  { code: 'DL', name: 'Dike / levee', color: '#E6E600' },
  { code: 'O', name: 'Other', color: '#F5A27A' },
  { code: NONE, name: 'Not modified', color: '#9CA3AF' },
]
const TYPE = Object.fromEntries(ECO_TYPES.map((t) => [t.code, t]))
const typeOf = (p) => TYPE[p.modfeaturetype] || TYPE[NONE]
// The service's coded values, spelled out
const CONDITION = { D: 'Derelict', F: 'Functional but failing', Ok: 'Ok', OK: 'Ok', NA: 'Not assessed' }
const ELEVATION = { Above_MHHW: 'Above Mean Higher High Water', Below_MHHW: 'At or below Mean Higher High Water', NA: 'Not assessed' }
const LEVEL = { L: 'Low', M: 'Medium', H: 'High' }
const MOD_SOURCE = { 360: '360° on-the-water imagery', A: 'Aerial imagery', O: 'Oblique imagery', AL: 'Airborne lidar' }
const REF_SOURCE = { AH: 'Hexagon aerial imagery', AL: 'Aerial lidar', AN: 'Nearmap aerial imagery', AO: 'Other aerial imagery' }
const MATERIALS = [['modrock', 'Rock'], ['modconcrete', 'Concrete'], ['moddimlumber', 'Dimensional lumber'], ['modnatwood', 'Natural wood'], ['modwoodcreosoted', 'Creosoted wood'], ['modother', 'Other']]

export function readEcoUrl(sp) {
  return { on: sp.get('eco') === '1', off: new Set((sp.get('ecooff') || '').split(',').filter((c) => TYPE[c])) }
}
export function writeEcoUrl(sp, on, off) {
  if (on) sp.set('eco', '1')
  if (on && off.size) sp.set('ecooff', [...off].join(','))
}

async function fetchBox([w, s, e, n], signal) {
  const feats = []
  for (let page = 0; page < 4; page++) {   // 2,000 a page; a view that needs more is zoomed too far out to read anyway
    const q = new URLSearchParams({ where: '1=1', geometry: `${w},${s},${e},${n}`, geometryType: 'esriGeometryEnvelope', inSR: '4326', spatialRel: 'esriSpatialRelIntersects',
      outFields: '*', outSR: '4326', geometryPrecision: '6', orderByFields: 'objectid', resultOffset: String(page * 2000), resultRecordCount: '2000', f: 'geojson' })
    const j = await fetch(`${SERVICE}/query?${q}`, { signal }).then((r) => r.json())
    feats.push(...(j.features || []))
    if (!(j.exceededTransferLimit || j.properties?.exceededTransferLimit)) break
  }
  return feats
}

// The whole survey, simplified (about 80 m) and with its type only, for the zoomed-out view. Fetched once, in pages,
// and handed over as it arrives.
let overview = null
function loadOverview(onPart) {
  if (overview) { overview.then(onPart); return }
  const feats = []
  const page = (i) => {
    const q = new URLSearchParams({ where: '1=1', outFields: 'modfeaturetype', outSR: '4326', maxAllowableOffset: '0.0008', geometryPrecision: '4',
      orderByFields: 'objectid', resultOffset: String(i * 2000), resultRecordCount: '2000', f: 'geojson' })
    return fetch(`${SERVICE}/query?${q}`).then((r) => r.json()).then((j) => { feats.push(...(j.features || [])); onPart(feats) })
  }
  const pages = [...Array(Math.ceil(TOTAL / 2000) + 1).keys()]
  overview = (async () => { for (let i = 0; i < pages.length; i += 4) await Promise.all(pages.slice(i, i + 4).map(page)); return feats })()
    .catch((e) => { overview = null; throw e })
  overview.catch(() => {})
}

/** Draws the survey while `on`, loading the segments in view; `off` = the type codes switched off. */
export function useEcologySurvey(mapRef, { on, off, styleLoads }) {
  const store = useRef(new Map())   // objectid → feature, kept across pans
  const offKey = [...off].sort().join(',')
  useEffect(() => {
    const map = mapRef.current
    if (!map || !on) return undefined
    const color = ['match', ['coalesce', ['get', 'modfeaturetype'], NONE], ...ECO_TYPES.flatMap((t) => [t.code, t.color]), '#CCCCCC']
    const data = () => ({ type: 'FeatureCollection', features: [...store.current.values()] })
    if (!map.getSource(SRC)) map.addSource(SRC, { type: 'geojson', data: data() })
    // Drawn a few pixels to one side of the shoreline so Friends' own shoreline lines stay visible and clickable beside it
    const base = { type: 'line', source: SRC, minzoom: ECO.minZoom, layout: { 'line-cap': 'round' } }
    if (!map.getLayer(ECO_LAYER)) {
      map.addLayer({ ...base, id: 'eco-line-halo', paint: { 'line-color': '#ffffff', 'line-width': 8, 'line-opacity': 0.95, 'line-offset': 10 } })
      map.addLayer({ ...base, id: ECO_LAYER, paint: { 'line-color': color, 'line-width': 5, 'line-offset': 10 } })
    }
    const filter = ['!', ['in', ['coalesce', ['get', 'modfeaturetype'], NONE], ['literal', offKey ? offKey.split(',') : []]]]
    // Zoomed out: the whole survey as a thin line on the shore itself (no sideways shift; it would mean nothing at this scale)
    if (!map.getSource(SRC_ALL)) map.addSource(SRC_ALL, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
    if (!map.getLayer(ECO_OVERVIEW_LAYER)) {
      const far = { type: 'line', source: SRC_ALL, maxzoom: ECO.minZoom, layout: { 'line-cap': 'round' } }
      map.addLayer({ ...far, id: 'eco-overview-halo', paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 2, 11, 5], 'line-opacity': 0.9 } }, 'eco-line-halo')
      map.addLayer({ ...far, id: ECO_OVERVIEW_LAYER, paint: { 'line-color': color, 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 1.2, 11, 3] } }, 'eco-line-halo')
    }
    raiseCollectionLayers(map)   // collection pins stay on top of the layers just added
    for (const id of ['eco-line-halo', ECO_LAYER, 'eco-overview-halo', ECO_OVERVIEW_LAYER]) map.setFilter(id, filter)
    let live = true
    const far = () => { if (map.getZoom() < ECO.minZoom) loadOverview((feats) => { if (live) map.getSource(SRC_ALL)?.setData({ type: 'FeatureCollection', features: feats }) }) }

    let ac = null, timer = null
    const load = () => {
      if (map.getZoom() < ECO.minZoom) return
      const b = map.getBounds()
      ac?.abort(); ac = new AbortController()
      fetchBox([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], ac.signal).then((feats) => {
        for (const f of feats) store.current.set(f.properties.objectid, f)
        map.getSource(SRC)?.setData(data())
      }).catch(() => {})
    }
    const later = () => { clearTimeout(timer); timer = setTimeout(() => { load(); far() }, 350) }
    const enter = () => { map.getCanvas().style.cursor = 'pointer' }
    const leave = () => { map.getCanvas().style.cursor = '' }
    map.on('moveend', later); map.on('mouseenter', ECO_LAYER, enter); map.on('mouseleave', ECO_LAYER, leave)
    load(); far()
    return () => {
      live = false
      clearTimeout(timer); ac?.abort()
      map.off('moveend', later); map.off('mouseenter', ECO_LAYER, enter); map.off('mouseleave', ECO_LAYER, leave)
      if (!map.getStyle?.()) return
      for (const id of [ECO_LAYER, 'eco-line-halo', ECO_OVERVIEW_LAYER, 'eco-overview-halo']) if (map.getLayer(id)) map.removeLayer(id)
      for (const id of [SRC, SRC_ALL]) if (map.getSource(id)) map.removeSource(id)
    }
  }, [mapRef, on, offKey, styleLoads])
}

/** The segment under a click (within a few pixels), or null. */
export function ecoHit(map, point) {
  if (!map.getLayer(ECO_LAYER)) return null
  return map.queryRenderedFeatures([[point.x - 4, point.y - 4], [point.x + 4, point.y + 4]], { layers: [ECO_LAYER] })[0] || null
}
/** A segment's line for the "things at this spot" chooser. */
export const ecoPick = (f) => ({ layerName: ECO.name, title: typeOf(f.properties).name, color: typeOf(f.properties).color })
const yearOf = (p) => (p.modsrcyear ? String(p.modsrcyear) : '')
export function ecoTipHtml(f, cls) {
  const p = f.properties, t = typeOf(p)
  const from = [MOD_SOURCE[p.modsource], yearOf(p)].filter(Boolean).join(', ')
  return `<div class="${cls}"><b>${escapeHtml(ECO.name)}</b><div>${escapeHtml(t.name)}${p.modcondition && CONDITION[p.modcondition] && p.modcondition !== 'NA' ? ` · ${escapeHtml(CONDITION[p.modcondition])}` : ''}</div>${from ? `<div>Mapped from ${escapeHtml(from)}</div>` : ''}${f.layer?.id === ECO_OVERVIEW_LAYER ? '<div>Zoom in for materials and condition</div>' : ''}</div>`
}
export function ecoCardHtml(f) {
  const p = f.properties, t = typeOf(p)
  const mats = MATERIALS.filter(([k]) => Number(p[k]) === 1).map(([, label]) => label)
  const row = (label, value) => (value ? { label, value: String(value) } : null)
  const from = [MOD_SOURCE[p.modsource], yearOf(p)].filter(Boolean).join(', ')
  return buildPopupCard({
    accent: t.color, layerName: ECO.name, swatch: 'line', swatchColor: t.color, title: t.name,
    subtitle: from ? `Mapped from ${from}` : undefined,
    fields: [
      row('Materials', mats.join(', ')),
      row('Condition', CONDITION[p.modcondition]),
      row('Elevation', ELEVATION[p.modelevation]),
      row('Confidence in the type', LEVEL[p.confidence]),
      row('Confidence in the position', LEVEL[p.posconfidence]),
      row('Shoreline line drawn from', [REF_SOURCE[p.reflinesource], p.reflinesrcyear].filter(Boolean).join(', ')),
      row('Ecology notes', p.modnotes),
      row('Survey version', (p.lastupdateversionid || p.databaseversionid || '').replace('Version_', '')),
      row('Ecology segment ID', p.conditionsurvey_id),
    ].filter(Boolean),
    detailsOpen: true, detailsExpanded: true,
    source: { credit: ECO.credit, url: ECO.viewer }, friends: false,
  })
}

export const ECO_SOURCES_SECTION = { heading: 'Washington Department of Ecology', sources: [{ name: ECO.name, href: ECO.viewer, publisher: ECO.credit, licence: 'Public by state law (RCW 43.21A.530)', licenceHref: ECO.law,
  method: 'Shoreline segments marked with the modification on them (armoring, boat ramps, docks, buildings and others), its materials and condition, mapped by Ecology from 360° on-the-water photos, aerial and oblique imagery and lidar. Loaded live from Ecology for the area in view.' }] }

const swatch = (c) => <span style={{ width: 16, height: 4, borderRadius: 2, background: c, display: 'inline-block' }} />
const ICON = <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M3 17c3-4 5 2 9-2s6-1 9-4" fill="none" stroke={ECO.hue} strokeWidth="2.4" strokeLinecap="round" /><path d="M5 9h4v4H5zM13 6h5v5h-5z" fill={ECO.hue} opacity="0.55" /></svg>

/** The left-panel row: the layer's switch, and a switch per modification type (like Friends' Shoreline Modifications). */
export function EcologySurveyRow({ on, onToggle, off, onToggleType, zoom, link }) {
  const shown = ECO_TYPES.filter((t) => !off.has(t.code)).length
  return (
    <DatasetRow look="list" storageKey="shoreline.ecology" name={ECO.name} hue={ECO.hue} icon={ICON}
      sub={zoom < ECO.minZoom ? `details from zoom ${ECO.minZoom}` : null} on={on} onToggle={onToggle}
      legend={<LegendTurndown storageKey="shoreline.ecology.legend" label={`Modification types (${shown} of ${ECO_TYPES.length})`} flush>
        {ECO_TYPES.map((t) => <LegendToggleRow key={t.code} on={!off.has(t.code)} onToggle={() => onToggleType(t.code)} swatch={swatch(t.color)}>{t.name}</LegendToggleRow>)}
      </LegendTurndown>}
      info={<>The state's own survey of what has been built along the shoreline: each stretch is marked as armoring, a boat ramp, a dock, a building or another modification, or as not modified, with its materials and condition.
        Mapped by the {link(ECO.about, ECO.publisher)} from 360° on-the-water photos, aerial imagery and lidar, and updated every two years under {link(ECO.law, 'state law')}.
        This is Ecology's data, separate from Friends of the San Juans' own Shoreline Modifications. Covers Puget Sound, Hood Canal, the Strait of Juan de Fuca and the San Juan Islands. Zoomed in, it is drawn just beside the shoreline so both can be seen. Data: {link(ECO.viewer, 'Shoreline Condition Survey, ver. 1.0 (2026)')}.</>} />
  )
}
