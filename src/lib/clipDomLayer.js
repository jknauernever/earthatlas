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
 * With `windows` (Josh 2026-12-28) the page's own windows over the map are drawn the same way: side panels, search,
 * time bar, buttons. findWindows() finds them on any page, so no page needs wiring. Never drawn: anything marked
 * data-ea-clip-skip (this tool, and the signed-in person's avatar and email).
 *
 * Not drawn: video, frames, CSS masks and filters, password fields, and ::before / ::after text that sits in the flow.
 */

const PINS = '.mapboxgl-marker', POPUPS = '.mapboxgl-popup'
const MAX_WINDOWS = 80
const FIND_MS = 200         // how often the page is searched for windows that opened or closed
const MAX_ROOTS = 250
const SHADOW_PAD = 36       // room around a card for its drop shadow
const MAX_SIDE = 3000       // CSS px: a runaway element can't ask for a giant canvas
const REFRESH_MS = 1000
const RIPPLE_MS = 550

const px = (v) => parseFloat(v) || 0
const clear = (c) => !c || c === 'transparent' || /^rgba\(.*,\s*0\)$/.test(c) || /\/\s*0\)$/.test(c)   // not rgb(255, 179, 0): that 0 is blue

/**
 * Every element on the page that sits over the map, back to front.
 * keep: elements left alone (the map, this tool, canvases the recorder draws itself).
 * forDrawing: skip what must never be recorded, and look inside see-through wrappers that cover the whole map.
 */
export function findWindows(mapEl, canvas, keep = [], forDrawing = false) {
  const r = canvas.getBoundingClientRect()
  const found = []
  const kept = [mapEl, ...keep].filter(Boolean)
  const walk = (parent, depth) => {
    for (const el of parent.children) {
      if (kept.includes(el) || /^(SCRIPT|STYLE|LINK|TEMPLATE)$/.test(el.tagName)) continue
      if (forDrawing && el.hasAttribute('data-ea-clip-skip')) continue
      if (kept.some((k) => el.contains(k))) { walk(el, 0); continue }
      const b = el.getBoundingClientRect()
      if (!b.width || !b.height) { if (depth < 4) walk(el, depth + 1); continue } // a sizeless wrapper around floating panels
      const overX = Math.min(b.right, r.right) - Math.max(b.left, r.left)
      const overY = Math.min(b.bottom, r.bottom) - Math.max(b.top, r.top)
      if (overX <= 2 || overY <= 2) continue
      if (forDrawing && depth < 6 && (el.querySelector('[data-ea-clip-skip]') || (overX * overY > r.width * r.height * 0.6 && el.children.length))) {
        const cs = getComputedStyle(el)
        if (clear(cs.backgroundColor) && cs.backgroundImage === 'none') { walk(el, depth + 1); continue }
      }
      found.push(el)
    }
  }
  walk(document.body, 0)
  if (forDrawing) {
    // Inside the map's own element: Mapbox's buttons, and anything a page put there itself
    for (const el of mapEl.children) if (!/mapboxgl-/.test(el.className) && el !== canvas && !el.hasAttribute('data-ea-clip-skip') && !kept.some((k) => k !== mapEl && el.contains(k))) found.push(el)
    found.push(...mapEl.querySelectorAll('.mapboxgl-ctrl-group'))
    const z = new Map(found.map((el) => [el, parseInt(getComputedStyle(el).zIndex, 10) || 0]))
    found.sort((a, b) => z.get(a) - z.get(b))
  }
  return found
}

// ─── Images that are safe to draw (never taint the recorder's canvas) ───────
const imageCache = new Map() // url → { img, ok }
const lastSvg = new WeakMap() // <svg> → the picture last drawn for it, shown until a changed one has loaded (no blink)
// A picture or canvas that came from another site would lock the recorder's canvas: try one pixel first.
const readable = new WeakMap() // element → { src, ok }
const probe = typeof document === 'undefined' ? null : document.createElement('canvas')
function safeToDraw(el) {
  const src = el.currentSrc || el.src || ''
  const known = readable.get(el)
  if (known && known.src === src) return known.ok
  let ok = true
  try {
    probe.width = probe.height = 1
    const c = probe.getContext('2d')
    c.drawImage(el, 0, 0, 1, 1)
    c.getImageData(0, 0, 1, 1)
  } catch { ok = false }
  readable.set(el, { src, ok })
  return ok
}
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
const SVG_STYLE = ['fill', 'stroke', 'strokeWidth', 'strokeLinecap', 'strokeLinejoin', 'strokeDasharray', 'strokeDashoffset', 'fillOpacity', 'strokeOpacity', 'fillRule', 'color', 'stopColor', 'stopOpacity', 'display', 'visibility', 'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'letterSpacing', 'textAnchor', 'dominantBaseline', 'paintOrder']
function svgImage(svg, w, h, onReady) {
  const clone = svg.cloneNode(true)
  const src = [svg, ...svg.querySelectorAll('*')]
  const dst = [clone, ...clone.querySelectorAll('*')]
  for (let i = 0; i < src.length && i < 1500; i++) {
    const cs = getComputedStyle(src[i])
    for (const p of SVG_STYLE) dst[i].style[p] = cs[p]
    if (i > 0) dst[i].style.opacity = cs.opacity
  }
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  clone.setAttribute('width', w)
  clone.setAttribute('height', h)
  clone.style.transform = 'none'
  clone.style.display = 'block'
  clone.style.margin = '0'
  clone.style.position = 'static'
  for (const f of clone.querySelectorAll('foreignObject, script')) f.remove()
  if (imageCache.size > 900) for (const k of [...imageCache.keys()].filter((u) => u.startsWith('data:image/svg')).slice(0, 400)) imageCache.delete(k)
  const img = cleanImage('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(clone)), onReady)
  if (img) lastSvg.set(svg, img)
  return img || lastSvg.get(svg) || null
}

// ─── CSS backgrounds ─────────────────────────────────────────────────────────
function splitTop(s) {
  const out = []
  let depth = 0, at = 0
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '(') depth++
    else if (s[i] === ')') depth--
    else if (s[i] === ',' && !depth) { out.push(s.slice(at, i).trim()); at = i + 1 }
  }
  out.push(s.slice(at).trim())
  return out
}
const len = (v, full) => (/%$/.test(v) ? parseFloat(v) / 100 * full : parseFloat(v))
function gradientFill(ctx, layer, x, y, w, h) {
  const g = layer.match(/^(repeating-)?(linear|radial)-gradient\((.*)\)$/)
  if (!g) return null
  const parts = splitTop(g[3])
  let angle = 180
  if (!/^(rgb|hsl|color|#|transparent|okl|lab|lch)/.test(parts[0])) {
    const head = parts.shift()
    const deg = head.match(/(-?[\d.]+)deg/)
    if (deg) angle = parseFloat(deg[1])
    else if (/^to /.test(head)) {
      const v = /top/.test(head) ? 0 : /bottom/.test(head) ? 180 : null, s = /right/.test(head) ? 90 : /left/.test(head) ? 270 : null
      angle = v === null ? s : s === null ? v : (s === 90 ? (v === 0 ? 45 : 135) : (v === 0 ? 315 : 225))
    }
  }
  const rad = angle * Math.PI / 180, sin = Math.sin(rad), cos = Math.cos(rad)
  const L = g[2] === 'radial' ? Math.hypot(w, h) / 2 : Math.abs(w * sin) + Math.abs(h * cos)
  if (!L) return null
  const stops = []
  for (const p of parts) {
    const m = p.match(/^([a-z]+\([^)]*\)|#\w+|[a-z]+)\s*(.*)$/)
    if (!m) continue
    const at = m[2].split(/\s+/).filter(Boolean)
    if (!at.length) stops.push({ c: m[1], t: null })
    for (const a of at) stops.push({ c: m[1], t: len(a, L) / L })
  }
  if (!stops.length) return null
  if (stops[0].t === null) stops[0].t = 0
  if (stops[stops.length - 1].t === null) stops[stops.length - 1].t = 1
  for (let i = 1; i < stops.length; i++) {
    if (stops[i].t !== null) continue
    let j = i
    while (stops[j].t === null) j++
    const from = stops[i - 1].t, step = (stops[j].t - from) / (j - i + 1)
    for (let n = i; n < j; n++) stops[n].t = from + step * (n - i + 1)
  }
  const cx = x + w / 2, cy = y + h / 2
  const fill = g[2] === 'radial' ? ctx.createRadialGradient(cx, cy, 0, cx, cy, L)
    : ctx.createLinearGradient(cx - sin * L / 2, cy + cos * L / 2, cx + sin * L / 2, cy - cos * L / 2)
  const period = stops[stops.length - 1].t
  const times = g[1] && period > 0.002 && period < 1 ? Math.ceil(1 / period) : 1
  for (let n = 0; n < times; n++) for (const s of stops) {
    const t = s.t + n * period
    if (t <= 1) fill.addColorStop(Math.max(0, t), s.c)
  }
  return fill
}
const nth = (list, i) => list[i % list.length]
function drawBackgrounds(ctx, cs, r, radius, onReady) {
  const layers = splitTop(cs.backgroundImage), sizes = splitTop(cs.backgroundSize), spots = splitTop(cs.backgroundPosition), reps = splitTop(cs.backgroundRepeat)
  ctx.save()
  roundedPath(ctx, r.x, r.y, r.w, r.h, radius); ctx.clip()
  for (let i = layers.length - 1; i >= 0; i--) {
    const url = layers[i].match(/^url\("?([^")]+)"?\)/)
    const img = url && cleanImage(url[1], onReady)
    if (url && !img) continue
    const size = nth(sizes, i)
    // An SVG with only a viewBox has no size of its own: the browser fits it to the box
    const sizeless = img && size === 'auto' && /^data:image\/svg/.test(url[1]) && !/<svg[^>]*\swidth=/.test(url[1].replace(/%3C/gi, '<').replace(/%3E/gi, '>').replace(/%20/g, ' '))
    if (sizeless) { fitImage(ctx, img, r.x, r.y, r.w, r.h, 'contain'); continue }
    if (img && (size === 'cover' || size === 'contain')) { fitImage(ctx, img, r.x, r.y, r.w, r.h, size); continue }
    const [sw, sh = 'auto'] = size.split(/\s+/)
    const nw = img ? img.naturalWidth || r.w : r.w, nh = img ? img.naturalHeight || r.h : r.h
    let w = sw === 'auto' ? null : len(sw, r.w), h = sh === 'auto' ? null : len(sh, r.h)
    if (w === null && h === null) { w = nw; h = nh }
    else if (w === null) w = img ? nw * h / nh : r.w
    else if (h === null) h = img ? nh * w / nw : r.h
    if (!(w > 0) || !(h > 0)) continue
    const [px0, py0 = '50%'] = nth(spots, i).split(/\s+/)
    let x = r.x + (/%$/.test(px0) ? (r.w - w) * parseFloat(px0) / 100 : px(px0))
    let y = r.y + (/%$/.test(py0) ? (r.h - h) * parseFloat(py0) / 100 : px(py0))
    const rep = nth(reps, i), across = /^(repeat|repeat-x|round|space)/.test(rep), down = /^(repeat(?!-x)|repeat-y|round|space)/.test(rep)
    if (across) x -= Math.ceil((x - r.x) / w) * w
    if (down) y -= Math.ceil((y - r.y) / h) * h
    let n = 0
    for (let ty = y; ty < r.y + r.h && n < 600; ty += h) {
      for (let tx = x; tx < r.x + r.w && n < 600; tx += w, n++) {
        if (img) ctx.drawImage(img, tx, ty, w, h)
        else {
          const f = gradientFill(ctx, layers[i], tx, ty, w, h)
          if (f) { ctx.fillStyle = f; ctx.fillRect(tx, ty, w, h) }
        }
        if (!across) { n++; break }
      }
      if (!down) break
    }
  }
  ctx.restore()
}
// One radius, or the four corners when they differ (a sheet that is only round on top).
function cornerRadius(cs, w, h) {
  const one = (v) => (/%/.test(v) ? parseFloat(v) / 100 * Math.min(w, h) : px(v))
  const c = [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomRightRadius, cs.borderBottomLeftRadius].map(one)
  return c.every((v) => v === c[0]) ? c[0] : c
}
const inset = (radius, by) => (Array.isArray(radius) ? radius.map((v) => Math.max(0, v - by)) : Math.max(0, radius - by))

function roundedPath(ctx, x, y, w, h, r) {
  ctx.beginPath()
  if (Array.isArray(r)) {
    if (ctx.roundRect) { ctx.roundRect(x, y, w, h, r.map((v) => Math.max(0, Math.min(v, w / 2, h / 2)))); return }
    r = Math.min(...r)
  }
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
    this.cost = 0
    this.noPseudo = new WeakMap() // element → its class when it was last seen without ::before / ::after
  }

  // A big panel takes longer to paint than a pin: repaint it less often, so the recording stays smooth.
  due(now, w, h, scale) {
    if (!this.at) return true
    const age = now - this.at
    if (age < Math.min(400, this.cost * 5)) return false
    // Something inside was fading or moving at the last paint (a strip that fades in): keep up with it
    if (this.moving) return true // ends with one paint after the last movement
    return this.dirty || this.paintedW !== w || this.paintedH !== h || this.paintedScale !== scale || age > Math.max(REFRESH_MS, this.cost * 40)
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
    const began = performance.now()
    Object.assign(this, frame)
    this.clip = null
    this.plain = Math.abs(frame.m.a - 1) < 1e-3 && Math.abs(frame.m.d - 1) < 1e-3 && Math.abs(frame.m.b) < 1e-3 && Math.abs(frame.m.c) < 1e-3
    this.inv = this.plain ? null : new DOMMatrix([frame.m.a, frame.m.b, frame.m.c, frame.m.d, 0, 0]).inverse()
    this.ox = frame.cx - frame.w / 2
    this.oy = frame.cy - frame.h / 2

    // How far the content reaches beyond the root's box (a pin's label, a popup's tip), so nothing is cut off.
    const b = { x0: 0, y0: 0, x1: frame.w, y1: frame.h }
    const rootCs = getComputedStyle(this.root)
    if (rootCs.overflowX === 'visible' && rootCs.overflowY === 'visible') this._grow(this.root, b, 0)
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
    this.dirty = false // set before painting: an image that is already loading may mark it again
    this._element(this.root, true, rootCs, 0)
    this.at = performance.now()
    this.cost = this.at - began
    this.moving = !!this.root.getAnimations?.({ subtree: true }).some((a) => a.playState === 'running')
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

  _element(el, isRoot, cs = getComputedStyle(el), turn = 0) {
    if (el.tagName === 'OPTION' || el.tagName === 'OPTGROUP' || el.hasAttribute('data-ea-clip-skip')) return
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') return
    const opacity = isRoot ? 1 : px(cs.opacity === '' ? 1 : cs.opacity)
    if (opacity <= 0.01) return
    const ctx = this.ctx
    let r = this._rect(el)
    // Scrolled out of its panel: nothing to draw.
    if (this.clip && r.w > 0 && r.h > 0 && (r.x > this.clip.x + this.clip.w || r.y > this.clip.y + this.clip.h || r.x + r.w < this.clip.x || r.y + r.h < this.clip.y)) return
    // A turned element (an arrow that flips when its section opens): the browser reports the box around it, so draw
    // its own un-turned box, turned about the same center.
    if (!isRoot && cs.transform && cs.transform !== 'none') {
      const t = new DOMMatrix(cs.transform)
      if (t.a * t.d - t.b * t.c > 0) turn += Math.atan2(t.b, t.a)
    }
    const turned = Math.abs(turn) > 0.01
    if (turned && r.w > 0 && r.h > 0) {
      const w = el.offsetWidth || px(cs.width), h = el.offsetHeight || px(cs.height)
      r = { x: r.x + (r.w - w) / 2, y: r.y + (r.h - h) / 2, w, h }
    }
    const spin = () => {
      if (!turned) return
      ctx.translate(r.x + r.w / 2, r.y + r.h / 2); ctx.rotate(turn); ctx.translate(-r.x - r.w / 2, -r.y - r.h / 2)
    }
    const radius = cornerRadius(cs, r.w, r.h)
    const prevAlpha = this.alpha, prevClip = this.clip
    this.alpha *= opacity
    ctx.save()
    ctx.globalAlpha = this.alpha
    ctx.save()
    spin()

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
      if (cs.backgroundImage && cs.backgroundImage !== 'none') drawBackgrounds(ctx, cs, r, radius, this.onReady)
    }
    this._borders(cs, r, radius)
    ctx.restore()

    const tag = el.tagName
    const pad = { l: px(cs.borderLeftWidth) + px(cs.paddingLeft), t: px(cs.borderTopWidth) + px(cs.paddingTop), r: px(cs.borderRightWidth) + px(cs.paddingRight), b: px(cs.borderBottomWidth) + px(cs.paddingBottom) }
    const inner = { x: r.x + pad.l, y: r.y + pad.t, w: r.w - pad.l - pad.r, h: r.h - pad.t - pad.b }
    if (el instanceof SVGElement) {
      // Whole inline SVG as one image (its shapes are not walked).
      spin()
      const w = this.plain && !turned ? r.w : px(cs.width), h = this.plain && !turned ? r.h : px(cs.height)
      const box = this.plain ? { x: r.x + (r.w - w) / 2, y: r.y + (r.h - h) / 2 } : this._rect(el, { w, h })
      const img = w > 0 && h > 0 ? svgImage(el, w, h, this.onReady) : null
      if (img) ctx.drawImage(img, box.x, box.y, w, h)
    } else if (tag === 'IMG') {
      spin()
      const direct = el.complete && el.naturalWidth && (sameOrigin(el.currentSrc || el.src) || el.crossOrigin != null) && safeToDraw(el)
      const img = direct ? el : cleanImage(el.currentSrc || el.src, this.onReady)
      if (img && inner.w > 0 && inner.h > 0) {
        ctx.save()
        roundedPath(ctx, r.x, r.y, r.w, r.h, radius); ctx.clip()
        fitImage(ctx, img, inner.x, inner.y, inner.w, inner.h, cs.objectFit)
        ctx.restore()
      }
    } else if (tag === 'CANVAS') {
      try { if (el.width && el.height && safeToDraw(el)) ctx.drawImage(el, inner.x, inner.y, inner.w, inner.h) } catch { /* not readable */ }
    } else if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') {
      this._field(el, cs, r, inner)
    } else if (tag !== 'VIDEO' && tag !== 'IFRAME') {
      const clip = !turned && (cs.overflowX !== 'visible' || cs.overflowY !== 'visible')
      if (clip) {
        const bl = px(cs.borderLeftWidth), bt = px(cs.borderTopWidth)
        roundedPath(ctx, r.x + bl, r.y + bt, r.w - bl - px(cs.borderRightWidth), r.h - bt - px(cs.borderBottomWidth), inset(radius, bl))
        ctx.clip()
        const c = this.clip, x = c ? Math.max(c.x, r.x) : r.x, y = c ? Math.max(c.y, r.y) : r.y
        this.clip = { x, y, w: (c ? Math.min(c.x + c.w, r.x + r.w) : r.x + r.w) - x, h: (c ? Math.min(c.y + c.h, r.y + r.h) : r.y + r.h) - y }
      }
      const extras = this.noPseudo.get(el) !== el.className
      if (extras) { const a = this._pseudo(el, '::before', cs, r, inner), b = this._pseudo(el, '::after', cs, r, inner, true); if (!a && !b) this.noPseudo.set(el, el.className) }
      // What the page stacks on top (a heading that stays put while a list scrolls under it) is drawn last.
      const kids = []
      let layered = false
      for (const child of el.childNodes) {
        if (child.nodeType === 3) kids.push({ child, z: 0 })
        else if (child.nodeType === 1) {
          const ccs = getComputedStyle(child)
          const z = ccs.zIndex === 'auto' ? (ccs.position === 'static' ? 0 : 0.5) : (px(ccs.zIndex) || 0.5)
          if (z) layered = true
          kids.push({ child, ccs, z })
        }
      }
      if (layered) kids.sort((a, b) => a.z - b.z)
      for (const { child, ccs } of kids) {
        if (ccs) this._element(child, false, ccs, turn)
        else this._text(child, cs, turn)
      }
      if (extras) this._pseudo(el, '::after', cs, r, inner)
    }
    ctx.restore()
    this.alpha = prevAlpha
    this.clip = prevClip
  }

  // ::before / ::after: the knob of a switch, a dot, a line. Placed ones anywhere; a ::before dot at the start of a line.
  _pseudo(el, which, cs, r, inner, onlyCheck = false) {
    const ps = getComputedStyle(el, which)
    if (!ps.content || ps.content === 'none' || ps.content === 'normal' || ps.display === 'none') return false
    if (onlyCheck) return true
    const placed = ps.position === 'absolute' || ps.position === 'fixed'
    if (placed ? cs.position === 'static' : which === '::after') return true
    const extra = ps.boxSizing === 'border-box' ? 0 : 1
    const w = px(ps.width) + extra * (px(ps.paddingLeft) + px(ps.paddingRight) + px(ps.borderLeftWidth) + px(ps.borderRightWidth))
    const h = px(ps.height) + extra * (px(ps.paddingTop) + px(ps.paddingBottom) + px(ps.borderTopWidth) + px(ps.borderBottomWidth))
    if (!w || !h) return true
    const box = placed
      ? { x: r.x + px(cs.borderLeftWidth) + px(ps.left) + px(ps.marginLeft), y: r.y + px(cs.borderTopWidth) + px(ps.top) + px(ps.marginTop), w, h }
      : { x: inner.x + px(ps.marginLeft), y: inner.y + (Math.min(inner.h, px(cs.lineHeight) || inner.h) - h) / 2, w, h }
    const ctx = this.ctx
    ctx.save()
    ctx.globalAlpha = this.alpha * px(ps.opacity === '' ? 1 : ps.opacity)
    if (ps.transform && ps.transform !== 'none') {
      const t = new DOMMatrix(ps.transform), cx = box.x + w / 2, cy = box.y + h / 2
      ctx.translate(cx, cy); ctx.transform(t.a, t.b, t.c, t.d, t.e, t.f); ctx.translate(-cx, -cy)
    }
    const radius = cornerRadius(ps, w, h)
    if (!clear(ps.backgroundColor)) { ctx.fillStyle = ps.backgroundColor; roundedPath(ctx, box.x, box.y, w, h, radius); ctx.fill() }
    if (ps.backgroundImage && ps.backgroundImage !== 'none') drawBackgrounds(ctx, ps, box, radius, this.onReady)
    this._borders(ps, box, radius)
    const text = ps.content.match(/^"(.*)"$/)
    if (text && text[1].trim() && placed) {
      ctx.font = `${ps.fontStyle} ${ps.fontWeight} ${ps.fontSize} ${ps.fontFamily}`
      ctx.fillStyle = ps.color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
      ctx.fillText(text[1], box.x + w / 2, box.y + h / 2)
    }
    ctx.restore()
    return true
  }

  // Form fields: their text, tick or slider handle is drawn by the browser itself, so it is redrawn here.
  _field(el, cs, r, inner) {
    const ctx = this.ctx, native = cs.appearance !== 'none'
    const accent = cs.accentColor && cs.accentColor !== 'auto' ? cs.accentColor : '#38bdf8'
    if (el.type === 'password' || el.type === 'hidden' || el.type === 'file') return
    if (el.type === 'range') {
      const min = el.min === '' ? 0 : px(el.min), max = el.max === '' ? 100 : px(el.max)
      const at = max > min ? Math.min(1, Math.max(0, (px(el.value) - min) / (max - min))) : 0
      const x = r.x + 8 + at * (r.w - 16), y = r.y + r.h / 2
      if (native) {
        ctx.fillStyle = 'rgba(148, 163, 184, .45)'; roundedPath(ctx, r.x, y - 2, r.w, 4, 2); ctx.fill()
        ctx.fillStyle = accent; roundedPath(ctx, r.x, y - 2, x - r.x, 4, 2); ctx.fill()
      }
      ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2)
      ctx.fillStyle = native ? accent : '#fff'; ctx.fill()
      ctx.lineWidth = 2; ctx.strokeStyle = '#0b1220'; ctx.stroke()
      return
    }
    if (el.type === 'checkbox' || el.type === 'radio') {
      if (!native) return
      const round = el.type === 'radio' ? r.w / 2 : 3
      ctx.fillStyle = el.checked ? accent : '#fff'; roundedPath(ctx, r.x, r.y, r.w, r.h, round); ctx.fill()
      ctx.strokeStyle = el.checked ? '#fff' : '#64748b'; ctx.lineWidth = el.checked ? 2 : 1
      ctx.beginPath()
      if (!el.checked) roundedPath(ctx, r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1, round)
      else if (el.type === 'radio') ctx.arc(r.x + r.w / 2, r.y + r.h / 2, r.w / 5, 0, Math.PI * 2)
      else { ctx.moveTo(r.x + r.w * 0.22, r.y + r.h * 0.52); ctx.lineTo(r.x + r.w * 0.43, r.y + r.h * 0.72); ctx.lineTo(r.x + r.w * 0.78, r.y + r.h * 0.3) }
      ctx.stroke()
      return
    }
    const isSelect = el.tagName === 'SELECT'
    const value = isSelect ? el.selectedOptions[0]?.text : el.value
    const text = value || el.placeholder || ''
    if (!text || inner.w <= 0) return
    ctx.save()
    ctx.beginPath(); ctx.rect(inner.x, r.y, inner.w, r.h); ctx.clip()
    ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
    ctx.fillStyle = cs.color
    if (!value) ctx.globalAlpha = this.alpha * 0.6
    ctx.textBaseline = 'middle'
    if (el.tagName === 'TEXTAREA') {
      ctx.textBaseline = 'top'
      const lh = px(cs.lineHeight) || px(cs.fontSize) * 1.3
      text.split('\n').forEach((line, i) => ctx.fillText(line, inner.x, inner.y + i * lh))
    } else ctx.fillText(text, inner.x + (isSelect && native ? 4 : 0), r.y + r.h / 2)
    ctx.restore()
    if (isSelect && native) {
      ctx.strokeStyle = cs.color; ctx.lineWidth = 1.5
      const x = r.x + r.w - 14, y = r.y + r.h / 2 - 2
      ctx.beginPath(); ctx.moveTo(x - 4, y); ctx.lineTo(x, y + 4); ctx.lineTo(x + 4, y); ctx.stroke()
    }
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
      roundedPath(ctx, r.x + w[0] / 2, r.y + w[0] / 2, r.w - w[0], r.h - w[0], inset(radius, w[0] / 2))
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
  _text(node, cs, turn = 0) {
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
      if (!this.plain || turn) {
        const r = this._rect(range, { w: 0, h: 0 })
        runs.push({ x: r.x + r.w / 2, y: r.y + r.h / 2, text: word, centered: true })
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
        ctx.save()
        ctx.translate(run.x, run.y); ctx.rotate(turn)
        ctx.fillText(run.text, 0, 0)
        ctx.restore()
        ctx.textAlign = 'left'
        continue
      }
      const x = run.left - this.ox, y = run.top - this.oy + ascent
      ctx.textBaseline = 'alphabetic'
      // The canvas can set a font a little wider or narrower than the page did: fit each line to the page's own width
      const drawn = ctx.measureText(run.text).width, want = run.right - run.left, fit = drawn > 0 ? want / drawn : 1
      if (Math.abs(fit - 1) > 0.004 && fit > 0.6 && fit < 1.6) {
        ctx.save(); ctx.translate(x, y); ctx.scale(fit, 1); ctx.fillText(run.text, 0, 0); ctx.restore()
      } else ctx.fillText(run.text, x, y)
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
 * popups: false leaves popups out ("Map only"). windows: () → the page's windows over the map, back to front.
 */
export function createDomLayer(container, extraSelector, { popups = true, windows = null } = {}) {
  const ROOTS = [PINS, popups && POPUPS, extraSelector].filter(Boolean).join(', ')
  const watched = windows ? document.body : container
  let panes = [], paneSet = new Set(), foundAt = -Infinity
  const painters = new Map() // root element → RootPainter
  const ripples = []
  const rootOf = (node) => {
    const el = node?.nodeType === 1 ? node : node?.parentElement
    const pin = el?.closest?.(ROOTS)
    if (pin || !windows) return pin
    for (let e = el; e; e = e.parentElement) if (paneSet.has(e)) return e
    return null
  }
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
  observer.observe(watched, { subtree: true, childList: true, characterData: true, attributes: true })
  const onScroll = (e) => mark(e.target)
  const onDown = (e) => {
    if (e.button > 0 || e.target.closest?.('[data-ea-clip-skip]')) return
    ripples.push({ x: e.clientX, y: e.clientY, t: performance.now() })
    if (ripples.length > 12) ripples.shift()
  }
  const changes = ['scroll', 'input', 'transitionend']
  for (const n of changes) watched.addEventListener(n, onScroll, true)
  watched.addEventListener('pointerdown', onDown, true)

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
      if (windows && now - foundAt > FIND_MS) {
        foundAt = now
        try { panes = windows().filter((el) => !el.matches(ROOTS)).slice(-MAX_WINDOWS) } catch { panes = [] }
        paneSet = new Set(panes)
      }
      for (const root of [...roots.slice(0, MAX_ROOTS), ...panes]) {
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
        const w = root.offsetWidth ?? box.width, h = root.offsetHeight ?? box.height
        const cx = box.left + box.width / 2, cy = box.top + box.height / 2
        let p = painters.get(root)
        if (!p) { p = new RootPainter(root, () => { p.dirty = true }); painters.set(root, p) }
        if (p.due(now, w, h, scale)) {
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
      for (const n of changes) watched.removeEventListener(n, onScroll, true)
      watched.removeEventListener('pointerdown', onDown, true)
      painters.clear()
    },
  }
}
