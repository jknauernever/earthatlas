/**
 * ExploreApp — unified explore component for all EarthAtlas subsites
 *
 * Receives a `config` prop that parameterizes every taxon-specific detail:
 * slug, name, theme colors, hero text, SEO, defaults, service, etc.
 *
 * Phases:
 *   'hero'    — full-bleed entry screen, user has not yet chosen a location
 *   'loading' — location granted/entered, fetching initial data
 *   'explore' — main explore view: recent sightings on the map, species
 *               list, and the seasonal ribbon ("which months are they
 *               here?" — all species, or the clicked one)
 */

import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useQueryParams } from '../hooks/useQueryParams'
import { useSEO } from '../hooks/useSEO'
import styles from './ExploreApp.module.css'

import ExploreMap from './components/ExploreMap'
import SpeciesListItem from './components/SpeciesListItem'
import LocationSearch from './components/LocationSearch'
import TimeSlider from './components/TimeSlider'
import SeasonRibbon from './components/SeasonRibbon'
import Controls from '../components/Controls'
import WhaleReports from '../components/WhaleReports'

import { reverseGeocode, fmtDate } from './utils'
import { inBounds } from './wildQuery'
import { SITE_RUNS_NOTE, SITE_RUNS_SHORT } from '../components/panel/siteRunsNote.js'
import { fetchWhales, whaleIndex, isWhaleDuplicate, WHALE_SOURCES } from '../lib/whales.js'
import { chainSightings } from '../../lib/whales/paths.js'
import LegalLinks from '../components/LegalLinks.jsx'

const SOURCE_URLS = {
  GBIF: 'https://www.gbif.org',
  iNaturalist: 'https://www.inaturalist.org',
  eBird: 'https://ebird.org',
  // Whale-database sources (Whale Alert, HappyWhale, SalishSea.io, Orcasound, OBIS)
  ...Object.fromEntries(Object.values(WHALE_SOURCES).map((w) => [w.label, w.url])),
}

// View-local species colors: the species visible right now get distinct hues
// (in count order), overflow goes neutral gray. Guarantees the on-screen set
// is distinguishable without hand-assigning colors to every species config.
const SPECIES_PALETTE = ['#e74c3c', '#2e86de', '#27ae60', '#8e44ad', '#e67e22', '#16a085', '#d81b60', '#6d4c41']
const SPECIES_OVERFLOW_COLOR = '#7a8ba0'

// "2026-08-29" → "Today" / "Yesterday" / "3d ago"
function relDay(dateStr) {
  const days = Math.round((Date.now() - new Date(dateStr + 'T12:00:00')) / 86400000)
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  return `${days}d ago`
}

const QP_SCHEMA = {
  lat:     { type: 'number' },
  lng:     { type: 'number' },
  name:    { type: 'string' },
  species: { type: 'string' },
  from:    { type: 'string' }, // time-slider range start (YYYY-MM-DD), absent = data min
  to:      { type: 'string' }, // time-slider range end (YYYY-MM-DD), absent = data max
  z:       { type: 'number' }, // map zoom — lat/lng already track the map center
}

export default function ExploreApp({ config }) {
  const { service } = config
  const {
    fetchRecentSightings,
    fetchSeasonalPattern,
    fetchINatSightings,
    fetchEBirdSightings,
    aggregateSpecies,
  } = service

  useSEO({
    title: config.seo.title,
    description: config.seo.description,
    path: `/${config.slug}`,
    image: config.seo.image,
  })

  const [qp, setQP] = useQueryParams(QP_SCHEMA)

  // Derive initial phase from URL: if lat+lng present, skip hero
  const hasUrlCoords = qp.lat != null && qp.lng != null
  const [phase, setPhase] = useState(hasUrlCoords ? 'loading' : 'hero')

  const activeSpecies = qp.species

  // Derive location from URL params or local state
  const [localLocation, setLocalLocation] = useState(null)
  const location = useMemo(() => {
    if (hasUrlCoords) return { lat: qp.lat, lng: qp.lng, name: qp.name || null }
    return localLocation
  }, [hasUrlCoords, qp.lat, qp.lng, qp.name, localLocation])

  const [locError, setLocError] = useState(null)

  // Data
  const [sightings, setSightings]         = useState([])
  const [species, setSpecies]             = useState([])
  const [seasonPattern, setSeasonPattern] = useState([])
  const [baselinePattern, setBaselinePattern] = useState([]) // all-species pattern
  const [loadingData, setLoadingData]     = useState(false)
  const [fetching, setFetching]           = useState(false)  // lightweight spinner for pan/zoom re-fetches
  const [dataError, setDataError]         = useState(null)
  const [openInfoKey, setOpenInfoKey]     = useState(null)
  const [totalCount, setTotalCount]       = useState(0)

  // Interaction
  const [activeSighting, setActiveSighting] = useState(null)
  // Time-slider range lives in the URL (from/to) so shared links reproduce it
  const timeRange = useMemo(() => ({ start: qp.from, end: qp.to }), [qp.from, qp.to])
  const setTimeRange = useCallback(
    ({ start, end }) => setQP({ from: start || null, to: end || null }),
    [setQP]
  )
  const [tooManyResults, setTooManyResults] = useState(false)
  const MAX_SIGHTINGS = config.defaults.maxSightings

  // ─── Map state ────────────────────────────────────────────────────────────
  const mapZoomRef = useRef(null)
  const mapBoundsRef = useRef(null)
  const abortRef = useRef(null)
  const mapApiRef = useRef(null) // ExploreMap's zoomTo, for the whale reports list

  // Compute approximate viewport bounds from center + zoom (for initial load).
  // Clamped to valid coordinates — at world zooms the raw span exceeds ±90/±180
  // and GBIF rejects the bbox.
  function boundsFromZoom(lat, lng, zoom) {
    const z = zoom || config.defaults.zoom || 6
    const latSpan = 180 / Math.pow(2, z)
    const lngSpan = 360 / Math.pow(2, z)
    return {
      minLat: Math.max(-90, lat - latSpan),
      maxLat: Math.min(90, lat + latSpan),
      minLng: Math.max(-180, lng - lngSpan),
      maxLng: Math.min(180, lng + lngSpan),
    }
  }

  // ─── Held cell inventories → derive any contained view without network ───
  // loadData fetches whole quantized grid cells (see shared-service); the raw
  // per-source rows live here so pans/zooms that stay inside the fetched cell
  // re-derive the visible set client-side with ZERO new requests.
  const heldRef = useRef(null)

  if (import.meta.env.DEV) window.__explore = { heldRef } // dev-only QA handle

  const applyView = useCallback((viewBB) => {
    const h = heldRef.current
    if (!h) return
    const g = h.gbif.rows.filter((r) => inBounds(r, viewBB))
    const i = h.inat.rows.filter((r) => inBounds(r, viewBB))
    const e = h.ebird.filter((r) => inBounds(r, viewBB))
    const w = (h.whales?.rows || []).filter((r) => inBounds(r, viewBB))

    // Merge sources (GBIF already excludes iNat-sourced records; copies of
    // whale-database reports were dropped at load), newest first so the
    // MAX_SIGHTINGS cap keeps the most recent.
    const all = [...g, ...i, ...e, ...w]
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))

    // Cell totals scaled by the in-view fraction of held rows — the honest
    // "available here" figure for display.
    const gFrac = h.gbif.rows.length ? g.length / h.gbif.rows.length : 1
    const iFrac = h.inat.rows.length ? i.length / h.inat.rows.length : 1
    const wFrac = h.whales?.rows.length ? w.length / h.whales.rows.length : 1
    const apiTotal = Math.max(Math.round(h.gbif.total * gFrac) + Math.round(h.inat.total * iFrac) + Math.round((h.whales?.total || 0) * wFrac), all.length)

    const shown = all.length > MAX_SIGHTINGS ? all.slice(0, MAX_SIGHTINGS) : all
    setTooManyResults(shown.length < apiTotal)
    setSightings(shown)
    setSpecies(aggregateSpecies(shown))
    setTotalCount(apiTotal)
  }, [aggregateSpecies, MAX_SIGHTINGS])

  // ─── Load data for a location ─────────────────────────────────────────────
  const loadData = useCallback(async (loc, { bounds, silent = false } = {}) => {
    // Cancel any in-flight requests
    if (abortRef.current) abortRef.current.abort()
    const controller = new AbortController()
    abortRef.current = controller
    const signal = controller.signal

    // Only show full loading state on initial load, not on pan/zoom re-fetches
    if (!silent) setLoadingData(true)
    setFetching(true)
    setDataError(null)

    try {
      // Use viewport bounds when available, otherwise estimate from default zoom
      const geo = bounds
        ? { lat: loc.lat, lng: loc.lng, bounds }
        : { lat: loc.lat, lng: loc.lng, bounds: boundsFromZoom(loc.lat, loc.lng) }
      const whaleFrom = new Date(Date.now() - (config.defaults.days - 1) * 86400000).toISOString().slice(0, 10)
      const [recentResult, patternResult, inatResult, ebirdResult, whaleResult] = await Promise.allSettled([
        fetchRecentSightings({ ...geo, days: config.defaults.days, limit: MAX_SIGHTINGS, signal }),
        fetchSeasonalPattern({ ...geo, signal }),
        fetchINatSightings({ ...geo, days: config.defaults.days, limit: MAX_SIGHTINGS, signal }),
        fetchEBirdSightings({ ...geo, days: config.defaults.days, signal }),
        config.whaleDb
          ? fetchWhales({ bounds: geo.bounds, from: whaleFrom, taxon: config.whaleDb.taxon, limit: 2000, signal })
          : Promise.resolve(null),
      ])

      if (signal.aborted) return

      const recentData      = recentResult.status === 'fulfilled' ? recentResult.value : { sightings: [], total: 0 }
      const inatData        = inatResult.status === 'fulfilled'   ? inatResult.value : { sightings: [], total: 0 }
      const inatSightings   = inatData.sightings
      const ebirdSightings  = ebirdResult.status === 'fulfilled'  ? ebirdResult.value : []
      const pattern         = patternResult.status === 'fulfilled' ? patternResult.value : []
      const whaleData       = whaleResult.status === 'fulfilled' ? whaleResult.value : null
      // Every report once: drop GBIF / iNat copies of reports the whale database has.
      const wIdx = whaleData?.sightings?.length ? whaleIndex(whaleData.sightings) : null
      const notDup = (r) => !isWhaleDuplicate(r, wIdx)


      heldRef.current = {
        cell: recentData.cell || inatData.cell || geo.bounds,
        gbif: { rows: recentData.sightings.filter(notDup), total: recentData.total - (recentData.sightings.length - recentData.sightings.filter(notDup).length), capped: !!recentData.capped },
        inat: { rows: inatSightings.filter(notDup), total: inatData.total - (inatSightings.length - inatSightings.filter(notDup).length), capped: !!inatData.capped },
        ebird: ebirdSightings,
        whales: whaleData ? { rows: (whaleData.sightings || []).map(service.normalizeWhale), total: whaleData.total || 0, capped: !!whaleData.truncated } : null,
      }
      applyView(geo.bounds)
      setSeasonPattern(pattern)
      setBaselinePattern(pattern)
      setPhase('explore')
      initialLoadDone.current = true
    } catch (err) {
      if (signal.aborted) return
      setDataError('Could not load sightings data. Please try again.')
      setPhase('explore')
      initialLoadDone.current = true
    } finally {
      if (!signal.aborted) {
        setLoadingData(false)
        setFetching(false)
      }
    }
  }, [fetchRecentSightings, fetchSeasonalPattern, fetchINatSightings, fetchEBirdSightings, applyView, config.defaults.days, config.whaleDb, service, MAX_SIGHTINGS])

  // ─── Cold load: if URL has coords on mount, load data immediately ─────────
  const coldLoaded = useRef(false)
  useEffect(() => {
    if (coldLoaded.current) return
    if (hasUrlCoords) {
      coldLoaded.current = true
      const loc = { lat: qp.lat, lng: qp.lng, name: qp.name || null }
      if (!qp.name) {
        reverseGeocode(qp.lat, qp.lng).then(name => {
          if (name) setQP({ name })
        })
      }
      // Scope the fetch to the zoom the shared URL encodes — the map opens at
      // that view, so the data must cover it (not the default-zoom box).
      loadData(loc, qp.z != null ? { bounds: boundsFromZoom(qp.lat, qp.lng, qp.z) } : undefined)
    }
  }, [hasUrlCoords, qp.lat, qp.lng, qp.name, loadData, setQP])


  // Fetch per-species seasonal pattern when a species card is clicked
  useEffect(() => {
    if (!location) return
    if (!activeSpecies) {
      setSeasonPattern(baselinePattern)
      return
    }
    let cancelled = false
    const bounds = mapBoundsRef.current || boundsFromZoom(location.lat, location.lng, mapZoomRef.current ?? qp.z)
    fetchSeasonalPattern({ lat: location.lat, lng: location.lng, bounds, speciesKey: Number(activeSpecies) })
      .then(pattern => { if (!cancelled) setSeasonPattern(pattern) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [activeSpecies, location, baselinePattern, fetchSeasonalPattern])

  // ─── Geolocation ──────────────────────────────────────────────────────────
  async function handleLocate() {
    setLocError(null)
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude
        const lng = pos.coords.longitude
        const name = await reverseGeocode(lat, lng) || 'Your location'
        const loc = { lat, lng, name }
        setLocalLocation(loc)
        setQP({ lat, lng, name, from: null, to: null })
        setPhase('loading')
        await loadData(loc)
      },
      () => {
        setLocError('Location access denied. Try searching for a place below.')
      },
      { timeout: 8000 }
    )
  }

  // ─── Manual location search ───────────────────────────────────────────────
  async function handleLocationSelect({ name, lat, lng }) {
    const loc = { lat, lng, name }
    setLocalLocation(loc)
    setQP({ lat, lng, name, from: null, to: null })
    setPhase('loading')
    await loadData(loc)
  }

  // ─── Map moved — re-search at new center ────────────────────────────────
  const initialLoadDone = useRef(false)
  const handleMapCenterChange = useCallback(async ({ lat, lng, zoom, bounds }) => {
    // Skip map-move re-fetches until initial load completes (otherwise the
    // map's own moveend event aborts the first GBIF request mid-pagination)
    if (!initialLoadDone.current) return
    mapZoomRef.current = zoom
    mapBoundsRef.current = bounds
    const name = await reverseGeocode(lat, lng) || 'this area'
    const loc = { lat, lng, name }
    setLocalLocation(loc)
    setQP({ lat, lng, name, z: zoom })
    // Contained move: the new viewport sits inside the fetched cell and the
    // held rows are the cell's COMPLETE inventory — re-derive the view
    // client-side, zero requests. Anything else (left the cell, or a capped
    // inventory that can't answer for sub-views) refetches.
    const h = heldRef.current
    const contained = h && h.cell && bounds
      && bounds.minLat >= h.cell.minLat && bounds.maxLat <= h.cell.maxLat
      && bounds.minLng >= h.cell.minLng && bounds.maxLng <= h.cell.maxLng
    if (contained && !h.gbif.capped && !h.inat.capped && !h.whales?.capped) {
      applyView(bounds)
      return
    }
    loadData(loc, { bounds, silent: true })
  }, [loadData, setQP, applyView])

  // ─── Unified search bar (same bar as the homepage) ───────────────────────
  // Species options: the subsite's curated catalog, scoped and instant.
  const speciesOptions = useMemo(() => {
    const meta = service.speciesMeta || {}
    return Object.entries(meta)
      .map(([key, m]) => ({ value: String(key), label: m.common || m.scientific || key }))
      .sort((a, b) => a.label.localeCompare(b.label))
  }, [service.speciesMeta])

  // Time options drive the CLIENT-side range filter (same machinery as the
  // slider presets) — the fetch stays the shared 90-day window so cache
  // keys keep colliding across users.
  // "All Cetaceans" / "All Fungi" / ... — the box leads with the subsite's
  // own group, not a generic "All species". Irregular plurals handled.
  const TAXON_PLURALS = { fungus: 'Fungi', wolf: 'Wolves', lepidoptera: 'Butterflies & Moths' }
  const allLabel = useMemo(() => {
    const t = config.taxonLabel || 'species'
    const plural = TAXON_PLURALS[t] || (t.charAt(0).toUpperCase() + t.slice(1) + 's')
    return `All ${plural.charAt(0).toUpperCase() + plural.slice(1)}`
  }, [config.taxonLabel])

  const SUBSITE_TIME_OPTIONS = [
    { value: 'day', label: 'Past 24h' },
    { value: 'week', label: 'Past week' },
    { value: 'month', label: 'Past month' },
    { value: 'window', label: `Past ${config.defaults.days} days` },
  ]
  const timeWindowValue = useMemo(() => {
    if (!timeRange.start && !timeRange.end) return 'window'
    const days = { day: 1, week: 7, month: 30 }
    for (const [k, n] of Object.entries(days)) {
      const expected = new Date(Date.now() - n * 86400000).toISOString().split('T')[0]
      if (timeRange.start === expected && !timeRange.end) return k
    }
    return 'window'
  }, [timeRange])
  const handleTimeWindowChange = useCallback((v) => {
    const days = { day: 1, week: 7, month: 30 }[v]
    if (!days) { setTimeRange({ start: null, end: null }); return }
    setTimeRange({ start: new Date(Date.now() - days * 86400000).toISOString().split('T')[0], end: null })
  }, [setTimeRange])

  const handleBarLocate = useCallback(() => { handleLocate() }, [])

  // ─── Filtered sightings (time slider) ────────────────────────────────────
  const filteredSightings = useMemo(() => {
    const { start, end } = timeRange
    if (!start && !end) return sightings
    return sightings.filter(s => {
      if (!s.date) return false
      if (start && s.date < start) return false
      if (end && s.date > end) return false
      return true
    })
  }, [sightings, timeRange])

  const filteredSpecies = useMemo(() => aggregateSpecies(filteredSightings), [filteredSightings, aggregateSpecies])
  const filteredCount = filteredSightings.length
  // More available than shown (the fetch cap) — the first stat tile tells
  // this story; there is no separate banner.
  const capped = tooManyResults && filteredCount < totalCount

  // View-local color assignment (see SPECIES_PALETTE)
  const speciesColorMap = useMemo(() => {
    const map = {}
    filteredSpecies.forEach((sp, i) => {
      map[sp.speciesKey] = i < SPECIES_PALETTE.length ? SPECIES_PALETTE[i] : SPECIES_OVERFLOW_COLOR
    })
    return map
  }, [filteredSpecies])

  const coloredSightings = useMemo(
    () => filteredSightings.map(s => ({ ...s, color: speciesColorMap[s.speciesKey] || SPECIES_OVERFLOW_COLOR })),
    [filteredSightings, speciesColorMap]
  )
  // Whale paths (whale-database subsites only): reports of the same animals in the shown time and species, joined in
  // time order (lib/whales/paths.js), colored like their species' dots.
  const whalePaths = useMemo(() => {
    if (!config.whaleDb) return null
    const colorOf = new Map(coloredSightings.filter((s) => s.whale).map((s) => [s.whale.id, s.color]))
    return chainSightings(coloredSightings.filter((s) => s.whale).map((s) => s.whale))
      .map((path) => ({ path, color: colorOf.get(path.members[path.members.length - 1].id) || SPECIES_OVERFLOW_COLOR }))
  }, [coloredSightings, config.whaleDb])
  const coloredSpecies = useMemo(
    () => filteredSpecies.map(sp => ({ ...sp, color: speciesColorMap[sp.speciesKey] })),
    [filteredSpecies, speciesColorMap]
  )

  // Nearest sighting to the searched point — "could I see one from here?"
  const nearest = useMemo(() => {
    if (!location) return null
    let best = null
    for (const s of filteredSightings) {
      if (s.lat == null || s.lng == null) continue
      const dLat = (s.lat - location.lat) * Math.PI / 180
      const dLng = (s.lng - location.lng) * Math.PI / 180
      const a = Math.sin(dLat / 2) ** 2 +
        Math.cos(location.lat * Math.PI / 180) * Math.cos(s.lat * Math.PI / 180) * Math.sin(dLng / 2) ** 2
      const km = 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
      if (!best || km < best.km) best = { km, sighting: s }
    }
    return best
  }, [filteredSightings, location])
  const timeFilterActive = !!(timeRange.start || timeRange.end)

  // Effective displayed date range: explicit slider bounds, falling back to
  // the data's own min/max when only one end is set.
  const filteredRangeLabel = useMemo(() => {
    if (!timeFilterActive) return null
    const start = timeRange.start || sightings.reduce((m, s) => s.date && (!m || s.date < m) ? s.date : m, null)
    const end = timeRange.end || sightings.reduce((m, s) => s.date && (!m || s.date > m) ? s.date : m, null)
    return `${fmtDate(start)} – ${fmtDate(end)}`
  }, [timeFilterActive, timeRange, sightings])

  // ─── Theme CSS custom properties ──────────────────────────────────────────
  const themeVars = {
    '--glow': config.theme.glow,
    '--glow-dim': config.theme.glowDim,
    '--glow-mid': config.theme.glowMid,
    '--hero-bg': config.hero.bgColor,
    '--hero-image': `url(${config.hero.image})`,
  }

  const heroVars = {
    '--hero-bg': config.hero.bgColor,
    '--hero-accent': config.hero.accentColor,
  }

  // ─── Render: Hero ─────────────────────────────────────────────────────────
  if (phase === 'hero') {
    return (
      <div className={styles.heroPage} style={{ ...heroVars, ...themeVars }}>
        <div className={styles.heroBgPhoto} style={{ backgroundImage: `url(${config.hero.image})`, ...config.hero.imageStyle }} />
        <div className={styles.heroOverlay} />

        <nav className={styles.heroNav}>
          <a href={`/${config.slug}`} className={styles.navWordmark}>
            <span className={styles.navTitle}>Earth<em>Atlas</em> <span className={styles.navAccent} style={{ color: config.hero.navAccent }}>/ {config.name}</span></span>
          </a>
          <a href="/" className={styles.navHomeLink}>&larr; Back to EarthAtlas</a>
        </nav>

        <div className={styles.heroContent}>
          <div className={styles.heroEyebrow}>{config.hero.eyebrow}</div>
          <h1 className={styles.heroTitle}>
            {config.hero.title[0]}<em>{config.hero.title[1]}</em>
          </h1>
          <div className={styles.heroSubtitle}>{config.hero.subtitle}</div>
          <p className={styles.heroSub}>
            {config.hero.description}
          </p>
          <div className={styles.heroActions}>
            {config.localizable !== false && (
              <button className={styles.locateBtn} onClick={handleLocate}>
                <span>&#9678;</span> Use my location
              </button>
            )}
            {locError && (
              <div style={{ fontSize: 12, color: 'rgba(240,100,100,0.85)', maxWidth: 320, textAlign: 'center' }}>
                {locError}
              </div>
            )}
            {config.hotspots && config.hotspots.length > 0 && (
              <>
                {config.localizable !== false ? (
                  <div className={styles.locateDivider}>or jump to a hotspot</div>
                ) : (
                  <div className={styles.locateDivider}>explore a hotspot</div>
                )}
                <div className={styles.hotspotChips}>
                  {config.hotspots.map(hs => (
                    <button
                      key={hs.name}
                      className={styles.hotspotChip}
                      onClick={() => handleLocationSelect({ name: hs.name, lat: hs.lat, lng: hs.lng })}
                    >
                      {hs.emoji || '📍'} {hs.name}
                    </button>
                  ))}
                </div>
              </>
            )}
            <div className={styles.locateDivider}>or search a destination</div>
            <LocationSearch onSelect={handleLocationSelect} styles={styles} />
          </div>
        </div>

        <div className={styles.heroFooter}>
          <div className={styles.footerText}>
            Sighting data from{' '}
            <a className={styles.footerLink} href="https://www.gbif.org" target="_blank" rel="noopener">GBIF</a>
            {' \u00b7 '}
            <a className={styles.footerLink} href="https://www.inaturalist.org" target="_blank" rel="noopener">iNaturalist</a>
            {config.whaleDb && Object.values(WHALE_SOURCES).filter((w) => w.label !== 'iNaturalist').map((w) => (
              <span key={w.label}>{' \u00b7 '}<a className={styles.footerLink} href={w.url} target="_blank" rel="noopener">{w.label}</a></span>
            ))}
          </div>
          <div className={styles.footerText}>
            Built by <a className={styles.footerLink} href="https://knauernever.com" target="_blank" rel="noopener noreferrer">KnauerNever.com</a><LegalLinks linkClassName={styles.footerLink} />
            {' · '}<span title={SITE_RUNS_NOTE.body}>{SITE_RUNS_SHORT}</span>
          </div>
          <div className={styles.footerText}>
            &copy; 2026 <a className={styles.footerLink} href="/">EarthAtlas.org</a>
          </div>
        </div>
      </div>
    )
  }

  // ─── Render: Loading ──────────────────────────────────────────────────────
  if (phase === 'loading') {
    const loadingMessage = config.loading.message.replace('{location}', location?.name || 'you')
    return (
      <div className={styles.exploreApp} style={themeVars}>
        <header className={styles.exploreNavWrapper}>
          <nav className={styles.exploreNav}>
            <a href={`/${config.slug}`} className={styles.navWordmark}>
              <span className={styles.navTitle}>Earth<em>Atlas</em> <span className={styles.navAccent} style={{ color: config.hero.navAccent }}>/ {config.name}</span></span>
            </a>
            <a href="/" className={styles.navHomeLink}>&larr; Back to EarthAtlas</a>
          </nav>
        </header>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '70vh', flexDirection: 'column', gap: 20 }}>
          <div className={styles.loadingEmoji}>{config.loading.emoji}</div>
          <div style={{ fontFamily: 'Fraunces, Georgia, serif', fontSize: 22, fontWeight: 300, color: 'var(--text)' }}>
            {loadingMessage}
          </div>
          <div style={{ fontSize: 13, color: '#5a6b7a', maxWidth: 320, textAlign: 'center' }}>
            {config.loading.detail}
          </div>
        </div>
      </div>
    )
  }

  // ─── Render: Explore ──────────────────────────────────────────────────────

  return (
    <div className={styles.exploreApp} style={themeVars}>
      <header className={styles.exploreNavWrapper}>
        <nav className={styles.exploreNav}>
          <a href={`/${config.slug}`} className={styles.navWordmark}>
            <span className={styles.navTitle}>Earth<em>Atlas</em> <span className={styles.navAccent} style={{ color: config.hero.navAccent }}>/ {config.name}</span></span>
          </a>
          <a href="/" className={styles.navHomeLink}>&larr; Back to EarthAtlas</a>
        </nav>
      </header>

      <div className={styles.mainLayout}>
        {/* Topbar */}
        <div className={styles.topbar}>
          <div className={styles.topbarLeft}>
            <div className={styles.locationLabel}>
              {/^\d+ km from /.test(location?.name || '')
                ? <span>{location.name}</span>
                : <>Near <span>{location?.name || 'your location'}</span></>}
            </div>
          </div>
        </div>

        {/* Unified search bar — identical to the homepage's */}
        <Controls
          locationName={location?.name}
          geoStatus={'idle'}
          onLocate={handleBarLocate}
          onLocationSelect={handleLocationSelect}
          selectedSpecies={activeSpecies ? String(activeSpecies) : null}
          onSpeciesSelect={(key) => setQP({ species: key || null })}
          speciesOptions={speciesOptions}
          allSpeciesLabel={allLabel}
          timeWindow={timeWindowValue}
          onTimeChange={handleTimeWindowChange}
          timeOptions={SUBSITE_TIME_OPTIONS}
          showSearchButton={false}
        />

        {/* Stat tiles \u2014 the one place counts/window/provenance appear */}
        {!loadingData && (
          <div className={styles.statRow}>
            <div className={styles.statTile}>
              <div className={styles.statVal}>
                {capped
                  ? `${filteredCount.toLocaleString()} of ${totalCount.toLocaleString()}`
                  : filteredCount.toLocaleString()}
              </div>
              <div className={styles.statLabel}>
                {fetching ? 'Updating…'
                  : capped ? 'Most recent shown'
                  : 'Sightings in view'}
              </div>
              <div className={styles.statSub}>
                {capped ? <span>Zoom in to see all · </span> : <span>complete for this view · </span>}
                from{' '}
                {Object.entries(filteredSightings.reduce((m, s) => ((m[s.source] = (m[s.source] || 0) + 1), m), {}))
                  .sort((a, b) => b[1] - a[1])
                  .map(([src, n]) => ({ src, n }))
                  .map(({ src, n }, i, arr) => (
                    <span key={src}>
                      {i > 0 && (i === arr.length - 1 ? ' & ' : ', ')}
                      <a href={SOURCE_URLS[src]} target="_blank" rel="noopener">{src}</a>{' '}({n.toLocaleString()})
                    </span>
                  ))}
              </div>
            </div>

            <div className={styles.statTile}>
              <div className={styles.statVal}>{filteredSpecies.length}</div>
              <div className={styles.statLabel}>Species observed</div>
              <div className={styles.statSub}>
                {filteredSpecies.slice(0, 2).map(sp => sp.common).join(' \u00b7 ') || '\u2014'}
              </div>
            </div>

            <div className={styles.statTile}>
              <div className={`${styles.statVal} ${styles.statValSm}`}>
                {timeFilterActive ? filteredRangeLabel : `Past ${config.defaults.days} days`}
              </div>
              <div className={styles.statLabel}>Date range</div>
              <div className={styles.statSub}>
                {location?.name || '\u2014'}
              </div>
            </div>

            {nearest && (
              <div className={styles.statTile}>
                <div className={styles.statVal}>
                  {nearest.km < 1 ? '< 1 km' : `${Math.round(nearest.km)} km`}
                </div>
                <div className={styles.statLabel}>Nearest sighting</div>
                <div className={styles.statSub}>
                  {`${relDay(nearest.sighting.date)} \u00b7 `}<a href={SOURCE_URLS[nearest.sighting.source]} target="_blank" rel="noopener">{nearest.sighting.source}</a>
                </div>
              </div>
            )}

          </div>
        )}


        {dataError && (
          <div style={{ padding: '12px 20px', background: 'rgba(220,80,80,0.1)', border: '1px solid rgba(220,80,80,0.25)', borderRadius: 10, fontSize: 13, color: '#e08080', marginBottom: 20 }}>
            {dataError}
          </div>
        )}

        {/* Content grid */}
        <div className={styles.contentGrid}>
          {/* Map + time slider */}
          <div className={styles.mapBlock}>
            <div className={styles.mapWrap}>
              <ExploreMap
                sightings={coloredSightings}
                center={location}
                activeSpecies={activeSpecies}
                onCenterChange={handleMapCenterChange}
                mapApiRef={mapApiRef}
                whalePaths={whalePaths}
                initialView={qp.z != null ? { zoom: qp.z } : null}
                config={{
                  name: config.name,
                  fallbackColor: config.fallback.color,
                  fallbackEmoji: config.fallback.emoji,
                  defaultZoom: config.defaults.zoom,
                  gbifTaxonKey: config.gbifTaxonKey,
                }}
              />
              <SeasonRibbon
                pattern={seasonPattern}
                styles={styles}
                subjectLabel={activeSpecies
                  ? (species.find((sp) => String(sp.speciesKey) === String(activeSpecies))?.common || 'Selected species')
                  : null}
              />
            </div>
            {!loadingData && sightings.length > 0 && (
              <TimeSlider
                sightings={sightings}
                value={timeRange}
                onChange={setTimeRange}
                styles={styles}
              />
            )}
          </div>

          {/* Species visible on the map */}
          <aside className={styles.speciesBox}>
            <div className={styles.speciesBoxHead}>
              Species on the map
              {filteredSpecies.length > 0 && (
                <span className={styles.speciesBoxCount}>{filteredSpecies.length}</span>
              )}
            </div>
            <div className={styles.speciesBoxList}>
              {loadingData && filteredSpecies.length === 0 ? (
                [0, 1, 2].map(i => (
                  <div key={i} className={styles.shimmerCard} style={{ animationDelay: `${i * 0.12}s` }} />
                ))
              ) : filteredSpecies.length === 0 ? (
                <div className={styles.speciesBoxEmpty}>No sightings in this view</div>
              ) : (
                coloredSpecies.map((sp, i) => (
                  <SpeciesListItem
                    key={sp.speciesKey || sp.common}
                    species={sp}
                    active={activeSpecies == sp.speciesKey}
                    onClick={() => setQP({ species: sp.speciesKey == activeSpecies ? null : sp.speciesKey })}
                    style={{ animationDelay: `${i * 0.03}s` }}
                    styles={styles}
                    openInfoKey={openInfoKey}
                    setOpenInfoKey={setOpenInfoKey}
                  />
                ))
              )}
            </div>
          </aside>


        </div>

        {/* Every whale-database report in view, newest first, each with its own credit */}
        {config.whaleDb && (
          <div className={styles.whaleReportsCard}>
            <WhaleReports
              reports={filteredSightings.filter((s) => s.whale).map((s) => s.whale)}
              onSelect={(r) => mapApiRef.current?.zoomTo(r.lng, r.lat)}
            />
          </div>
        )}

      </div>{/* end mainLayout */}

      <div className={styles.footerWave}>
        <svg viewBox="0 0 1440 32" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="none">
          <path d="M0 18 C200 32,400 4,600 18 C800 32,1000 4,1200 18 C1300 25,1380 12,1440 18 L1440 0 L0 0 Z" fill="#f2f4f7"/>
        </svg>
      </div>

      <footer className={styles.exploreFooter}>
        <div className={styles.footerText}>
          Sighting data from{' '}
          <a className={styles.footerLink} href="https://www.gbif.org" target="_blank" rel="noopener">GBIF</a>
          {' \u00b7 '}
          <a className={styles.footerLink} href="https://www.inaturalist.org" target="_blank" rel="noopener">iNaturalist</a>
          {config.whaleDb && Object.values(WHALE_SOURCES).filter((w) => w.label !== 'iNaturalist').map((w) => (
            <span key={w.label}>{' \u00b7 '}<a className={styles.footerLink} href={w.url} target="_blank" rel="noopener">{w.label}</a></span>
          ))}
        </div>
        <div className={styles.footerText}>
          <a className={styles.footerLink} href="/">EarthAtlas.org</a>
        </div>
        <div className={styles.footerBuiltBy}>
          Built by <a href="https://knauernever.com" target="_blank" rel="noopener noreferrer">KnauerNever.com</a><LegalLinks />
          {' · '}<span title={SITE_RUNS_NOTE.body}>{SITE_RUNS_SHORT}</span>
        </div>
      </footer>
    </div>
  )
}
