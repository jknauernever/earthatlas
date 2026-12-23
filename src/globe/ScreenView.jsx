/**
 * Screen mode of the globe viewer: what /:subsite/vr shows in a browser with no headset, and the base the headset
 * and dome outputs build on. The three.js scene and renderer live in ./scene and ./outputs/screen.js; this file is
 * the page around them, made from the site's shared parts:
 *
 *   SiteBrand, MapSheet, DatasetRow, SourcesFooter   the left panel standard (src/components/panel)
 *   TimeBar, usePlayback, timeLabel                  the one time bar (docs/TIME_BAR.md)
 *
 * Every word and number on the page comes from the layer's descriptor and features (./contract/schema.js).
 *
 * Time. The data is the layer's playback span up to now (30 days for quakes). At rest the globe shows the
 * layer's default window (7 days) ending now, and reloads on the layer's refresh interval. Press play and the
 * span runs from its start: each item appears at its moment and fades over the layer's trail. Reaching now
 * returns to the resting view and live refresh.
 *
 * Views. On a flat screen the page shows the globe from outside, and Enter VR puts you inside it, at the Earth's
 * center with the map all around you. `?view=inside` shows the inside view on the flat screen too;
 * `?view=outside` keeps the globe in front of you in VR.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import TimeBar, { speedGroup } from '../components/timebar/TimeBar.jsx'
import { usePlayback } from '../components/timebar/usePlayback.js'
import { timeLabel } from '../components/timebar/timeLabel.js'
import MapSheet from '../components/MapSheet.jsx'
import SiteBrand from '../components/SiteBrand.jsx'
import { BRANDS } from '../lib/brand.js'
import { DatasetRow, SourcesFooter } from '../components/panel/index.js'
import CatalogRows from './CatalogRows.jsx'
import { useIsMobile } from '../hooks/useMediaQuery'
import { GlobeScene } from './scene/GlobeScene.js'
import { createScreenOutput } from './outputs/screen.js'
import { capFeatures, formatValue, rampColor } from './contract/features.js'
import { useUnlisted } from './useUnlisted.js'
import { tilesFromUrl } from './tiles/proofLayers.js'
import TransportBar from '../systems/TransportBar.jsx'          // /inmotion's own time bar, fed by its replay clock
import ZoomIndicator from '../components/ZoomIndicator.jsx'
import s from './Globe.module.css'

const HOUR = 3.6e6, DAY = 8.64e7
const LOCAL_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone
const EARTH = { large: '/globe/earth-4k.jpg', small: '/globe/earth-2k.jpg' }
const EARTH_SOURCE = {
  heading: 'Earth image',
  sources: [{
    name: 'Blue Marble Next Generation with topography and bathymetry (December)',
    href: 'https://visibleearth.nasa.gov/collection/1484/blue-marble', publisher: 'NASA Earth Observatory',
    method: 'The picture of the Earth on the globe.', citation: 'Reto Stöckli, NASA Earth Observatory',
  }],
}

const days = (n) => (n === 1 ? '24 hours' : `${n} days`)
const count = (n) => n.toLocaleString('en-US')
const VIEW = new URLSearchParams(window.location.search).get('view')
// `at=lon,lat,zoom`: where Enter VR opens. Close in (zoom 9 or more) that is the map table, when the websites' map is on.
const AT = (() => {
  const [lon, lat, zoom] = (new URLSearchParams(window.location.search).get('at') || '').split(',').map(Number)
  return [lon, lat, zoom].every(Number.isFinite) && Math.abs(lat) <= 85 ? { lon, lat, zoom } : null
})()
const INSIDE = VIEW === 'inside'

/** A website's own popup card, shown as that website draws it (its own HTML and styles; `mount` wires its tabs). */
function SiteCard({ html, mount, choices, onPick }) {
  const el = useRef(null)
  useEffect(() => { const off = mount?.(el.current); return () => { if (typeof off === 'function') off() } }, [html, mount])
  // "What's here": a row opens that item's own card
  useEffect(() => {
    const root = el.current
    if (!choices || !root) return undefined
    const click = (ev) => { const b = ev.target.closest?.('[data-fp-pick]'); if (b) choices[Number(b.dataset.fpPick)]?.().then((card) => card && onPick(card)) }
    root.addEventListener('click', click)
    return () => root.removeEventListener('click', click)
  }, [choices, onPick])
  return <div ref={el} className="ea-site-card" dangerouslySetInnerHTML={{ __html: html }} />
}

export default function ScreenView({ layer, site = null }) {
  const d = layer.descriptor
  const siteBrand = site?.brand ? BRANDS.find((b) => b.id === site.brand) : null   // a partner's own tool carries their logo
  const title = site ? site.title : d.title          // a layers-first subsite (layers/index.js GLOBE_SITES) has its own name
  useUnlisted(`${title} ${INSIDE ? 'from inside the globe' : 'in 3D'} | EarthAtlas`)
  const isMobile = useIsMobile()
  const holder = useRef(null)
  const sceneRef = useRef(null)
  const outputRef = useRef(null)

  const spanMs = d.playback.span_days * DAY
  const restMs = d.default_window_days * DAY
  const trailMs = d.playback.trail_hours * HOUR
  const rate = spanMs / d.playback.seconds_at_1x          // data ms per real second at 1×

  const [data, setData] = useState({ features: [], total: 0, dropped: 0, at: 0 })
  const [status, setStatus] = useState('loading')         // loading | ready | error
  const [now, setNow] = useState(() => Date.now())        // the right-hand end of the timeline
  const [t, setT] = useState(now)                         // the moment on screen
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [on, setOn] = useState(site ? site.pointsOn : true)
  const [selected, setSelected] = useState(null)
  const placeAsk = useRef(0)
  const [canVR, setCanVR] = useState(false)             // this browser can start a VR session (headset or emulator)
  const [inVR, setInVR] = useState(false)
  const [vrError, setVrError] = useState(null)
  const [proof, setProof] = useState(null)
  const [, setLayerTick] = useState(0)             // a catalog layer was switched, or the catalog arrived
  // What the shared ZoomIndicator needs from a map: its zoom, and a call when it changes.
  const [zoomSource, setZoomSource] = useState(null)
  useEffect(() => {
    const timers = new Map()
    setZoomSource({
      getZoom: () => outputRef.current?.zoomLevel ?? 0,
      on: (_, fn) => timers.set(fn, setInterval(fn, 250)),
      off: (_, fn) => { clearInterval(timers.get(fn)); timers.delete(fn) },
    })
    return () => { for (const id of timers.values()) clearInterval(id) }
  }, [])
  const live = !playing && t >= now - 1000
  const windowMs = live ? restMs : trailMs
  const stateRef = useRef({})
  stateRef.current = { live, playing }
  // What the headset's own frame loop reads and calls (it cannot wait for a React render)
  const xr = useRef({ t: null, synced: 0 })
  const liveRef = useRef({})
  // Time for the catalog's grid layers: /inmotion's replay clock (proof.player, tiles/layerPlayer.js). It owns the
  // time bar while the point layer is off; with earthquakes on, the bar is theirs and the layers rest at now.
  const [layerClock, setLayerClock] = useState(null)
  const [clockTick, setClockTick] = useState(0)
  const clockRef = useRef(null)

  // ─── The scene and its screen output (made once) ──────────────────────────
  useEffect(() => {
    const scene = new GlobeScene()
    scene.setLayer(d)
    const proof = tilesFromUrl(scene, site)                 // ?earth=tiles: the tiled-Earth proof
    setProof(proof)
    proof?.subscribe(() => setLayerTick((n) => n + 1))
    scene.setInside(INSIDE)
    sceneRef.current = scene
    const output = createScreenOutput({ container: holder.current, globeScene: scene, earthUrls: EARTH, inside: INSIDE, home: site?.home || null,
      onSelect: (f) => { placeAsk.current++; setSelected(f || null) },
      headsetHooks: {
        // a click, trigger or pinch off any marker: what the layers that are on show there (tiles/readout.js)
        onPlace: proof?.readAt ? (lon, lat, reach) => {
          const ask = ++placeAsk.current
          proof.readAt(lon, lat, reach).then((card) => { if (ask === placeAsk.current) setSelected(card) })
        } : undefined,
        vrInside: VIEW !== 'outside',
        startAt: AT || (site?.home ? { ...site.home, zoom: Math.max(site.home.zoom, 11) } : null),   // a site with a home opens VR on the map screen there
        layers: proof?.mapbox ? proof : null,            // the catalog's layers, switchable from the VR panel
        onSession: (on) => { xr.current.t = null; setInVR(on) },
        onTogglePlay: () => (clockRef.current ? clockRef.current.toggle() : liveRef.current.toggle()),
        ...(site?.noPoints ? {} : { onTogglePoints: () => setOn((v) => !v) }),          // the Earthquakes switch on the VR Layers panel
        onSpeed: (x) => (clockRef.current ? clockRef.current.setSpeed(x) : setSpeed(x)),
        onLive: () => (clockRef.current ? clockRef.current.toLive() : liveRef.current.goLive()),
        tick: (ms) => liveRef.current.tick(ms),
      } })
    outputRef.current = output
    let alive = true
    const check = () => output.headset.supported().then((ok) => { if (alive) setCanVR(ok) })
    check()
    navigator.xr?.addEventListener?.('devicechange', check)
    if (import.meta.env.DEV) window.__eaGlobe = { scene, output, proof, recheckVR: check }   // for checks from the console
    return () => { alive = false; proof?.dispose(); navigator.xr?.removeEventListener?.('devicechange', check); output.dispose(); scene.dispose(); sceneRef.current = null; outputRef.current = null }
  }, [d])

  // ─── Load, then reload on the layer's interval while showing now ──────────
  const load = useCallback(async (announce, signal) => {
    try {
      const collection = await layer.load(signal)
      if (signal?.aborted) return
      const { features, dropped } = capFeatures(collection.features, d.max_features)
      const at = Date.now()
      const fresh = sceneRef.current?.setFeatures(features, { announce }) || 0
      setData({ features, total: collection.features.length, dropped, at, fresh })
      setStatus('ready')
      if (stateRef.current.live || !announce) { setNow(at); setT(at) }
    } catch (err) {
      if (signal?.aborted || err?.name === 'AbortError') return
      setStatus((cur) => (cur === 'ready' ? cur : 'error'))   // a failed refresh keeps what is on screen
    }
  }, [layer, d])
  useEffect(() => {
    const ac = new AbortController()
    load(false, ac.signal)
    const id = setInterval(() => {
      const { live: isLive, playing: isPlaying } = stateRef.current
      if (isLive && !isPlaying && !document.hidden) load(true, ac.signal)
    }, d.refresh_seconds * 1000)
    return () => { ac.abort(); clearInterval(id) }
  }, [load, d])

  // ─── The clock: shared playback (usePlayback), one cursor handed to the scene ─
  // In a headset the page's animation frames stop, so the headset's own loop moves the same cursor (tick, below).
  usePlayback({ playing: playing && !inVR, speed, rate, onAdvance: (ms) => setT((cur) => {
    const next = cur + ms
    if (next >= now) { setPlaying(false); return now }
    return next
  }) })
  useEffect(() => {
    if (inVR && playing) return   // the headset loop is setting the clock every frame
    sceneRef.current?.setClock({ t, windowMs, fade: live ? 'age' : 'trail', pulseMs: playing ? rate * speed * 0.7 : 0 })
  }, [t, windowMs, live, playing, rate, speed, data, inVR])
  useEffect(() => { sceneRef.current?.setLayerVisible(on) }, [on])
  useEffect(() => {
    sceneRef.current?.select(selected?.id ?? null)
    if (selected && !selected.reading) outputRef.current?.face(selected.id)
  }, [selected, data])

  const min = now - spanMs
  const seek = (v) => { setPlaying(false); setT(Math.max(min, Math.min(now, v))) }
  const toggle = () => {
    if (!playing && t >= now - 1000) setT(min)   // play from now starts the span over
    setPlaying((p) => !p)
  }
  const goLive = () => { setPlaying(false); setT(now); load(true) }
  // Headset playback: same rate rule and speeds as usePlayback, driven by the headset's frames. The scene gets
  // every frame; React hears about it four times a second, for the labels.
  const tick = (ms) => {
    const x = xr.current
    if (!playing) { x.t = null; return }
    x.t = (x.t ?? t) + (rate * speed * ms) / 1000
    if (x.t >= now) { x.t = null; setPlaying(false); setT(now); return }
    sceneRef.current?.setClock({ t: x.t, windowMs: trailMs, fade: 'trail', pulseMs: rate * speed * 0.7 })
    const at = performance.now()
    if (at - x.synced > 250) { x.synced = at; setT(x.t) }
  }
  liveRef.current = { toggle: () => { xr.current.t = null; toggle() }, goLive, tick }
  const enterVR = async () => {
    setVrError(null)
    try { await outputRef.current.headset.enter() } catch (err) {
      // Say what the browser said: in a headset there is no console to look in.
      const why = [err?.name, err?.message].filter(Boolean).join(': ') || String(err)
      setVrError(`VR did not start (${err?.step === 'start' ? 'the session opened but could not be shown' : 'the browser refused the session'}). ${why}`)
    }
  }

  // ─── Keep the globe in the space the panel and the time bar leave free ────
  useEffect(() => {
    const measure = () => {
      if (!outputRef.current) return
      if (window.innerWidth <= 768) { outputRef.current.setInset(0, 96); return }
      let right = 0
      for (const el of document.querySelectorAll('[data-ea-left-nav]')) {
        const r = el.getBoundingClientRect()
        if (r.width && r.height > 120) right = Math.max(right, r.right)
      }
      outputRef.current.setInset(Math.round(right), 96)
    }
    measure()
    const id = setInterval(measure, 500)
    window.addEventListener('resize', measure)
    return () => { clearInterval(id); window.removeEventListener('resize', measure) }
  }, [])

  const shown = useMemo(() => {
    let n = 0
    for (const f of data.features) { const age = t - Date.parse(f.properties.time); if (age >= 0 && age < windowMs) n++ }
    return n
  }, [data, t, windowMs])

  const label = timeLabel({ at: t / 1000, hours: windowMs / HOUR, timeZone: LOCAL_ZONE })
  const shownText = live ? `${count(shown)} shown from the past ${days(d.default_window_days)}` : `${count(shown)} shown from these ${d.playback.trail_hours} hours`
  useEffect(() => {
    const player = proof?.player
    if (!player) return undefined
    let last = 0
    const hear = () => {
      setLayerClock(player.controller)
      const now = performance.now()
      if (now - last > 200) { last = now; setClockTick((n) => n + 1) }      // the VR panel's readout, a few times a second
    }
    hear()
    return player.subscribe(hear)
  }, [proof])
  const rc = !on ? layerClock : null
  clockRef.current = rc
  useEffect(() => { if (on && layerClock && !layerClock.atLive) layerClock.toLive() }, [on, layerClock])

  // The headset's panels say the same things as this page's panel and time bar.
  useEffect(() => {
    if (rc) {
      const meta = rc.tape.metaAt(rc.t), day = new Date(meta.valid_ms).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
      const hm = new Date(meta.valid_ms).toISOString().slice(11, 16)
      outputRef.current?.headset.setState({ title, logo: siteBrand?.logo?.dark || null, pointsOn: false, hasClock: true, descriptor: d, playing: rc.playing, speed: rc.speed,
        timeLabel: rc.daily ? day : `${day} · ${hm} UTC`, countText: `${proof.player.lead?.name || 'Layers'} over time`,
        progress: (rc.t - rc.windowStart) / Math.max(1, rc.end_ms - rc.windowStart), live: rc.atLive, selected })
      return
    }
    outputRef.current?.headset.setState({ title, logo: siteBrand?.logo?.dark || null, pointsOn: on, hasClock: false, descriptor: d, playing, speed, timeLabel: label, countText: status === 'ready' ? shownText : 'Loading…',
      progress: (t - min) / spanMs, live, selected })
  }, [d, title, on, playing, speed, label, shownText, status, t, min, spanMs, live, selected, inVR, rc, clockTick, proof])

  const [lo, hi] = d.value_range
  const stops = [[lo, rampColor(d.color_ramp, lo)], ...d.color_ramp.filter(([v]) => v > lo && v < hi), [hi, rampColor(d.color_ramp, hi)]]
  const gradient = `linear-gradient(to right, ${stops.map(([v, c]) => `${c} ${(((v - lo) / (hi - lo)) * 100).toFixed(1)}%`).join(', ')})`
  const mid = Math.round((lo + hi) / 2)
  const refreshText = d.refresh_seconds % 60 === 0 ? `${d.refresh_seconds / 60} minutes` : `${d.refresh_seconds} seconds`
  const credit = <a href={d.credit.url} target="_blank" rel="noopener noreferrer">{d.credit.text}</a>

  const statusLine = status === 'loading' ? 'Loading…'
    : status === 'error' ? <span className={s.error}>Could not load {d.title.toLowerCase()} from {d.credit.text}. Reload the page to try again.</span>
    : (
      <>
        {shownText}
        {' · '}{credit}
        {data.dropped > 0 && <span className={s.statusNote}>Showing the {count(data.features.length)} largest of {count(data.total)} from the past {days(d.playback.span_days)}.</span>}
      </>
    )

  return (
    <div className={s.container}>
      <div className={s.stage} ref={holder} />
      {/* the shared zoom badge (docs/MAP_TOOL_CONVENTIONS.md), reading this viewer's zoom on the same scale */}
      {zoomSource && <ZoomIndicator map={zoomSource} />}

      {on && <TimeBar shifted={!isMobile} timeZone={LOCAL_ZONE}
        label={label}
        live={live} onLive={goLive} liveLabel="Now" goLiveLabel="Go to now" endLabel="Now"
        playing={playing} onToggle={toggle}
        onStep={(dir, big) => seek(t + dir * (big ? DAY : 6 * HOUR))} stepTitle="six hours"
        min={min} max={now} step={60000} value={t} onSeek={seek} windowMs={windowMs}
        groups={[speedGroup(speed, setSpeed)]} />}
      {rc && <TransportBar controller={rc} shifted={!isMobile} sourceName={proof.player.lead?.sourceName || proof.player.lead?.name || ''} sourceUrl={proof.player.lead?.sourceUrl}
        range={proof.player.rangeOf(proof.player.lead?.id)} onRange={proof.player.lead?.tape?.year ? (k) => proof.player.setRange(proof.player.lead.id, k) : undefined} />}

      <SiteBrand styles={s} {...(siteBrand ? { brand: siteBrand } : {})}>
        <span className={s.subBadge}>{title} · 3D</span>
      </SiteBrand>

      <MapSheet title={title} className={s.panel} desktopCollapsible={false}
        summary={status === 'ready' ? `${count(shown)} on the globe` : status === 'error' ? 'Data unavailable' : 'Loading…'}>
        <div className={s.panelBody}>
          {!site?.noPoints && <DatasetRow storageKey={`globe.${d.id}`} name={d.title}
            sub={`Past ${days(d.default_window_days)}`}
            icon={<Dot />} hue={rampColor(d.color_ramp, (lo + hi) / 2)} on={on} onToggle={() => setOn((v) => !v)}
            status={<div className={s.status}>{statusLine}</div>}
            legend={(
              <div className={s.legend}>
                <div className={s.legendLabel}>{d.value_label || d.title}</div>
                <div className={s.legendBar} style={{ background: gradient }} />
                <div className={s.legendScale}><span>{formatValue(d, lo)}</span><span>{formatValue(d, mid, 0)}</span><span>{formatValue(d, hi, 0)}+</span></div>
                <div className={s.legendSizes}>
                  {[0, 0.5, 1].map((k) => <i key={k} style={{ width: 7 + k * 17, height: 7 + k * 17, borderColor: rampColor(d.color_ramp, lo + (hi - lo) * k) }} />)}
                  <span>Larger circle, larger {(d.value_label || 'value').toLowerCase()}</span>
                </div>
                <div className={s.legendNote}>Brighter circles are more recent.</div>
              </div>
            )}
            info={(
              <>
                Each circle is one record from {credit}. The globe shows the past {days(d.default_window_days)} and
                reloads every {refreshText}. Press play to run the past {days(d.playback.span_days)}. Click or tap a
                circle for its details and a link to the original record.
              </>
            )} />}
          <CatalogRows proof={proof} styles={s} />
          <SourcesFooter basemap={false}
            sections={[
              { heading: d.title, sources: [{ name: d.credit.text, href: d.credit.url,
                method: `The past ${days(d.playback.span_days)}, read by your browser and reloaded every ${refreshText}. Each item links to its original record.` }] },
              ...(proof?.catalog ? proof.catalog.filter((l) => proof.isOn(l.id)).map((l) => ({ heading: l.name, sources: [{ name: l.source.name, href: l.source.url, method: l.kind === 'grid' ? 'The same data and color ramp as on /inmotion, with its history on the time bar.' : l.id === 'emissions' ? 'The same facility tiles as on /inmotion, each sized by its yearly total.' : l.kind === 'picture' ? 'The same pictures /inmotion loads onto its map.' : l.kind === 'flow' ? 'The same field and moving streaks as on /inmotion.' : l.kind === 'points' ? 'The same data, colors and sizes as on /inmotion.' : 'Vessel track tiles, the same ones /ships draws.' }] })) : []),
              EARTH_SOURCE,
            ]} />
        </div>
      </MapSheet>

      {selected && (
        <aside className={`${s.card} ${selected.popup ? (selected.popupWide ? s.cardSiteWide : s.cardSite) : selected.sections?.some((x) => x.html) ? (selected.sections.some((x) => x.wide) ? s.cardSiteWide : s.cardSite) : ''}`} aria-label="Selected item">
          <button type="button" className={s.cardClose} onClick={() => setSelected(null)} aria-label="Close">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
          <div className={s.cardTitle}>
            <i className={s.cardDot} style={{ background: selected.reading ? selected.properties.color : rampColor(d.color_ramp, selected.properties.value) }} />
            {selected.properties.label}
          </div>
          {selected.reading ? (
            // each layer's own popup facts, each with its own source, as on /inmotion
            <>
              {selected.popup ? <SiteCard key={selected.id} html={selected.popup} mount={selected.mount} /> : selected.sections.map((x, n) => (x.html ? <SiteCard key={selected.id + n} html={x.html} mount={x.mount} choices={x.choices} onPick={setSelected} /> : (
                <div key={n} className={s.cardSection}>
                  {n > 0 && <div className={s.cardHead}>{x.head}</div>}
                  <div className={s.cardBig}>{x.big}{x.alt ? <span> · {x.alt}</span> : null}</div>
                  {x.meta && <p className={s.cardMeta}>{x.meta}</p>}
                  {x.links.map((l) => <a key={l.href + l.label} className={s.cardLink} href={l.href} target="_blank" rel="noopener noreferrer">{l.label}</a>)}
                </div>
              )))}
              {!selected.popup && <div className={s.cardWhere}>{selected.properties.details[selected.properties.details.length - 1].value}</div>}
            </>
          ) : (
            <>
              <dl className={s.cardDetails}>
                {selected.properties.details.map((x) => <div key={x.name}><dt>{x.name}</dt><dd>{x.value}</dd></div>)}
              </dl>
              <a className={s.cardLink} href={selected.properties.source_url} target="_blank" rel="noopener noreferrer">Source: {d.credit.text} ↗</a>
            </>
          )}
        </aside>
      )}

      {canVR && !inVR && (
        <button type="button" className={s.enterVR} onClick={enterVR}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 8.5A2.5 2.5 0 0 1 5.5 6h13A2.5 2.5 0 0 1 21 8.5v7a2.5 2.5 0 0 1-2.5 2.5h-2.6a2 2 0 0 1-1.7-.9l-.9-1.4a1.5 1.5 0 0 0-2.6 0l-.9 1.4a2 2 0 0 1-1.7.9H5.5A2.5 2.5 0 0 1 3 15.5z" /><circle cx="8" cy="11.5" r="1.6" /><circle cx="16" cy="11.5" r="1.6" />
          </svg>
          Enter VR
        </button>
      )}
      {inVR && <div className={s.inVR}>Showing in the headset. Use "Leave VR" on the panel there to come back.</div>}
      {vrError && <div className={s.vrError} role="alert">{vrError}</div>}

      <div className={`${s.creditLine} ${!on && !rc ? s.creditLow : ''}`}>
        {on && <>{d.title}: {credit} · </>}{proof ? null : <>Earth image: <a href={EARTH_SOURCE.sources[0].href} target="_blank" rel="noopener noreferrer">NASA Blue Marble</a></>}
        {proof && proof.credits.map((c) => <span key={c.name}>{c.name === 'Map' ? '' : ' · '}{c.name}: <a href={c.url} target="_blank" rel="noopener noreferrer">{c.text}</a></span>)}
      </div>
    </div>
  )
}

const Dot = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
    <circle cx="8" cy="8" r="2.2" fill="currentColor" stroke="none" /><circle cx="8" cy="8" r="5.6" />
  </svg>
)
