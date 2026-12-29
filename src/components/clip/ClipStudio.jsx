/**
 * ClipStudio — the "record a clip" UI, shared by every EarthAtlas map site.
 *
 * On a partner's host the partner's logo is added to every clip (lib/brand.js); pages do not pass logos.
 *
 * Props: getMap() → the Mapbox map; getBrand() → what is burned into the video (see clipRecorder.js);
 * getOverlays() → extra canvases over the map (only /inmotion has them); onBeforeRecord(); defaultMode;
 * className → replaces the launcher's position (default: top-right column, under Share).
 *
 * Launcher button (top-right, under the share button) → options panel
 * (length + camera mode) → 3·2·1 countdown → recording HUD → preview modal
 * with Download / native Share. The panel's Photo tab takes a still instead: the same picture as one frame of a
 * clip, in a chosen shape, with the view's QR code in the corner (capturePhoto). The heavy lifting lives in clipRecorder.js;
 * this component owns the camera during Drift mode and the interaction
 * locking during Hold/Drift so a stray drag can't ruin a take.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ClipRecorder, clipSupport, mapboxBasemapSource, capturePhoto, renderPhotoOverlay, screenPhotoSize, videoSize, CLIP_LENGTHS, PHOTO_SHAPES } from '../../lib/clipRecorder.js'
import { findWindows } from '../../lib/clipDomLayer.js'
import { brand as hostBrand } from '../../lib/brand.js'
import styles from './ClipStudio.module.css'

const MODES = [
  { id: 'drift', label: 'Drift', sub: 'slow auto-rotation' },
  { id: 'hold', label: 'Hold', sub: 'camera stays put' },
  { id: 'live', label: 'Live', sub: 'you pan, zoom and click' },
]
const CAMERA_HANDLERS = ['dragPan', 'scrollZoom', 'boxZoom', 'dragRotate', 'touchZoomRotate', 'doubleClickZoom', 'keyboard']

// Photo tab: take everything that will not be in the picture off the screen, so the visitor sees the photo they
// will get. Works on any page without wiring: walk the page from the top, keep whatever holds the map, this tool's
// own button, or the page's own over-the-map pieces that ARE drawn (keep), and fade out every other element that
// sits over the map. Elements that do not touch the map (the rest of a long page, as on Explore) are left alone.
// Inside the map, Mapbox's buttons go too. The map's credit line goes as well: the outline's preview shows the photo's
// own credits (data, photos, © Mapbox) in its place.
// → a function that puts everything back.
function clearMapChrome(map, keep) {
  const mapEl = map.getContainer()
  const hidden = []
  const hide = (el) => { el.setAttribute('data-ea-photo-hidden', ''); hidden.push(el) }
  findWindows(mapEl, map.getCanvas(), keep).forEach(hide)
  mapEl.querySelectorAll('.mapboxgl-popup').forEach(hide)
  for (const el of mapEl.querySelectorAll('.mapboxgl-ctrl')) {
    if (!el.matches('.mapboxgl-ctrl-attrib, .mapboxgl-ctrl-logo') && !el.querySelector('.mapboxgl-ctrl-logo')) hide(el)
  }
  return () => { for (const el of hidden) el.removeAttribute('data-ea-photo-hidden') }
}

// The tool name on the page's chip, as shown (its own capitals and color). {} on a page without the chip.
function readSiteChip() {
  try {
    const chip = document.querySelector('[data-site-brand]')
    if (!chip) return {}
    const el = chip.querySelector('[data-site-tool]') || [...chip.children].filter((c) => !/Earth\s*Atlas/.test(c.textContent)).pop()
    const leaf = el && (el.children.length === 1 ? el.firstElementChild : el)
    let text = (leaf?.textContent || '').trim()
    if (!text) return {}
    const cs = getComputedStyle(leaf)
    if (cs.textTransform === 'uppercase') text = text.toUpperCase()
    return { toolText: text, toolColor: cs.color, pageChip: chip.getBoundingClientRect().width > 0 }
  } catch { return {} }
}

// What goes in the picture, for photos and videos alike (Josh 2026-12-28); the choice is remembered on every site.
const SHOW = [
  { id: 'all', label: 'Whole screen', title: 'The map with every panel, window and popup you see' },
  { id: 'map', label: 'Map only', title: 'Just the map and what is drawn on it' },
]
const SHOW_KEY = 'ea-clip-show'

const fmtSec = (s) => `0:${String(Math.max(0, Math.round(s))).padStart(2, '0')}`

export default function ClipStudio({ getMap, getOverlays, getBrand: getPageBrand, onBeforeRecord, defaultMode = 'drift', className, getDomRoot, domSelector }) {
  // On a partner's address (explore.sanjuans.org → Friends of the San Juans; lib/brand.js) the partner's logo is
  // burned into the top-left corner of every clip, from any page. "Powered by EarthAtlas" stays top-right always.
  // A new partner needs no clip work: add the brand with a white `logo.dark` and its hosts.
  // A page that is one partner's tool on every address (/shoreline is Friends') names its own brand, which wins.
  // The page's own upper-left chip ("EarthAtlas | SHIPS") is burned into every photo and video, top-left: its tool
  // name and color are read off the chip on screen (SiteBrand), so the picture matches the page.
  const getBrand = useCallback(() => {
    const page = getPageBrand()
    return { ...page, logoUrl: page.logoUrl || hostBrand?.logo?.dark || null, partnerTitle: page.partnerTitle || hostBrand?.title || null, ...readSiteChip() }
  }, [getPageBrand])
  const [ui, setUi] = useState('closed') // closed | panel | countdown | recording | finishing | shooting | preview | error
  const [kind, setKind] = useState('video') // which tab of the panel: video | photo
  const [shapeId, setShapeId] = useState('wide')
  const shape = PHOTO_SHAPES.find((s) => s.id === shapeId) || PHOTO_SHAPES[0]
  const [copied, setCopied] = useState(false)
  const [guide, setGuide] = useState(null) // { host, box }: the part of the map a photo will show
  const [seconds, setSeconds] = useState(15)
  const [show, setShowState] = useState(() => { try { return localStorage.getItem(SHOW_KEY) === 'map' ? 'map' : 'all' } catch { return 'all' } })
  const setShow = (id) => { setShowState(id); try { localStorage.setItem(SHOW_KEY, id) } catch { /* private window */ } }
  const withWindows = show === 'all'
  const [mode, setMode] = useState(defaultMode)
  const [count, setCount] = useState(3)
  const [elapsed, setElapsed] = useState(0)
  const [result, setResult] = useState(null) // { url, blob, ext, mime, name }
  const [error, setError] = useState(null)
  const recorderRef = useRef(null)
  const launcherRef = useRef(null)
  const lockedRef = useRef(null)
  const support = clipSupport()

  // Restore camera handlers and halt any drift ease. Reads refs only, so the
  // unmount effect below can stay dependency-free — an effect that re-runs on
  // parent re-renders would tear down (and cancel!) an in-flight recording.
  const getMapRef = useRef(getMap)
  getMapRef.current = getMap
  // The QR code's small library is fetched when the panel opens, so a photo never waits for it behind map tiles.
  useEffect(() => { if (ui === 'panel') import('qrcode-generator').catch(() => {}) }, [ui])
  const cleanup = useCallback(() => {
    const l = lockedRef.current
    if (l) {
      for (const h of l.handlers) { try { l.map[h].enable() } catch { /* handler gone */ } }
      lockedRef.current = null
    }
    try { getMapRef.current()?.stop() } catch { /* map gone */ }
  }, [])

  // Revoke the preview object URL when it's replaced or on unmount.
  useEffect(() => () => { if (result?.url) URL.revokeObjectURL(result.url) }, [result])
  // True unmount only — deps deliberately empty.
  useEffect(() => () => { recorderRef.current?.cancel(); cleanup() }, [cleanup])

  // Photo tab open (and while the photo is taken): only the map, its popups and pins, and this tool stay on screen.
  const photoMode = !withWindows && kind === 'photo' && (ui === 'panel' || ui === 'shooting')
  const keepRef = useRef(null)
  keepRef.current = { getOverlays, getDomRoot, domSelector }
  // The page's own over-the-map pieces the recorder already draws itself
  const drawnByRecorder = useCallback(() => {
    const { getOverlays: ov, getDomRoot: root, domSelector: sel } = keepRef.current
    try { return [...(ov ? ov() : []), ...(sel ? (root ? root() : document).querySelectorAll(sel) : [])] } catch { return [] }
  }, [])
  const pictureOf = useCallback((map) => (withWindows
    ? { windows: () => findWindows(map.getContainer(), map.getCanvas(), drawnByRecorder(), true) }
    : { popups: false }), [withWindows, drawnByRecorder])
  useEffect(() => {
    const map = photoMode ? getMapRef.current() : null
    if (!map) return undefined
    return clearMapChrome(map, [launcherRef.current, ...drawnByRecorder()])
  }, [photoMode, drawnByRecorder])

  const fileName = useCallback((ext) => {
    const brand = getBrand()
    const date = new Date().toISOString().slice(0, 10)
    const site = brand.fileSlug || window.location.pathname.split('/').filter(Boolean)[0] || 'map'
    const slug = brand.layerIds?.length ? `-${brand.layerIds.join('-')}` : ''
    return `earthatlas-${site}-${date}${slug}.${ext}`
  }, [getBrand])

  const record = useCallback(async () => {
    const map = getMap()
    if (!map) return
    if (!withWindows) onBeforeRecord?.()
    setUi('countdown')
    for (const n of [3, 2, 1]) {
      setCount(n)
      await new Promise((r) => setTimeout(r, 700))
    }

    // Hold/Drift: freeze user input so a stray drag can't ruin the take.
    if (mode !== 'live') {
      const handlers = CAMERA_HANDLERS.filter((h) => map[h]?.isEnabled())
      lockedRef.current = { map, handlers }
      for (const h of handlers) { try { map[h].disable() } catch { /* optional handler */ } }
    }
    // Drift: one linear ease across the whole take — visually it's a user
    // slowly dragging, which every overlay renderer already handles.
    if (mode === 'drift') {
      const c = map.getCenter()
      const rate = Math.min(5, Math.max(0.4, 4 / Math.pow(2, Math.max(0, map.getZoom() - 2)))) // °/s eastward
      map.easeTo({ center: [c.lng + rate * seconds, c.lat], duration: seconds * 1000, easing: (t) => t, essential: true })
    }

    const recorder = new ClipRecorder({
      // getDomRoot / domSelector: a page's own HTML over the map that lives outside Mapbox's element (/live's photos).
      basemap: { ...mapboxBasemapSource(map), ...(getDomRoot ? { container: getDomRoot } : {}), domSelector },
      overlays: getOverlays ? getOverlays() : [],
      getBrand,
      ...videoSize(map.getCanvas(), withWindows),
      ...pictureOf(map),
      onProgress: (sec, total, phase) => {
        setElapsed(sec)
        if (phase === 'finish') setUi('finishing')
      },
    })
    recorderRef.current = recorder
    if (import.meta.env.DEV) window.__clipRec = recorder // dev-only QA handle
    setElapsed(0)
    setUi('recording')
    try {
      const out = await recorder.start({ seconds })
      cleanup()
      setResult({ ...out, url: URL.createObjectURL(out.blob), name: fileName(out.ext) })
      setUi('preview')
    } catch (err) {
      cleanup()
      if (err?.message === 'cancelled') { setUi('closed'); return }
      console.error('[systems] clip recording failed:', err)
      setError(err?.message || 'Recording failed')
      setUi('error')
    } finally {
      recorderRef.current = null
    }
  }, [getMap, getOverlays, getBrand, onBeforeRecord, mode, seconds, cleanup, getDomRoot, domSelector, fileName, withWindows, pictureOf])

  // Photo tab open: outline the part of the map the picture will show (the center of the map, in the chosen shape).
  // The outline lives inside the map's own element, so it sits over the map and under the page's panels and buttons.
  const showGuide = ui === 'panel' && kind === 'photo' && !withWindows
  useEffect(() => {
    const map = showGuide ? getMapRef.current() : null
    if (!map) { setGuide(null); return undefined }
    const measure = () => {
      const c = map.getCanvas()
      const cw = c.clientWidth, ch = c.clientHeight
      if (!cw || !ch) { setGuide(null); return }
      const aspect = shape.width / shape.height
      let w = cw, h = ch
      if (w / h > aspect) w = h * aspect
      else h = w / aspect
      setGuide({ host: map.getContainer(), box: { left: (cw - w) / 2, top: (ch - h) / 2, width: w, height: h } })
    }
    measure()
    map.on('resize', measure)
    return () => { map.off('resize', measure) }
  }, [showGuide, shape])

  // Inside the outline: the site chip, "Powered by EarthAtlas", the credits and the QR code, each where the photo
  // will carry it in this shape. (The page's own chip is cleared with the rest; this one is the photo's.)
  const [furniture, setFurniture] = useState(null)
  useEffect(() => {
    if (!showGuide) { setFurniture(null); return undefined }
    let live = true
    renderPhotoOverlay({ getBrand, width: shape.width, height: shape.height })
      .then((c) => { if (live) setFurniture(c.toDataURL('image/png')) })
      .catch(() => { if (live) setFurniture(null) })
    return () => { live = false }
  }, [showGuide, shape, getBrand])

  const takePhoto = useCallback(async () => {
    const map = getMap()
    if (!map) return
    if (!withWindows) onBeforeRecord?.()
    setUi('shooting')
    setCopied(false)
    try {
      const size = withWindows ? screenPhotoSize(map.getCanvas()) : { width: shape.width, height: shape.height }
      const out = await capturePhoto({
        basemap: { ...mapboxBasemapSource(map), ...(getDomRoot ? { container: getDomRoot } : {}), domSelector },
        overlays: getOverlays ? getOverlays() : [],
        getBrand,
        ...size,
        ...pictureOf(map),
      })
      setResult({ ...out, photo: true, width: size.width, height: size.height, url: URL.createObjectURL(out.blob), name: fileName(out.ext) })
      setUi('preview')
    } catch (err) {
      console.error('[clip] photo failed:', err)
      setError(err?.message || 'The photo could not be taken')
      setUi('error')
    }
  }, [getMap, getOverlays, getBrand, onBeforeRecord, getDomRoot, domSelector, shape, fileName, withWindows, pictureOf])

  const copy = useCallback(async () => {
    if (!result) return
    try {
      await navigator.clipboard.write([new ClipboardItem({ [result.mime]: result.blob })])
      setCopied(true)
    } catch { /* the browser refused; Download still works */ }
  }, [result])
  const canCopy = typeof window !== 'undefined' && 'ClipboardItem' in window && !!navigator.clipboard?.write

  const download = useCallback(() => {
    if (!result) return
    const a = document.createElement('a')
    a.href = result.url
    a.download = result.name
    a.click()
  }, [result])

  const share = useCallback(async () => {
    if (!result) return
    const file = new File([result.blob], result.name, { type: result.mime })
    try { await navigator.share({ files: [file] }) } catch { /* user dismissed the sheet */ }
  }, [result])

  const canShareFiles = result && typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [new File([''], result.name, { type: result.mime })] })

  return (
    <>
      <div ref={launcherRef} data-ea-clip-skip="" className={className || styles.launcher}>
        <button
          type="button"
          className={ui !== 'closed' ? styles.toggleActive : styles.toggle}
          onClick={() => setUi(ui === 'closed' ? 'panel' : 'closed')}
          aria-label="Record a clip or take a photo" title="Record a clip or take a photo"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="m22 8-6 4 6 4V8Z" /><rect x="2" y="6" width="14" height="12" rx="2" />
          </svg>
        </button>

        {ui === 'panel' && (
          <div className={styles.panel}>
            <div className={styles.chipRow} role="tablist">
              {[['video', 'Video'], ['photo', 'Photo']].map(([id, text]) => (
                <button key={id} type="button" role="tab" aria-selected={kind === id} className={kind === id ? styles.chipActive : styles.chip} onClick={() => setKind(id)}>
                  {text}
                </button>
              ))}
            </div>
            {(kind === 'photo' || support.engine) && (
              <>
                <div className={styles.fieldLabel}>Show</div>
                <div className={styles.chipRow}>
                  {SHOW.map((o) => (
                    <button key={o.id} type="button" aria-pressed={show === o.id} title={o.title} className={show === o.id ? styles.chipActive : styles.chip} onClick={() => setShow(o.id)}>{o.label}</button>
                  ))}
                </div>
              </>
            )}
            {kind === 'photo' ? (
              <>
                {!withWindows && <div className={styles.fieldLabel}>Shape</div>}
                {!withWindows && <div className={styles.chipRow}>
                  {PHOTO_SHAPES.map((s) => (
                    <button key={s.id} type="button" className={s.id === shapeId ? styles.chipActive : styles.chip} onClick={() => setShapeId(s.id)} title={`${s.width} × ${s.height}`}>
                      {s.label} <span className={styles.chipSub}>{s.sub}</span>
                    </button>
                  ))}
                </div>}
                <button type="button" className={styles.photoBtn} onClick={takePhoto}>Take photo</button>
                <p className={styles.note}>{withWindows ? 'The picture shows everything on your screen, except this tool and your account button.' : 'The picture shows the outlined part of the map. Everything else is hidden until you close this.'}</p>
              </>
            ) : !support.engine ? (
              <p className={styles.note}>This browser can&apos;t record video — try Chrome, Edge, or Safari.</p>
            ) : (
              <>
                <div className={styles.fieldLabel}>Length</div>
                <div className={styles.chipRow}>
                  {CLIP_LENGTHS.map((s) => (
                    <button key={s} type="button" className={s === seconds ? styles.chipActive : styles.chip} onClick={() => setSeconds(s)}>
                      {s}s
                    </button>
                  ))}
                </div>
                <div className={styles.fieldLabel}>Camera</div>
                <div className={styles.modeCol}>
                  {MODES.map((m) => (
                    <button key={m.id} type="button" className={m.id === mode ? styles.modeActive : styles.mode} onClick={() => setMode(m.id)}>
                      <span className={styles.modeLabel}>{m.label}</span>
                      <span className={styles.modeSub}>{m.sub}</span>
                    </button>
                  ))}
                </div>
                <button type="button" className={styles.recordBtn} onClick={record}>
                  <span className={styles.recDot} aria-hidden="true" /> Record {seconds}s
                </button>
                {support.ext === 'webm' && (
                  <p className={styles.note}>This browser saves WebM (fine for YouTube; Instagram prefers MP4 — use Chrome or Safari for that).</p>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {guide && createPortal(
        <div className={styles.guideClip} data-ea-clip-skip="" aria-hidden="true"><div className={styles.guide} style={guide.box}>{furniture && <img className={styles.guideFurniture} src={furniture} alt="" />}</div></div>,
        guide.host,
      )}

      {ui === 'shooting' && (
        <div className={styles.hud} data-ea-clip-skip=""><span className={styles.hudText}>Taking photo…</span></div>
      )}

      {ui === 'countdown' && (
        <div className={styles.countdown} data-ea-clip-skip="" aria-hidden="true"><span key={count}>{count}</span></div>
      )}

      {(ui === 'recording' || ui === 'finishing') && (
        <div className={styles.hud} data-ea-clip-skip="">
          <span className={styles.recDotLive} aria-hidden="true" />
          {ui === 'finishing'
            ? <span className={styles.hudText}>Finishing…</span>
            : <span className={styles.hudText}>REC {fmtSec(elapsed)} / {fmtSec(seconds)}</span>}
          {ui === 'recording' && (
            <>
              <button type="button" className={styles.hudBtn} onClick={() => recorderRef.current?.stop()}>Stop</button>
              <button type="button" className={styles.hudBtnDim} onClick={() => recorderRef.current?.cancel()}>Cancel</button>
            </>
          )}
        </div>
      )}

      {/* The two windows go on the page itself, not inside the map: on Explore the map is one block of a longer page
          and its sticky filter bar covered a window drawn inside it. */}
      {ui === 'preview' && result && createPortal(
        <div className={styles.modalBackdrop} data-ea-clip-skip="" onClick={() => setUi('closed')}>
          <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
            <button type="button" className={styles.modalClose} onClick={() => setUi('closed')} aria-label="Close">×</button>
            <div className={styles.modalTitle}>{result.photo ? 'Your photo is ready' : 'Your clip is ready'}</div>
            {result.photo
              ? <img className={styles.photo} src={result.url} alt="The map view, as it will be saved" />
              /* eslint-disable-next-line jsx-a11y/media-has-caption -- silent video */
              : <video className={styles.video} src={result.url} controls autoPlay loop playsInline muted />}
            <div className={styles.modalRow}>
              <button type="button" className={styles.primaryBtn} onClick={download}>Download</button>
              {result.photo && canCopy && <button type="button" className={styles.secondaryBtn} onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>}
              {canShareFiles && <button type="button" className={styles.secondaryBtn} onClick={share}>Share…</button>}
              <button type="button" className={styles.secondaryBtn} onClick={() => { setUi('panel') }}>{result.photo ? 'Take another' : 'Record again'}</button>
            </div>
            {result.photo ? (
              <p className={styles.modalHint}>
                PNG, {result.width} × {result.height}. Copy pastes straight into a slide or a document.
                The QR code in the corner opens this exact live view.
              </p>
            ) : (
              <p className={styles.modalHint}>
                MP4, 1080p — ready for YouTube, Instagram, Facebook, LinkedIn, or your blog.
                The end card&apos;s QR code opens this exact live view.
              </p>
            )}
          </div>
        </div>,
        document.body,
      )}

      {ui === 'error' && createPortal(
        <div className={styles.modalBackdrop} data-ea-clip-skip="" onClick={() => setUi('closed')}>
          <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
            <button type="button" className={styles.modalClose} onClick={() => setUi('closed')} aria-label="Close">×</button>
            <div className={styles.modalTitle}>{kind === 'photo' ? 'Couldn\u2019t take the photo' : 'Couldn\u2019t record'}</div>
            <p className={styles.modalHint}>{error}</p>
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}
