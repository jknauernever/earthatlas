/**
 * In-browser clip recorder for every EarthAtlas map site (first built for
 * /inmotion) — captures exactly what the user is looking at (basemap, every
 * overlay canvas, and the popups and pins on top) into a shareable video file.
 *
 * Pipeline: per output frame, composite the map's WebGL canvas and the 2D
 * overlay canvases into a fixed 1920×1080 canvas (center cover-crop of the
 * viewport), draw the burned-in branding (watermark + data-source line — the
 * inline-provenance rule applies to video too, and platforms strip metadata,
 * so the brand must live in the pixels), then hand the frame to an encoder:
 *
 *   - WebCodecs H.264 + mp4-muxer  → real .mp4 (Chrome, Edge, Safari 16.4+)
 *   - MediaRecorder fallback       → .mp4 or .webm, whatever the UA offers
 *
 * The recording ends with a ~2.4 s end card: wordmark, a QR code of the
 * sharer's exact view URL as it stands when the take ends (the URL-state
 * convention means location.href IS the share), and full attribution.
 *
 * MapLibre hedge: everything vendor-specific is behind the basemap-source
 * seam below. A future MapLibre swap reimplements mapboxBasemapSource() —
 * same shape, zero changes elsewhere in this file or its callers.
 */
import { Muxer, ArrayBufferTarget } from 'mp4-muxer'
import { createDomLayer } from './clipDomLayer.js'

export const CLIP_LENGTHS = [6, 15, 30] // seconds; default handled by the UI

const OUT_W = 1920
const OUT_H = 1080
const FPS = 30
// ~5 Mbps: platforms re-encode uploads to ~3.5–5 Mbps regardless, so higher
// bitrates buy nothing visible — but below this, particle trails and the
// burned-in text start to smear. Resolution stays 1080p (platforms serve at
// the uploaded resolution; a 720p source is locked soft forever).
const BITRATE = 5_000_000
const SITE_CHIP_SCALE = 2 // the top-left chip; at its on-page size it was too small in a 1080p frame (Josh 2026-12-26)
const END_CARD_S = 2.4
const END_FADE_S = 0.5
const KEYFRAME_EVERY = FPS * 2

// ─── Basemap-source seam (the only vendor-specific code) ────────────────────
// canvas():       the basemap's WebGL canvas element.
// onFrame(cb):    call cb right after the basemap paints, while the drawing
//                 buffer is still readable (Mapbox clears it after compositing
//                 — reading outside 'render' returns blank without
//                 preserveDrawingBuffer). Returns an unsubscribe fn.
// requestFrame(): ask the basemap to paint soon even if idle.
// container():    the map's element; popups and pin markers inside it are
//                 redrawn into the clip (clipDomLayer.js). Optional. A page that keeps
//                 its own HTML over the map adds domSelector (and a wider container).
export function mapboxBasemapSource(map) {
  return {
    canvas: () => map.getCanvas(),
    container: () => map.getContainer(),
    onFrame: (cb) => { map.on('render', cb); return () => map.off('render', cb) },
    requestFrame: () => map.triggerRepaint(),
  }
}

// What can this browser produce? → { engine, mime?, ext } | { engine: null }
export function clipSupport() {
  if (typeof window === 'undefined') return { engine: null }
  if ('VideoEncoder' in window && 'VideoFrame' in window) {
    return { engine: 'webcodecs', ext: 'mp4', mime: 'video/mp4' }
  }
  if (window.MediaRecorder) {
    for (const [mime, ext] of [
      ['video/mp4', 'mp4'],
      ['video/webm;codecs=vp9', 'webm'],
      ['video/webm', 'webm'],
    ]) {
      if (MediaRecorder.isTypeSupported(mime)) return { engine: 'mediarecorder', mime, ext }
    }
  }
  return { engine: null }
}

// H.264 level must cover 1080p30 (level 4.0); prefer High profile, walk down.
const AVC_LADDER = ['avc1.640028', 'avc1.4d4028', 'avc1.42e028']

async function pickAvcCodec(width, height) {
  for (const codec of AVC_LADDER) {
    try {
      const { supported } = await VideoEncoder.isConfigSupported({
        codec, width, height, bitrate: BITRATE, framerate: FPS,
      })
      if (supported) return codec
    } catch { /* try the next profile */ }
  }
  return null
}

/** The video's frame: a tall screen recorded with its windows makes a tall video; everything else is 1080p wide. */
export function videoSize(canvas, withWindows) {
  return withWindows && canvas.clientHeight > canvas.clientWidth * 1.15 ? { width: OUT_H, height: OUT_W, footer: 104 } : { width: OUT_W, height: OUT_H }
}

export class ClipRecorder {
  /**
   * @param {object} opts
   *   basemap     — source from mapboxBasemapSource()
   *   overlays    — overlay canvas elements, bottom → top draw order (may be empty)
   *   getBrand    — () => { sourceLine, shareUrl, siteLabel?, siteUrl?, logoUrl?, partnerTitle?, toolText?, toolColor? } read at start.
   *                 toolText / toolColor: the tool name on the page's upper-left chip, as shown (ClipStudio reads
   *                            them); with siteLabel as the fallback they make the chip drawn top-left of every frame.
   *                 partnerTitle: the partner's site title, drawn beside its logo in that chip.
   *                 siteLabel: the small caps line under the wordmark on the end card ("IN MOTION").
   *                 siteUrl:   the address printed under the QR (default: this page's host + path).
   *                 logoUrl:   a partner logo burned into the top-left corner; ClipStudio sets it from the
   *                            host's brand (lib/brand.js). "Powered by EarthAtlas" is always drawn top-right.
   *   onProgress  — (elapsedSec, totalSec, phase 'record'|'finish') => void
   *   windows     — () => the page's windows over the map (clipDomLayer's findWindows). When given, the WHOLE map area
   *                 is fitted into the frame with every window and popup on it, and the credits sit in a strip below
   *                 the picture (`footer` px tall) so they cover nothing. Without it: the center of the map, cropped.
   *   popups      — false leaves popups out (the "Map only" choice)
   *   width, height — the frame size. Video is 1920×1080, or 1080×1920 for a tall screen recorded with its windows.
   */
  constructor({ basemap, overlays, getBrand, onProgress, width = OUT_W, height = OUT_H, windows = null, popups = true, footer = 64 }) {
    this._src = basemap
    this._windows = windows
    this._popups = popups
    this._footer = windows ? footer : 0
    this._overlays = overlays || []
    this._getBrand = getBrand
    this._onProgress = onProgress || (() => {})
    this._canvas = document.createElement('canvas')
    this._w = this._canvas.width = width
    this._h = this._canvas.height = height
    this._ctx = this._canvas.getContext('2d')
    this._state = 'idle'
  }

  get recording() { return this._state === 'recording' }

  /** Record for `seconds`, then append the end card. → { blob, ext, mime } */
  async start({ seconds }) {
    if (this._state !== 'idle') throw new Error('recorder busy')
    const support = clipSupport()
    if (!support.engine) throw new Error('This browser cannot record video')
    this._support = support
    this._brand = this._getBrand()
    this._qr = await makeQrCanvas(this._brand.shareUrl)
    this._logo = await loadLogo(this._brand.logoUrl)
    this._dom = this._src.container ? createDomLayer(this._src.container(), this._src.domSelector, { windows: this._windows, popups: this._popups }) : null
    this._liveFrames = Math.round(seconds * FPS)
    this._seconds = seconds
    this._frame = 0
    this._state = 'recording'

    if (support.engine === 'webcodecs') await this._initWebCodecs()
    else this._initMediaRecorder(support)

    return new Promise((resolve, reject) => {
      this._resolve = resolve
      this._reject = reject
      this._interval = 1000 / FPS
      this._next = this._began = performance.now()
      // Composite inside the basemap's paint callback (buffer readable there);
      // the rAF pump guarantees paints keep coming while the camera is idle.
      this._offFrame = this._src.onFrame(() => this._tick())
      const pump = () => {
        if (this._state !== 'recording') return
        this._src.requestFrame()
        this._raf = requestAnimationFrame(pump)
      }
      this._raf = requestAnimationFrame(pump)
    })
  }

  /** Finish early: keep what's recorded, still append the end card. */
  stop() {
    if (this._state === 'recording') this._liveFrames = this._frame
  }

  /** Abort entirely — no result, promise rejects. */
  cancel() {
    if (this._state !== 'recording') return
    this._teardownCapture()
    this._state = 'idle'
    try { this._encoder?.close() } catch { /* already closed */ }
    try { this._recorder?.stop() } catch { /* never started */ }
    this._reject?.(new Error('cancelled'))
  }

  _teardownCapture() {
    this._offFrame?.()
    this._offFrame = null
    cancelAnimationFrame(this._raf)
    this._dom?.dispose()
    this._dom = null
  }

  // ─── Per-frame capture ────────────────────────────────────────────────────
  _tick() {
    if (this._state !== 'recording') return
    const now = performance.now()
    if (now < this._next) return
    this._next = Math.max(this._next + this._interval, now - this._interval)
    // Encoder backpressure: drop this paint rather than queueing unboundedly.
    if (this._encoder && this._encoder.encodeQueueSize > 10) return

    this._composite()
    // The video runs at the speed things happened: on a slow computer a picture is held for the frames that were
    // missed, so a 15 second take is always 15 seconds long.
    const due = Math.min(this._liveFrames, Math.max(this._frame + 1, Math.floor((now - this._began) * FPS / 1000) + 1))
    if (this._support.engine === 'webcodecs') while (this._frame < due) { this._emitFrame(); this._frame++ }
    else { this._emitFrame(); this._frame = due }
    this._onProgress(this._frame / FPS, this._seconds, 'record')
    if (this._frame >= this._liveFrames) this._finish()
  }

  _emitFrame() {
    if (this._support.engine === 'webcodecs') {
      const frame = new VideoFrame(this._canvas, {
        timestamp: Math.round(this._frame * 1e6 / FPS),
        duration: Math.round(1e6 / FPS),
      })
      this._encoder.encode(frame, { keyFrame: this._frame % KEYFRAME_EVERY === 0 })
      frame.close()
    } else {
      this._mrTrack.requestFrame()
    }
  }

  async _finish() {
    this._teardownCapture()
    this._state = 'finishing'
    this._onProgress(this._seconds, this._seconds, 'finish')
    try {
      // The QR opens the view the clip ENDS on (the frame frozen behind the end card): every site writes its view
      // to the address bar as the user moves, so read it again now. The code made at the start is the fallback.
      try {
        const endUrl = this._getBrand().shareUrl
        if (endUrl && endUrl !== this._brand.shareUrl) this._qr = (await makeQrCanvas(endUrl)) || this._qr
      } catch { /* keep the starting view's code */ }
      // End card over the frozen last frame.
      const last = document.createElement('canvas')
      last.width = this._w; last.height = this._h
      last.getContext('2d').drawImage(this._canvas, 0, 0)
      const endFrames = Math.round(END_CARD_S * FPS)
      for (let j = 0; j < endFrames; j++) {
        this._drawEndCard(last, Math.min(1, (j / FPS) / END_FADE_S))
        if (this._support.engine === 'webcodecs') {
          this._emitFrame()
          this._frame++
        } else {
          // MediaRecorder stamps wall-clock time — pace the end card for real.
          this._mrTrack.requestFrame()
          await new Promise((r) => setTimeout(r, this._interval))
        }
      }

      let result
      if (this._support.engine === 'webcodecs') {
        await this._encoder.flush()
        this._encoder.close()
        this._muxer.finalize()
        result = { blob: new Blob([this._muxer.target.buffer], { type: 'video/mp4' }), ext: 'mp4', mime: 'video/mp4' }
      } else {
        result = await new Promise((res) => {
          this._recorder.onstop = () => res({
            blob: new Blob(this._mrChunks, { type: this._support.mime.split(';')[0] }),
            ext: this._support.ext,
            mime: this._support.mime.split(';')[0],
          })
          this._recorder.stop()
        })
      }
      this._state = 'idle'
      this._resolve(result)
    } catch (err) {
      this._state = 'idle'
      this._reject(err)
    }
  }

  // ─── Encoders ─────────────────────────────────────────────────────────────
  async _initWebCodecs() {
    const codec = await pickAvcCodec(this._w, this._h)
    if (!codec) {
      // H.264 unavailable (rare) — fall back to MediaRecorder if it exists.
      const support = clipSupport()
      if (window.MediaRecorder) {
        this._support = { engine: 'mediarecorder', ...(support.engine === 'mediarecorder' ? support : { mime: 'video/webm', ext: 'webm' }) }
        this._initMediaRecorder(this._support)
        return
      }
      this._state = 'idle'
      throw new Error('No H.264 encoder available')
    }
    this._muxer = new Muxer({
      target: new ArrayBufferTarget(),
      video: { codec: 'avc', width: this._w, height: this._h },
      fastStart: 'in-memory',
    })
    this._encoder = new VideoEncoder({
      output: (chunk, meta) => this._muxer.addVideoChunk(chunk, meta),
      error: (err) => { this._teardownCapture(); this._state = 'idle'; this._reject?.(err) },
    })
    this._encoder.configure({ codec, width: this._w, height: this._h, bitrate: BITRATE, framerate: FPS })
  }

  _initMediaRecorder(support) {
    const stream = this._canvas.captureStream(0) // frames pushed via requestFrame()
    this._mrTrack = stream.getVideoTracks()[0]
    this._mrChunks = []
    this._recorder = new MediaRecorder(stream, { mimeType: support.mime, videoBitsPerSecond: BITRATE })
    this._recorder.ondataavailable = (e) => { if (e.data.size) this._mrChunks.push(e.data) }
    this._recorder.start()
  }

  // ─── Compositor ───────────────────────────────────────────────────────────
  _composite() {
    const ctx = this._ctx
    const base = this._src.canvas()
    const vw = base.clientWidth
    const vh = base.clientHeight
    if (!vw || !vh) return
    // Center cover-crop of the viewport at the output aspect.
    const OUT_W = this._w, OUT_H = this._h
    const outAspect = OUT_W / OUT_H
    let cropW = vw, cropH = vh
    if (vw / vh > outAspect) cropW = vh * outAspect
    else cropH = vw / outAspect
    let cropX = (vw - cropW) / 2
    let cropY = (vh - cropH) / 2
    let k = OUT_W / cropW
    if (this._windows) {
      // Everything on screen: fit it all in, never crop a panel.
      const areaH = OUT_H - this._footer
      k = Math.min(OUT_W / vw, areaH / vh)
      cropX = -(OUT_W - vw * k) / 2 / k
      cropY = -(areaH - vh * k) / 2 / k
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.fillStyle = 'rgb(6, 8, 16)' // space color behind the globe's horizon
    ctx.fillRect(0, 0, OUT_W, OUT_H)

    ctx.save()
    if (this._windows) { ctx.beginPath(); ctx.rect(-cropX * k, -cropY * k, vw * k, vh * k); ctx.clip() }
    this._drawSource(base, cropX, cropY, k, false)
    for (const el of this._overlays) {
      if (el && el.width > 0) this._drawSource(el, cropX, cropY, k, true)
    }
    // Popups, pin markers and click rings: HTML over the map, redrawn here. Never let it cost the take.
    try { this._dom?.draw(ctx, base, cropX, cropY, k) } catch { /* this frame goes without them */ }
    ctx.restore()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    if (this._windows) { this._drawFooter(); return }
    this._drawWatermark()
    this._drawSourceLine()
    this._drawCornerQr()
  }

  // Draw one source canvas honoring its backing-store scale and — for the
  // overlays — the CSS transform the CanvasFreezer applies between repaints
  // (transform-origin is 0 0). Chain: backing px → CSS px → transform → crop.
  _drawSource(el, cropX, cropY, k, cssTransform) {
    const ctx = this._ctx
    const cssW = el.clientWidth
    const cssH = el.clientHeight
    if (!cssW || !cssH) return
    ctx.setTransform(k, 0, 0, k, -cropX * k, -cropY * k)
    if (cssTransform) {
      const t = getComputedStyle(el).transform
      if (t && t !== 'none') {
        const m = new DOMMatrix(t)
        ctx.transform(m.a, m.b, m.c, m.d, m.e, m.f)
      }
    }
    ctx.scale(cssW / el.width, cssH / el.height)
    ctx.drawImage(el, 0, 0)
  }

  // ─── Burned-in branding ───────────────────────────────────────────────────
  // With the page's windows in the picture: credits, partner logo, "Powered by EarthAtlas" and a photo's QR code in
  // one strip below it. The page's own site chip is already in the picture; only a page without one needs the logo here.
  _drawFooter() {
    const ctx = this._ctx
    const F = 'system-ui, -apple-system, sans-serif'
    const u = this._w < 1200 ? 1 : this._w / 1920
    const f = this._footer, y0 = this._h - f, pad = 24 * u, mid = y0 + f / 2
    ctx.fillStyle = '#0a0e17'
    ctx.fillRect(0, y0, this._w, f)
    let right = this._w - pad
    if (this._cornerQr) {
      const box = f - 12 * u, x = this._w - 6 * u - box, y = y0 + 6 * u
      ctx.fillStyle = '#ffffff'; roundRect(ctx, x, y, box, box, 6 * u); ctx.fill()
      ctx.imageSmoothingEnabled = false
      ctx.drawImage(this._cornerQr, x + 5 * u, y + 5 * u, box - 10 * u, box - 10 * u)
      ctx.imageSmoothingEnabled = true
      right = x - 18 * u
    }
    ctx.textBaseline = 'middle'
    const parts = [['Powered by ', `400 ${22 * u}px ${F}`, 'rgba(255,255,255,0.78)'], ['Earth', `600 ${22 * u}px ${F}`, '#ffffff'], ['Atlas', `italic 400 ${22 * u}px ${F}`, '#67e8f9']]
    for (const [text, font, color] of parts.reverse()) {
      ctx.font = font; ctx.fillStyle = color
      right -= ctx.measureText(text).width
      ctx.fillText(text, right, mid)
    }
    if (this._logo && !this._brand.pageChip) {
      const h = Math.min(44 * u, f - 14 * u), w = Math.min(260 * u, h * this._logo.naturalWidth / this._logo.naturalHeight)
      right -= w + 20 * u
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(this._logo, right, mid - h / 2, w, h)
    }
    const size = 17 * u, lh = 23 * u
    ctx.font = `400 ${size}px ${F}`
    ctx.fillStyle = 'rgba(255,255,255,0.8)'
    const lines = this._wrapCredits(right - 26 * u - pad, Math.max(1, Math.floor((f - 10 * u) / lh)))
    lines.forEach((line, i) => ctx.fillText(line, pad, mid + (i - (lines.length - 1) / 2) * lh))
  }

  // The credits in the current font, broken between credits; what still does not fit is cut with "…".
  _wrapCredits(maxW, maxLines) {
    const ctx = this._ctx, lines = []
    let rest = this._sourceText().split(' · ')
    while (rest.length && lines.length < maxLines) {
      let n = 1
      if (lines.length < maxLines - 1) {
        while (n < rest.length && ctx.measureText(rest.slice(0, n + 1).join(' · ')).width <= maxW) n++
      } else n = rest.length
      // One long credit on a narrow picture: carry on at a word on the next line
      if (lines.length < maxLines - 1 && ctx.measureText(rest[0]).width > maxW) {
        const words = rest[0].split(' ')
        let m = words.length - 1
        while (m > 1 && ctx.measureText(words.slice(0, m).join(' ')).width > maxW) m--
        lines.push(words.slice(0, m).join(' '))
        rest = [words.slice(m).join(' '), ...rest.slice(1)]
        continue
      }
      let text = rest.slice(0, n).join(' · ')
      if (ctx.measureText(text).width > maxW) {
        while (text.length > 4 && ctx.measureText(text + '…').width > maxW) text = text.slice(0, -4)
        text = text.replace(/[\s·,]+$/, '') + '…'
      }
      lines.push(text)
      rest = rest.slice(n)
    }
    return lines
  }

  _drawWatermark() {
    const ctx = this._ctx
    const pad = 28
    ctx.textBaseline = 'top'
    ctx.font = '400 24px system-ui, -apple-system, sans-serif'
    const preW = ctx.measureText('Powered by ').width
    ctx.font = '600 24px system-ui, -apple-system, sans-serif'
    const earthW = ctx.measureText('Earth').width
    ctx.font = 'italic 400 24px system-ui, -apple-system, sans-serif'
    const atlasW = ctx.measureText('Atlas').width
    const w = preW + earthW + atlasW
    const x = this._w - pad - w
    const y = pad
    pill(ctx, x - 14, y - 8, w + 28, 40)
    ctx.fillStyle = 'rgba(255,255,255,0.78)'
    ctx.font = '400 24px system-ui, -apple-system, sans-serif'
    ctx.fillText('Powered by ', x, y)
    ctx.fillStyle = '#ffffff'
    ctx.font = '600 24px system-ui, -apple-system, sans-serif'
    ctx.fillText('Earth', x + preW, y)
    ctx.fillStyle = '#67e8f9'
    ctx.font = 'italic 400 24px system-ui, -apple-system, sans-serif'
    ctx.fillText('Atlas', x + preW + earthW, y)
    if (!this._noChip) this._drawSiteChip(x - 14)
  }

  // The page's own upper-left chip, top-left of every photo and video: "EarthAtlas | SHIPS", or on a partner's
  // site the partner's logo beside its site title with the tool's name beneath (the same parts as SiteBrand).
  // Laid out at its on-page size, then enlarged by SITE_CHIP_SCALE from its top-left corner; a long tool name on a
  // narrow photo gets less, so the chip always stops short of `rightEdge` (the "Powered by EarthAtlas" pill).
  _drawSiteChip(rightEdge) {
    const ctx = this._ctx
    const b = this._brand
    const F = 'system-ui, -apple-system, sans-serif'
    const tool = b.toolText || (b.siteLabel ? String(b.siteLabel).toUpperCase() : '')
    const toolColor = b.toolColor || '#67e8f9'
    const x0 = 18, y0 = 16, h = 60, padX = 18
    const back = (w) => {
      const s = Math.min(SITE_CHIP_SCALE, (rightEdge - 16 - x0) / w)
      ctx.translate(x0, y0); ctx.scale(s, s); ctx.translate(-x0, -y0)
      ctx.fillStyle = 'rgba(6, 8, 16, 0.72)'; roundRect(ctx, x0, y0, w, h, 12); ctx.fill()
    }
    ctx.save()
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'left'
    const img = this._logo
    if (img) {
      const lh = 40, lw = Math.min(300, lh * (img.naturalWidth / img.naturalHeight))
      const title = b.partnerTitle || ''
      ctx.font = `600 20px ${F}`
      const titleW = ctx.measureText(title).width
      ctx.font = `600 14px ${F}`
      const toolW = ctx.measureText(tool).width
      const stackW = Math.max(titleW, toolW)
      back(padX + lw + (stackW ? 16 + stackW : 0) + padX)
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(img, x0 + padX, y0 + (h - lh) / 2, lw, lh)
      const tx = x0 + padX + lw + 16
      if (title && tool) {
        ctx.fillStyle = '#ffffff'; ctx.font = `600 20px ${F}`; ctx.fillText(title, tx, y0 + 21)
        ctx.fillStyle = toolColor; ctx.font = `600 14px ${F}`; ctx.fillText(tool, tx, y0 + 43)
      } else if (title || tool) {
        ctx.fillStyle = title ? '#ffffff' : toolColor
        ctx.font = `600 ${title ? 20 : 14}px ${F}`
        ctx.fillText(title || tool, tx, y0 + h / 2)
      }
    } else {
      ctx.font = `600 27px ${F}`
      const earthW = ctx.measureText('Earth').width
      ctx.font = `italic 400 27px ${F}`
      const atlasW = ctx.measureText('Atlas').width
      ctx.font = `600 16px ${F}`
      if ('letterSpacing' in ctx) ctx.letterSpacing = '1.5px'
      const toolW = tool ? ctx.measureText(tool).width : 0
      back(padX + earthW + atlasW + (tool ? 29 + toolW : 0) + padX)
      const cy = y0 + h / 2 + 1
      let x = x0 + padX
      if (tool) {
        const dx = x + earthW + atlasW + 14
        ctx.fillStyle = toolColor
        ctx.fillText(tool, dx + 15, cy)
        if ('letterSpacing' in ctx) ctx.letterSpacing = '0px'
        ctx.fillStyle = 'rgba(255,255,255,0.22)'
        ctx.fillRect(dx, y0 + 18, 1, h - 36)
      }
      if ('letterSpacing' in ctx) ctx.letterSpacing = '0px'
      ctx.fillStyle = '#ffffff'; ctx.font = `600 27px ${F}`; ctx.fillText('Earth', x, cy)
      x += earthW
      ctx.fillStyle = '#67e8f9'; ctx.font = `italic 400 27px ${F}`; ctx.fillText('Atlas', x, cy)
    }
    ctx.restore()
    ctx.textBaseline = 'top'
  }

  // End card only: the partner logo, top-left, on the same dark backing as the watermark.
  _drawLogo() {
    const img = this._logo
    if (!img) return
    const ctx = this._ctx
    // 60 px of a 1080 px frame: at 44 the small second line of a partner's logo ("of the San Juans") was only about
    // 12 px tall and went soft once the video was compressed (Josh 2026-11-30).
    const h = 60
    const w = Math.min(440, h * (img.naturalWidth / img.naturalHeight))
    ctx.fillStyle = 'rgba(6, 8, 16, 0.55)'
    roundRect(ctx, 18, 16, w + 28, h + 20, 12)
    ctx.fill()
    ctx.imageSmoothingQuality = 'high'   // a large logo file shrunk to 60 px: the default filter leaves thin strokes ragged
    ctx.drawImage(img, 32, 26, w, h)
  }

  // sourceLine may be a function — a playing replay's date changes across the
  // clip, and the burned-in stamp must match the frame on screen.
  _sourceText() {
    const s = this._brand.sourceLine
    return typeof s === 'function' ? s() : s
  }

  _drawSourceLine() {
    const ctx = this._ctx
    const pad = 28
    ctx.font = '400 19px system-ui, -apple-system, sans-serif'
    ctx.textBaseline = 'top'
    const maxW = this._w - pad * 2 - 24 - (this._cornerQr ? CORNER_QR + 28 : 0)
    // A clip keeps one line. A photo may be narrow, so its credits wrap (between credits) onto up to three lines.
    const maxLines = this._cornerQr ? 3 : 1
    // A page with many layers on can outrun the frame: cut at the edge, never run off it.
    const lines = this._wrapCredits(maxW, maxLines)
    lines.forEach((text, i) => {
      const w = ctx.measureText(text).width
      const y = this._h - pad - 26 - (lines.length - 1 - i) * 40
      pill(ctx, pad - 12, y - 7, w + 24, 36)
      ctx.fillStyle = 'rgba(255,255,255,0.82)'
      ctx.fillText(text, pad, y)
    })
  }

  // A photo has no end card, so its QR code (the view's own address) sits in the bottom-right corner.
  _drawCornerQr() {
    const qr = this._cornerQr
    if (!qr) return
    const ctx = this._ctx
    const box = CORNER_QR, edge = 8
    const x = this._w - 28 - box, y = this._h - 28 - box
    ctx.fillStyle = '#ffffff'
    roundRect(ctx, x, y, box, box, 10)
    ctx.fill()
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(qr, x + edge, y + edge, box - edge * 2, box - edge * 2)
    ctx.imageSmoothingEnabled = true
  }

  _drawEndCard(lastFrame, alpha) {
    const ctx = this._ctx, OUT_W = this._w, OUT_H = this._h
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.drawImage(lastFrame, 0, 0)
    ctx.fillStyle = `rgba(8, 11, 20, ${0.94 * alpha})`
    ctx.fillRect(0, 0, OUT_W, OUT_H)
    if (alpha <= 0.05) return
    ctx.globalAlpha = alpha
    const cx = OUT_W / 2

    // Wordmark + badge
    ctx.textBaseline = 'alphabetic'
    ctx.font = '600 64px system-ui, -apple-system, sans-serif'
    const earthW = ctx.measureText('Earth').width
    ctx.font = 'italic 400 64px system-ui, -apple-system, sans-serif'
    const atlasW = ctx.measureText('Atlas').width
    const wx = cx - (earthW + atlasW) / 2
    ctx.fillStyle = '#ffffff'
    ctx.font = '600 64px system-ui, -apple-system, sans-serif'
    ctx.fillText('Earth', wx, 240)
    ctx.fillStyle = '#67e8f9'
    ctx.font = 'italic 400 64px system-ui, -apple-system, sans-serif'
    ctx.fillText('Atlas', wx + earthW, 240)
    ctx.fillStyle = '#67e8f9'
    ctx.font = '600 26px system-ui, -apple-system, sans-serif'
    ctx.textAlign = 'center'
    if (this._brand.siteLabel) ctx.fillText(String(this._brand.siteLabel).toUpperCase(), cx, 292)

    // QR of the sharer's exact view (white quiet zone for scannability)
    if (this._qr) {
      const qs = 264
      const qx = cx - qs / 2
      const qy = 360
      ctx.fillStyle = '#ffffff'
      roundRect(ctx, qx - 16, qy - 16, qs + 32, qs + 32, 14)
      ctx.fill()
      ctx.imageSmoothingEnabled = false
      ctx.drawImage(this._qr, qx, qy, qs, qs)
      ctx.imageSmoothingEnabled = true
    }
    ctx.fillStyle = 'rgba(255,255,255,0.92)'
    ctx.font = '500 30px system-ui, -apple-system, sans-serif'
    ctx.fillText('Scan to see this view, live', cx, 712)
    ctx.fillStyle = '#67e8f9'
    ctx.font = '400 26px system-ui, -apple-system, sans-serif'
    ctx.fillText(this._brand.siteUrl || (window.location.host + window.location.pathname).replace(/\/$/, ''), cx, 754)

    ctx.fillStyle = 'rgba(255,255,255,0.6)'
    ctx.font = '400 21px system-ui, -apple-system, sans-serif'
    const credits = this._wrapCredits(OUT_W - 120, 3)
    credits.forEach((line, i) => ctx.fillText(line, cx, OUT_H - 64 - (credits.length - 1 - i) * 30))
    ctx.textAlign = 'left'
    this._drawLogo()
    ctx.globalAlpha = 1
  }
}

// One-shot still of the composited view (basemap + overlays + burned-in
// watermark and source line) as a JPEG blob — used for social share cards.
// Same compositor the clip recorder uses, captured inside a basemap paint.
export function captureStill({ basemap, overlays, getBrand }, quality = 0.82) {
  const rec = new ClipRecorder({ basemap, overlays, getBrand })
  rec._brand = getBrand()
  rec._noChip = true // link-preview cards keep their own look; the site chip is for photos and videos
  return new Promise((resolve) => {
    let done = false
    const off = basemap.onFrame(() => {
      if (done) return
      done = true
      off()
      try {
        rec._composite()
        rec._canvas.toBlob(resolve, 'image/jpeg', quality)
      } catch { resolve(null) }
    })
    basemap.requestFrame()
    setTimeout(() => { if (!done) { done = true; off(); resolve(null) } }, 4000)
  })
}

// A photo of the view: the same picture as one frame of a clip (map, overlay canvases, popups and pins, the
// burned-in credits and partner logo), in the shape asked for, with the view's QR code in the corner. → PNG blob.
export const PHOTO_SHAPES = [
  { id: 'wide', label: 'Wide', sub: '16:9', width: 1920, height: 1080 },
  { id: 'square', label: 'Square', sub: '1:1', width: 1080, height: 1080 },
  { id: 'tall', label: 'Tall', sub: '9:16', width: 1080, height: 1920 },
]
const CORNER_QR = 132
const PHOTO_SETTLE_MS = 450 // popup images are fetched on the first pass and drawn on the second

// With `windows` the photo takes the screen's own shape: everything you see, plus the credits strip below it.
export function screenPhotoSize(canvas) {
  const vw = canvas.clientWidth, vh = canvas.clientHeight
  const width = Math.round(Math.min(3200, Math.max(1080, vw * 2)))
  const footer = Math.round(104 * (width < 1200 ? 1 : width / 1920))
  return { width, height: Math.round(width * vh / vw) + footer, footer }
}

export async function capturePhoto({ basemap, overlays, getBrand, width, height, footer, windows = null, popups = true }) {
  const rec = new ClipRecorder({ basemap, overlays, getBrand, width, height, footer, windows, popups })
  rec._brand = getBrand()
  rec._cornerQr = await makeQrCanvas(rec._brand.shareUrl)
  rec._logo = await loadLogo(rec._brand.logoUrl)
  rec._dom = basemap.container ? createDomLayer(basemap.container(), basemap.domSelector, { windows, popups }) : null
  const onPaint = () => new Promise((resolve, reject) => {
    let done = false
    const off = basemap.onFrame(() => {
      if (done) return
      done = true; off()
      try { rec._composite(); resolve() } catch (err) { reject(err) }
    })
    basemap.requestFrame()
    setTimeout(() => { if (!done) { done = true; off(); reject(new Error('The map did not draw in time')) } }, 4000)
  })
  try {
    await onPaint()
    await new Promise((r) => setTimeout(r, PHOTO_SETTLE_MS))
    rec._dom?.refresh()
    await onPaint()
    const blob = await new Promise((r) => rec._canvas.toBlob(r, 'image/png'))
    if (!blob) throw new Error('This browser could not save the picture')
    return { blob, ext: 'png', mime: 'image/png' }
  } finally {
    rec._dom?.dispose()
  }
}

// Everything a photo adds on top of the map (site chip, "Powered by EarthAtlas", credits, QR code) on a clear
// canvas of the photo's size. ClipStudio lays it over the outlined part of the map, so the visitor sees each piece
// where it will land in the chosen shape before taking the photo.
export async function renderPhotoOverlay({ getBrand, width, height }) {
  const rec = new ClipRecorder({ basemap: null, overlays: [], getBrand, width, height })
  rec._brand = getBrand()
  rec._cornerQr = await makeQrCanvas(rec._brand.shareUrl)
  rec._logo = await loadLogo(rec._brand.logoUrl)
  rec._drawWatermark()
  rec._drawSourceLine()
  rec._drawCornerQr()
  return rec._canvas
}

// Translucent backing pill so the branding stays legible over bright basemaps.
function pill(ctx, x, y, w, h) {
  ctx.fillStyle = 'rgba(6, 8, 16, 0.55)'
  roundRect(ctx, x, y, w, h, h / 2)
  ctx.fill()
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath()
  if (ctx.roundRect) { ctx.roundRect(x, y, w, h, r); return }
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function loadLogo(url) {
  if (!url) return Promise.resolve(null)
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => resolve(img.naturalWidth ? img : null)
    img.onerror = () => resolve(null)
    img.src = url // same-origin files only (public/brands/…), so the canvas stays readable
  })
}

// QR of the share URL, rendered once at start. Dark modules on the white
// backing box drawn by the end card. Lazy import keeps it off the main bundle.
async function makeQrCanvas(url) {
  try {
    const { default: qrcode } = await import('qrcode-generator')
    const qr = qrcode(0, 'M')
    qr.addData(url)
    qr.make()
    const n = qr.getModuleCount()
    const cell = 8
    const c = document.createElement('canvas')
    c.width = c.height = n * cell
    const ctx = c.getContext('2d')
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, c.width, c.height)
    ctx.fillStyle = '#0a0e17'
    for (let r = 0; r < n; r++) {
      for (let col = 0; col < n; col++) {
        if (qr.isDark(r, col)) ctx.fillRect(col * cell, r * cell, cell, cell)
      }
    }
    return c
  } catch (err) {
    console.warn('[systems] QR generation failed, end card will omit it:', err)
    return null
  }
}
