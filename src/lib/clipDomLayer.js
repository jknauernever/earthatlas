/**
 * The HTML that sits on top of a map, drawn into a clip: popups, pin markers, and a ring where the user clicks.
 *
 * The clip recorder (clipRecorder.js) can only copy canvases. Popups and `mapboxgl.Marker` pins are HTML, so this
 * file redraws them onto the recorder's canvas: it walks each popup's or pin's elements and paints their boxes,
 * borders, text, images and inline SVG where the browser has laid them out. Nothing is screenshotted, so the canvas
 * never becomes "tainted" (which would stop the encoder) and it works the same in Chrome, Safari and Firefox.
 *
 * Cost: a popup is painted once into its own small canvas and that canvas is reused every frame; it is repainted only
 * when the popup's content, size or scroll position changes (plus once a second as a backstop). Per frame, each popup
 * or pin costs one position read and one drawImage.
 *
 * A map inside a popup (the /shoreline property card's little map) is a WebGL canvas: it only copies if that map was
 * created with `preserveDrawingBuffer: true`; without it the canvas reads back blank.
 *
 * Not drawn (first version): CSS gradients, ::before/::after content, form field values, video, and transforms on
 * elements INSIDE a popup or pin (a rotation on the pin itself, as Mapbox applies for a ship's heading, is honoured).
 */

const BASE_ROOTS = '.mapboxgl-marker, .mapboxgl-popup'
const MAX_ROOTS = 250
const SHADOW_PAD = 36       // room around a card for its drop shadow
const MAX_SIDE = 3000       // CSS px: a runaway element can't ask for a giant canvas
const REFRESH_MS = 1000
const RIPPLE_MS = 550

const px = (v) => parseFloat(v) || 0
const clear = (c) => !c || c === 'transparent' || /,\s*0\)$/.test(c)

// ─── Images that are safe to draw (never taint the recorder's canvas) ───────
const imageCache = new Map() // url → { img, ok }
function sameOrigin(url) {
  if (/^(data|blob):/.test(url)) return true
  try { return new URL(url, window.location.href).origin === window.location.origin } catch { return false }
}
function cleanImage(url, onReady) {
  if (!url) return null
  let e = imageCache.get(url)
  if (!e) {
    const img = new Image()
    e = { img, ok: false }
    imageCache.set(url, e)
    img.onload = () => { e.ok = true; onReady() }
    img.onerror = () => { e.ok = false }
    if (sameOrigin(url)) img.src = url
    else {
      // Another site's image: fetch our own copy with permission (CORS) and skip the browser cache. The page's own
      // <img> was loaded without asking permission, and a cached copy of THAT answer makes a plain crossOrigin
      // reload fail on hosts like S3 (most of /live's photos came out blank, 2026-11-28).
      fetch(url, { mode: 'cors', cache: 'no-store', credentials: 'omit' })
        .then((r) => (r.ok ? r.blob() : Promise.reject(new Error('image not available'))))
        .then((blob) => { img.src = URL.createObjectURL(blob) })
        .catch(() => { e.ok = false })
    }
  }
  return e.ok ? e.img : null
}

// Inline <svg>: copied with the colors the page's CSS gave it, then loaded as an image.
const SVG_STYLE = ['fill', 'stroke', 'strokeWidth', 'strokeLinecap', 'strokeLinejoin', 'strokeDasharray', 'fillOpacity', 'strokeOpacity', 'color']
function svgImage(svg, w, h, onReady) {
  const clone = svg.cloneNode(true)
  const src = [svg, ...svg.querySelectorAll('*')]
  const dst = [clone, ...clone.querySelectorAll('*')]
  for (let i = 0; i < src.length && i < 400; i++) {
    const cs = getComputedStyle(src[i])
    for (const p of SVG_STYLE) dst[i].style[p] = cs[p]
    if (i > 0) dst[i].style.opacity = cs.opacity
  }
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  clone.setAttribute('width', w)
  clone.setAttribute('height', h)
  clone.style.transform = 'none'
  return cleanImage('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(clone)), onReady)
}

function roundedPath(ctx, x, y, w, h, r) {
  ctx.beginPath()
  const rr = Math.max(0, Math.min(r, w / 2, h / 2))
  if (!rr) { ctx.rect(x, y, w, h); return }
  if (ctx.roundRect) { ctx.roundRect(x, y, w, h, rr); return }
  ctx.moveTo(x + rr, y)
  ctx.arcTo(x + w, y, x + w, y + h, rr)
  ctx.arcTo(x + w, y + h, x, y + h, rr)
  ctx.arcTo(x, y + h, x, y, rr)
  ctx.arcTo(x, y, x + w, y, rr)
  ctx.closePath()
}

// object-fit / background-size: where an image of natural size (iw × ih) lands in a box.
function fitImage(ctx, img, x, y, w, h, fit) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height
  if (!iw || !ih || !w || !h) return
  if (fit === 'cover' || fit === 'contain') {
    const s = fit === 'cover' ? Math.max(w / iw, h / ih) : Math.min(w / iw, h / ih)
    const dw = iw * s, dh = ih * s
    ctx.save()
    ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip()
    ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh)
    ctx.restore()
  } else ctx.drawImage(img, x, y, w, h)
}

/**
 * Paints one popup or pin ("root") into its own canvas, in the root's own un-rotated layout box:
 * (0,0) is the root's top-left corner before any rotation Mapbox applied to it.
 */
class RootPainter {
  constructor(root, onReady) {
    this.root = root
    this.onReady = onReady
    this.canvas = document.createElement('canvas')
    this.dirty = true
    this.at = 0
  }

  // Where an element (or a text range) sits in the root's own box. Un-rotated roots read the browser's layout
  // directly. A rotated root (a heading-aligned ship pin) only reports rotated bounding boxes, so the centre is
  // mapped back through the rotation and the size comes from the element's own layout size.
  _rect(node, size) {
    const r = node.getBoundingClientRect()
    if (this.plain) return { x: r.left - this.ox, y: r.top - this.oy, w: r.width, h: r.height }
    const dx = r.left + r.width / 2 - this.cx, dy = r.top + r.height / 2 - this.cy
    const lx = this.w / 2 + this.inv.a * dx + this.inv.c * dy
    const ly = this.h / 2 + this.inv.b * dx + this.inv.d * dy
    const w = size ? size.w : (node.offsetWidth ?? px(getComputedStyle(node).width))
    const h = size ? size.h : (node.offsetHeight ?? px(getComputedStyle(node).height))
    return { x: lx - w / 2, y: ly - h / 2, w, h }
  }

  /** frame: { cx, cy (client centre of the root), w, h (layout size), m (its 2×2 transform), scale } */
  paint(frame) {
    Object.assign(this, frame)
    this.plain = Math.abs(frame.m.a - 1) < 1e-3 && Math.abs(frame.m.d - 1) < 1e-3 && Math.abs(frame.m.b) < 1e-3 && Math.abs(frame.m.c) < 1e-3
    this.inv = this.plain ? null : new DOMMatrix([frame.m.a, frame.m.b, frame.m.c, frame.m.d, 0, 0]).inverse()
    this.ox = frame.cx - frame.w / 2
    this.oy = frame.cy - frame.h / 2

    // How far the content reaches beyond the root's box (a pin's label, a popup's tip), so nothing is cut off.
    const b = { x0: 0, y0: 0, x1: frame.w, y1: frame.h }
    this._grow(this.root, b, 0)
    b.x0 = Math.max(b.x0, -MAX_SIDE); b.y0 = Math.max(b.y0, -MAX_SIDE)
    b.x1 = Math.min(b.x1, MAX_SIDE); b.y1 = Math.min(b.y1, MAX_SIDE)
    this.bounds = { x: b.x0 - SHADOW_PAD, y: b.y0 - SHADOW_PAD, w: b.x1 - b.x0 + SHADOW_PAD * 2, h: b.y1 - b.y0 + SHADOW_PAD * 2 }

    const c = this.canvas
    c.width = Math.max(1, Math.ceil(this.bounds.w * frame.scale))
    c.height = Math.max(1, Math.ceil(this.bounds.h * frame.scale))
    const ctx = c.getContext('2d')
    ctx.setTransform(frame.scale, 0, 0, frame.scale, -this.bounds.x * frame.scale, -this.bounds.y * frame.scale)
    this.ctx = ctx
    this.alpha = 1
    this._element(this.root, true)
    this.dirty = false
    this.at = performance.now()
    this.paintedW = frame.w; this.paintedH = frame.h; this.paintedScale = frame.scale
  }

  _grow(el, b, depth) {
    if (depth > 40) return
    for (const child of el.children) {
      const cs = getComputedStyle(child)
      if (cs.display === 'none') continue
      const r = this._rect(child)
      if (r.w || r.h) {
        b.x0 = Math.min(b.x0, r.x); b.y0 = Math.min(b.y0, r.y)
        b.x1 = Math.max(b.x1, r.x + r.w); b.y1 = Math.max(b.y1, r.y + r.h)
      }
      // A scrolling or clipped box hides whatever runs past it: no need to look inside.
      if (cs.overflowX === 'visible' && cs.overflowY === 'visible' && !(child instanceof SVGElement)) this._grow(child, b, depth + 1)
    }
  }

  _element(el, isRoot) {
    const cs = getComputedStyle(el)
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') return
    const opacity = isRoot ? 1 : px(cs.opacity === '' ? 1 : cs.opacity)
    if (opacity <= 0.01) return
    const ctx = this.ctx
    const r = this._rect(el)
    const radius = px(cs.borderTopLeftRadius)
    const prevAlpha = this.alpha
    this.alpha *= opacity
    ctx.save()
    ctx.globalAlpha = this.alpha

    if (r.w > 0 && r.h > 0) {
      // Background, with the box's drop shadow.
      if (!clear(cs.backgroundColor)) {
        ctx.save()
        const sh = cs.boxShadow && cs.boxShadow !== 'none' && !cs.boxShadow.includes('inset') && cs.boxShadow.match(/(rgba?\([^)]+\))\s+(-?[\d.]+)px\s+(-?[\d.]+)px\s+([\d.]+)px/)
        if (sh) {
          ctx.shadowColor = sh[1]
          ctx.shadowOffsetX = px(sh[2]) * this.scale
          ctx.shadowOffsetY = px(sh[3]) * this.scale
          ctx.shadowBlur = px(sh[4]) * this.scale
        }
        ctx.fillStyle = cs.backgroundColor
        roundedPath(ctx, r.x, r.y, r.w, r.h, radius)
        ctx.fill()
        ctx.restore()
      }
      const bg = cs.backgroundImage && cs.backgroundImage.match(/url\("?([^")]+)"?\)/)
      if (bg) {
        const img = cleanImage(bg[1], this.onReady)
        if (img) {
          ctx.save()
          roundedPath(ctx, r.x, r.y, r.w, r.h, radius); ctx.clip()
          const fit = cs.backgroundSize === 'cover' || cs.backgroundSize === 'contain' ? cs.backgroundSize : null
          if (fit) fitImage(ctx, img, r.x, r.y, r.w, r.h, fit)
          else ctx.drawImage(img, r.x, r.y)
          ctx.restore()
        }
      }
    }
    this._borders(cs, r, radius)

    const tag = el.tagName
    const pad = { l: px(cs.borderLeftWidth) + px(cs.paddingLeft), t: px(cs.borderTopWidth) + px(cs.paddingTop), r: px(cs.borderRightWidth) + px(cs.paddingRight), b: px(cs.borderBottomWidth) + px(cs.paddingBottom) }
    const inner = { x: r.x + pad.l, y: r.y + pad.t, w: r.w - pad.l - pad.r, h: r.h - pad.t - pad.b }
    if (el instanceof SVGElement) {
      // Whole inline SVG as one image (its shapes are not walked).
      const w = this.plain ? r.w : px(cs.width), h = this.plain ? r.h : px(cs.height)
      const box = this.plain ? r : this._rect(el, { w, h })
      const img = w > 0 && h > 0 ? svgImage(el, w, h, this.onReady) : null
      if (img) ctx.drawImage(img, box.x, box.y, w, h)
    } else if (tag === 'IMG') {
      const direct = el.complete && el.naturalWidth && (sameOrigin(el.currentSrc || el.src) || el.crossOrigin != null)
      const img = direct ? el : cleanImage(el.currentSrc || el.src, this.onReady)
      if (img && inner.w > 0 && inner.h > 0) {
        ctx.save()
        roundedPath(ctx, r.x, r.y, r.w, r.h, radius); ctx.clip()
        fitImage(ctx, img, inner.x, inner.y, inner.w, inner.h, cs.objectFit)
        ctx.restore()
      }
    } else if (tag === 'CANVAS') {
      try { if (el.width && el.height) ctx.drawImage(el, inner.x, inner.y, inner.w, inner.h) } catch { /* not readable */ }
    } else if (tag !== 'VIDEO' && tag !== 'IFRAME') {
      const clip = cs.overflowX !== 'visible' || cs.overflowY !== 'visible'
      if (clip) {
        const bl = px(cs.borderLeftWidth), bt = px(cs.borderTopWidth)
        roundedPath(ctx, r.x + bl, r.y + bt, r.w - bl - px(cs.borderRightWidth), r.h - bt - px(cs.borderBottomWidth), Math.max(0, radius - bl))
        ctx.clip()
      }
      for (const child of el.childNodes) {
        if (child.nodeType === 1) this._element(child, false)
        else if (child.nodeType === 3) this._text(child, cs)
      }
    }
    ctx.restore()
    this.alpha = prevAlpha
  }

  // Borders. One even border follows the rounded corner; uneven borders are drawn side by side as wedges, which is
  // also exactly how CSS draws the popup's little triangle tip (a zero-size box with one colored border).
  _borders(cs, r, radius) {
    const ctx = this.ctx
    const w = [px(cs.borderTopWidth), px(cs.borderRightWidth), px(cs.borderBottomWidth), px(cs.borderLeftWidth)]
    const col = [cs.borderTopColor, cs.borderRightColor, cs.borderBottomColor, cs.borderLeftColor]
    const st = [cs.borderTopStyle, cs.borderRightStyle, cs.borderBottomStyle, cs.borderLeftStyle]
    const on = w.map((v, i) => v > 0 && st[i] !== 'none' && st[i] !== 'hidden' && !clear(col[i]))
    if (!on.some(Boolean)) return
    if (on.every(Boolean) && w.every((v) => v === w[0]) && col.every((c) => c === col[0])) {
      ctx.strokeStyle = col[0]
      ctx.lineWidth = w[0]
      roundedPath(ctx, r.x + w[0] / 2, r.y + w[0] / 2, r.w - w[0], r.h - w[0], Math.max(0, radius - w[0] / 2))
      ctx.stroke()
      return
    }
    const x0 = r.x, y0 = r.y, x1 = r.x + r.w, y1 = r.y + r.h
    const ix0 = x0 + w[3], iy0 = y0 + w[0], ix1 = x1 - w[1], iy1 = y1 - w[2]
    const sides = [
      [[x0, y0], [x1, y0], [ix1, iy0], [ix0, iy0]],
      [[x1, y0], [x1, y1], [ix1, iy1], [ix1, iy0]],
      [[x1, y1], [x0, y1], [ix0, iy1], [ix1, iy1]],
      [[x0, y1], [x0, y0], [ix0, iy0], [ix0, iy1]],
    ]
    sides.forEach((p, i) => {
      if (!on[i]) return
      ctx.fillStyle = col[i]
      ctx.beginPath()
      ctx.moveTo(p[0][0], p[0][1])
      for (let j = 1; j < 4; j++) ctx.lineTo(p[j][0], p[j][1])
      ctx.closePath()
      ctx.fill()
    })
  }

  // Text, one drawn run per laid-out line: each word is measured where the browser placed it, and words that share a
  // line are drawn together so spacing matches the page.
  _text(node, cs) {
    const text = node.nodeValue
    if (!text || !/\S/.test(text)) return
    const ctx = this.ctx
    const size = px(cs.fontSize)
    if (!size) return
    ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${size}px ${cs.fontFamily}`
    ctx.fillStyle = cs.color
    if ('letterSpacing' in ctx) ctx.letterSpacing = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing
    const upper = cs.textTransform === 'uppercase', lower = cs.textTransform === 'lowercase', cap = cs.textTransform === 'capitalize'
    const shape = (s) => (upper ? s.toUpperCase() : lower ? s.toLowerCase() : cap ? s.replace(/^\S/, (ch) => ch.toUpperCase()) : s)
    const m = ctx.measureText('Hg')
    const ascent = m.fontBoundingBoxAscent ?? size * 0.9
    const underline = (cs.textDecorationLine || '').includes('underline')
    const range = document.createRange()
    const runs = []
    const words = /\S+/g
    let w
    while ((w = words.exec(text))) {
      range.setStart(node, w.index)
      range.setEnd(node, w.index + w[0].length)
      const rects = range.getClientRects()
      if (!rects.length) continue
      const word = shape(w[0])
      if (!this.plain) {
        const r = this._rect(range, { w: 0, h: 0 })
        runs.push({ x: r.x, y: r.y, text: word, centered: true })
        continue
      }
      const first = rects[0]
      const last = runs[runs.length - 1]
      if (last && Math.abs(last.top - first.top) < 2 && first.left >= last.right - 1) {
        last.text += ' ' + word
        last.right = first.right
      } else runs.push({ top: first.top, left: first.left, right: first.right, text: word })
    }
    for (const run of runs) {
      if (run.centered) {
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
        ctx.fillText(run.text, run.x, run.y)
        ctx.textAlign = 'left'
        continue
      }
      const x = run.left - this.ox, y = run.top - this.oy + ascent
      ctx.textBaseline = 'alphabetic'
      ctx.fillText(run.text, x, y)
      if (underline) ctx.fillRect(x, y + Math.max(1, size * 0.1), run.right - run.left, Math.max(1, size / 14))
    }
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px'
  }
}

/**
 * The layer the recorder draws after the map and its overlay canvases.
 * container: the map's own element (popups and pins live inside it), or a wider element when a page keeps its own
 * HTML over the map outside Mapbox's element. extraSelector: that page's own over-the-map elements (/live's photo
 * thumbnails), drawn like pins.
 */
export function createDomLayer(container, extraSelector) {
  const ROOTS = extraSelector ? `${BASE_ROOTS}, ${extraSelector}` : BASE_ROOTS
  const painters = new Map() // root element → RootPainter
  const ripples = []
  const rootOf = (node) => (node?.nodeType === 1 ? node : node?.parentElement)?.closest?.(ROOTS)
  const mark = (node) => { const p = painters.get(rootOf(node)); if (p) p.dirty = true }
  const markAll = () => { for (const p of painters.values()) p.dirty = true }

  // Repaint a card when its content changes. Mapbox rewrites the root's own style (its position) every frame while
  // the map moves; that is read fresh each frame anyway, so it must not count as a change.
  const observer = new MutationObserver((records) => {
    for (const rec of records) {
      const root = rootOf(rec.target)
      if (!root || (rec.type === 'attributes' && rec.target === root)) continue
      const p = painters.get(root)
      if (p) p.dirty = true
    }
  })
  observer.observe(container, { subtree: true, childList: true, characterData: true, attributes: true })
  const onScroll = (e) => mark(e.target)
  const onDown = (e) => {
    if (e.button > 0) return
    ripples.push({ x: e.clientX, y: e.clientY, t: performance.now() })
    if (ripples.length > 12) ripples.shift()
  }
  container.addEventListener('scroll', onScroll, true)
  container.addEventListener('pointerdown', onDown, true)

  return {
    /** ctx is the recorder's output context; (cropX, cropY, k) map the map's CSS pixels onto the output frame. */
    draw(ctx, base, cropX, cropY, k) {
      const baseRect = base.getBoundingClientRect()
      const now = performance.now()
      const scale = Math.min(3, Math.max(1, k))
      const all = container.querySelectorAll(ROOTS)
      const roots = []
      for (const el of all) if (!el.classList.contains('mapboxgl-popup')) roots.push(el)   // pins under cards
      for (const el of all) if (el.classList.contains('mapboxgl-popup')) roots.push(el)
      const seen = new Set()
      for (const root of roots.slice(0, MAX_ROOTS)) {
        const box = root.getBoundingClientRect()
        if (box.right < baseRect.left - 200 || box.left > baseRect.right + 200 || box.bottom < baseRect.top - 200 || box.top > baseRect.bottom + 200) continue
        const cs = getComputedStyle(root)
        const opacity = px(cs.opacity === '' ? 1 : cs.opacity)
        if (cs.display === 'none' || cs.visibility === 'hidden' || opacity <= 0.01) continue
        seen.add(root)
        let m = { a: 1, b: 0, c: 0, d: 1 }
        if (cs.transform && cs.transform !== 'none') {
          const t = new DOMMatrix(cs.transform)
          m = { a: t.a, b: t.b, c: t.c, d: t.d }
        }
        const w = root.offsetWidth, h = root.offsetHeight
        const cx = box.left + box.width / 2, cy = box.top + box.height / 2
        let p = painters.get(root)
        if (!p) { p = new RootPainter(root, () => { p.dirty = true }); painters.set(root, p) }
        if (p.dirty || p.paintedW !== w || p.paintedH !== h || p.paintedScale !== scale || now - p.at > REFRESH_MS) {
          try { p.paint({ cx, cy, w, h, m, scale }) } catch { continue }
        }
        ctx.setTransform(k, 0, 0, k, -cropX * k, -cropY * k)
        ctx.translate(cx - baseRect.left, cy - baseRect.top)
        ctx.transform(m.a, m.b, m.c, m.d, 0, 0)
        ctx.translate(-w / 2, -h / 2)
        ctx.globalAlpha = opacity
        ctx.drawImage(p.canvas, p.bounds.x, p.bounds.y, p.bounds.w, p.bounds.h)
        ctx.globalAlpha = 1
      }
      for (const root of painters.keys()) if (!seen.has(root) && !root.isConnected) painters.delete(root)

      // Click rings: a white ring with a dark edge that grows and fades where the user pressed.
      ctx.setTransform(k, 0, 0, k, -cropX * k, -cropY * k)
      for (let i = ripples.length - 1; i >= 0; i--) {
        const rp = ripples[i]
        const t = (now - rp.t) / RIPPLE_MS
        if (t >= 1) { ripples.splice(i, 1); continue }
        const x = rp.x - baseRect.left, y = rp.y - baseRect.top
        const rad = 6 + 22 * (1 - (1 - t) * (1 - t))
        ctx.globalAlpha = 1 - t
        ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2)
        ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(6, 8, 16, 0.55)'; ctx.stroke()
        ctx.lineWidth = 2.5; ctx.strokeStyle = '#ffffff'; ctx.stroke()
      }
      ctx.globalAlpha = 1
      ctx.setTransform(1, 0, 0, 1, 0, 0)
    },
    refresh: markAll,
    dispose() {
      observer.disconnect()
      container.removeEventListener('scroll', onScroll, true)
      container.removeEventListener('pointerdown', onDown, true)
      painters.clear()
    },
  }
}
