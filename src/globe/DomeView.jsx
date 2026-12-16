/**
 * The dome page: /:subsite/dome. A black, full-window page whose only picture is the fisheye circle drawn by
 * ./outputs/dome.js, or with ?preview=1 the same picture on the inside of a virtual dome.
 *
 * Nothing on the dome itself is DOM. This file adds only what a presenter needs at a laptop, and only while the
 * mouse is moving: a list of the keys, a full-screen button, and "Enter VR" on the preview. It all fades after a
 * few seconds, so nothing but the image reaches a projector.
 *
 * URL options (the only URL state on these pages, as the plan says):
 *   preview=1          the virtual dome instead of the bare fisheye
 *   view=outside       a globe floating toward the front, instead of the Earth on the dome itself (the default)
 *   preset=mu2         Digitarium Mu 2: a 2160-pixel circle in a 3840 x 2160 frame, 175°
 *   fov=180            field of view in degrees (90 to 220)
 *   lens=equidistant   or equisolid, stereographic, orthographic
 *   el=45 az=0         where the place in focus (or the outside globe) sits: degrees up from the horizon, degrees right of front
 *   zoom=1             inside view: 1 to 4 times nearer. size=56: outside view, the globe's width in degrees
 *   play=1 loop=1      start playing; with loop, play again after each pass (an unattended show)
 *   rotate=1           start with slow rotation on
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { GlobeScene } from './scene/GlobeScene.js'
import { createDomeOutput, DEFAULTS, LENSES, PRESETS } from './outputs/dome.js'
import { capFeatures } from './contract/features.js'
import { useUnlisted } from './useUnlisted.js'
import s from './Globe.module.css'
import MapSheet from '../components/MapSheet.jsx'
import { DatasetRow } from '../components/panel/index.js'
import CatalogRows from './CatalogRows.jsx'
import { rampColor } from './contract/features.js'
import { BRANDS } from '../lib/brand.js'
import { tilesFromUrl } from './tiles/proofLayers.js'

const EARTH = { large: '/globe/earth-4k.jpg', small: '/globe/earth-2k.jpg' }
const CHROME_MS = 3500

export const KEYS = [
  ['Drag', 'Turn the Earth any way: the spot you grab follows the pointer'],
  ['Scroll', 'Zoom in or out'],
  ['U', 'North up: right the Earth, keeping the same place in front'],
  ['← →', 'Turn the Earth'],
  ['↑ ↓', 'Tilt it'],
  ['+  −', 'Zoom in or out'],
  ['Page Up / Page Down', 'Raise or lower the place in focus on the dome'],
  ['N  P', 'Next or previous significant item'],
  ['Click', 'Select an item, or read the layers at that place'],
  ['L', 'Show or hide the layer list'],
  ['Esc', 'Clear the selection'],
  ['R', 'Slow rotation on or off'],
  ['Space', 'Play or pause'],
  ['1  2  4', 'Playback speed'],
  ['Home', 'Back to now'],
  ['[  ]', 'Step earlier or later in time'],
  ['Y', 'Past year or recent history, for a layer that keeps both'],
  ['M', 'Next page of a long info tag'],
  ['T', 'Next tab of an info tag (or click the tab)'],
  ['0', 'Reset the view'],
  ['F', 'Full screen'],
  ['?', 'Show or hide this list'],
]
export const PAD = [
  ['Left stick', 'Turn and tilt'],
  ['Right stick, up and down', 'Zoom in or out'],
  ['A', 'Play or pause'],
  ['B', 'Slow rotation on or off'],
  ['X', 'Playback speed'],
  ['Y', 'Back to now'],
  ['Bumpers or D-pad left and right', 'Previous or next significant item'],
  ['Start', 'Reset the view'],
  ['Back, or a stick pressed in', 'North up'],
]

function readOptions() {
  const q = new URLSearchParams(window.location.search)
  const on = (k) => q.get(k) === '1' || q.get(k) === 'true'
  const preset = PRESETS[q.get('preset')] ? q.get('preset') : null
  const lens = LENSES.includes(q.get('lens')) ? q.get('lens') : DEFAULTS.lens
  return { preview: on('preview'), preset, lens, view: q.get('view') === 'outside' ? 'outside' : 'inside', zoom: q.get('zoom'), fov: q.get('fov'), el: q.get('el'), az: q.get('az'), size: q.get('size'), cube: q.get('cube'),
    play: on('play'), loop: on('loop'), rotate: on('rotate') }
}

export default function DomeView({ layer, site = null }) {
  const d = layer.descriptor
  const [options] = useState(readOptions)
  useUnlisted(`${site ? site.title : d.title} on the dome${options.preview ? ' (preview)' : ''} | EarthAtlas`)
  const holder = useRef(null)
  const sceneRef = useRef(null)
  const outputRef = useRef(null)
  const [chrome, setChrome] = useState(true)
  const [help, setHelp] = useState(false)
  const [canVR, setCanVR] = useState(false)
  const [inVR, setInVR] = useState(false)
  const [vrError, setVrError] = useState(null)
  const [proof, setProof] = useState(null)
  const [, setLayerTick] = useState(0)
  const [pointsOn, setPointsOn] = useState(site ? site.pointsOn : true)
  const [layersOpen, setLayersOpen] = useState(!!site)
  const [noGL, setNoGL] = useState(false)
  const pointsRef = useRef(pointsOn)
  pointsRef.current = pointsOn

  useEffect(() => {
    const scene = new GlobeScene()
    scene.setLayer(d)
    const proof = tilesFromUrl(scene, site)                 // ?earth=tiles: the tiled-Earth proof
    setProof(proof)
    proof?.subscribe(() => setLayerTick((n) => n + 1))
    // the layers keep the dome's time: its clock plays and scrubs them, as the time bar does on the web
    const follow = setInterval(() => {
      const rc = proof?.player?.controller, clock = outputRef.current?.clock
      if (!rc || !clock || !pointsRef.current) return     // with the point layer off the layers' own clock leads
      if (clock.live) { if (!rc.atLive) rc.toLive() } else rc.seek(clock.t)
    }, 200)
    sceneRef.current = scene
    const player = () => proof?.player
    let output
    try {
      output = createDomeOutput({ container: holder.current, globeScene: scene, descriptor: d, earthUrls: EARTH, options: site?.home ? { ...options, home: site.home } : options,
      hooks: { onSession: (on) => setInVR(on),
        // what the dome's own labels and the preview's panel say and switch, on a page with a layer list
        ...(proof ? { title: site ? site.title : d.title, layers: proof, noPoints: !!site?.noPoints, logo: (site?.brand && BRANDS.find((b) => b.id === site.brand)?.logo?.dark) || null, pointsOn: () => pointsRef.current, ...(site?.noPoints ? {} : { onTogglePoints: () => setPointsOn((v) => !v) }),
          layerClock: () => (pointsRef.current ? null : player()?.controller || null),
          range: () => { const lead = player()?.lead; return lead?.tape?.year ? player().rangeOf(lead.id) : undefined },
          onRange: (k) => { const lead = player()?.lead; if (lead) player().setRange(lead.id, k).then(() => outputRef.current?.refresh()) } } : {}),
        // a pinch or trigger off any marker: what the layers that are on show there, as the tag
        onPlace: (lon, lat, reach, zoom) => proof?.readAt?.(lon, lat, reach, zoom).then((card) => outputRef.current?.select(card, false)) } })
      if (site?.home?.zoom && !options.zoom && options.view !== 'outside') output.zoomTo(site.home.zoom + 1)   // open on the site's own place
    } catch (err) {
      // no WebGL (graphics switched off or crashed in this browser): say so, rather than a blank page
      console.error(err); setNoGL(true); setProof(null); clearInterval(follow); proof?.dispose(); scene.dispose()
      return undefined
    }
    outputRef.current = output
    if (import.meta.env.DEV) window.__eaGlobe = { scene, output, proof }   // for checks from the console
    let alive = true
    const check = () => output.supported().then((ok) => { if (alive) setCanVR(ok) })
    check()
    navigator.xr?.addEventListener?.('devicechange', check)
    if (import.meta.env.DEV) window.__eaDome = { scene, output }   // for checks from the console
    return () => { alive = false; clearInterval(follow); proof?.dispose(); navigator.xr?.removeEventListener?.('devicechange', check); output.dispose(); scene.dispose(); sceneRef.current = null; outputRef.current = null }
  }, [d, options, site])
  useEffect(() => { sceneRef.current?.setLayerVisible(pointsOn); outputRef.current?.refresh() }, [pointsOn, proof])

  // Load, then reload on the layer's interval while the dome is showing now.
  const load = useCallback(async (announce, signal) => {
    const output = outputRef.current
    try {
      const collection = await layer.load(signal)
      if (signal?.aborted || !sceneRef.current) return
      const { features } = capFeatures(collection.features, d.max_features)
      sceneRef.current.setFeatures(features, { announce })
      output?.clock.setNow(Date.now())
      output?.setStatus('ready')
    } catch (err) {
      if (signal?.aborted || err?.name === 'AbortError') return
      if (!sceneRef.current?.count) output?.setStatus('error')   // a failed refresh keeps what is on the dome
    }
  }, [layer, d])
  useEffect(() => {
    const ac = new AbortController()
    load(false, ac.signal)
    const id = setInterval(() => {
      const clock = outputRef.current?.clock
      if (clock && clock.live && !clock.playing) load(true, ac.signal)
    }, d.refresh_seconds * 1000)
    return () => { ac.abort(); clearInterval(id) }
  }, [load, d])

  // Presenter furniture: there while the mouse moves, gone a few seconds after it stops.
  useEffect(() => {
    let timer = setTimeout(() => setChrome(false), CHROME_MS)
    const wake = () => { setChrome(true); clearTimeout(timer); timer = setTimeout(() => setChrome(false), CHROME_MS) }
    window.addEventListener('pointermove', wake)
    window.addEventListener('pointerdown', wake)
    return () => { clearTimeout(timer); window.removeEventListener('pointermove', wake); window.removeEventListener('pointerdown', wake) }
  }, [])
  const fullScreen = () => {
    if (document.fullscreenElement) document.exitFullscreen?.()
    else document.documentElement.requestFullscreen?.().catch(() => {})
  }
  useEffect(() => {
    const onKey = (ev) => {
      if (ev.metaKey || ev.ctrlKey || ev.altKey) return
      if (ev.key === '?' || ev.key === 'h' || ev.key === 'H') setHelp((v) => !v)
      else if (ev.key === 'f' || ev.key === 'F') fullScreen()
      else if (ev.key === 'l' || ev.key === 'L') { setLayersOpen((v) => !v); setChrome(true) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const enterVR = async () => {
    setVrError(null)
    try { await outputRef.current.enterVR() } catch (err) {
      const why = [err?.name, err?.message].filter(Boolean).join(': ') || String(err)
      setVrError(`VR did not start (${err?.step === 'start' ? 'the session opened but could not be shown' : 'the browser refused the session'}). ${why}`)
    }
  }

  // In a browser that can start VR the bar stays: a headset has no mouse to wake it, so a pinch on a faded
  // Enter VR would only wake the bar. The projector's fisheye image still clears itself.
  const show = chrome || help || (options.preview && canVR)
  const fov = outputRef.current?.fov
  return (
    <div className={s.dome} style={{ cursor: show || options.preview ? undefined : 'none' }}>
      <div ref={holder} className={s.stage} />
      {noGL && <div className={s.vrError} role="alert">This browser cannot draw 3D graphics right now (WebGL is off or has crashed). Quit and reopen the browser, then load this page again.</div>}
      {inVR && <div className={s.inVR}>Showing in the headset. Squeeze both grips for a second to leave VR. With bare hands, pinch Leave VR on the panel to your left.</div>}
      {!inVR && show && layersOpen && proof?.catalog && (
        // the presenter's layer list: the same rows as the web page, there with the rest of the furniture
        <MapSheet title={site ? site.title : d.title} className={s.panel} desktopCollapsible={false} summary="Layers on the dome">
          <div className={s.panelBody}>
            {!site?.noPoints && <DatasetRow storageKey={`globe.dome.${d.id}`} name={d.title} sub="Circles on the globe" hue={rampColor(d.color_ramp, (d.value_range[0] + d.value_range[1]) / 2)}
              icon={<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="7" /></svg>}
              on={pointsOn} onToggle={() => setPointsOn((v) => !v)} />}
            <CatalogRows proof={proof} styles={s} />
          </div>
        </MapSheet>
      )}
      {!inVR && (
        <div className={`${s.domeChrome} ${show ? '' : s.domeChromeOff}`}>
          <div className={s.domeBar}>
            <a href={`/${site ? site.id : d.id}/lab`}>Test hub</a>
            <button type="button" onClick={() => setHelp((v) => !v)}>{help ? 'Hide keys' : 'Keys'}</button>
            {proof?.catalog && <button type="button" onClick={() => setLayersOpen((v) => !v)}>{layersOpen ? 'Hide layers' : 'Layers'}</button>}
            <button type="button" onClick={() => outputRef.current?.actions.north()}>North up</button>
            <button type="button" onClick={fullScreen}>Full screen</button>
            {options.preview && canVR && <button type="button" className={s.domeVR} onClick={enterVR}>Enter VR</button>}
          </div>
          <div className={s.domeNote}>
            {options.preview ? 'Dome preview: drag to turn the Earth, scroll to zoom. Hold Shift and drag to look around the dome.' : 'Dome fisheye: the image a projector shows. Drag to turn the Earth, scroll to zoom.'}
            {fov ? ` ${fov}° ${outputRef.current.lens}${options.preset ? `, ${options.preset} preset` : ''}.` : ''}
            {proof && proof.credits.map((c) => <span key={c.name}> · {c.name}: <a href={c.url} target="_blank" rel="noopener noreferrer">{c.text}</a></span>)}
          </div>
          {vrError && <div className={s.vrError} role="alert">{vrError}</div>}
          {help && (
            <div className={s.domeHelp}>
              <h2>Keyboard</h2>
              <dl>{KEYS.map(([k, what]) => <div key={k}><dt>{k}</dt><dd>{what}</dd></div>)}</dl>
              <h2>Gamepad</h2>
              <dl>{PAD.map(([k, what]) => <div key={k}><dt>{k}</dt><dd>{what}</dd></div>)}</dl>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
