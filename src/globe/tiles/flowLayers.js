/**
 * Wind and ocean currents on the globe, drawn by /inmotion's own particle drawer (src/systems/windParticles.js,
 * ParticleLayer): the same fields, colors, speeds and fading streaks. Nothing here is a second implementation.
 *
 * On /inmotion that drawer paints a flat canvas laid over the screen, asks the map where places fall on it, and
 * starts again each time the view settles somewhere new. A globe you stand inside has no such screen, so here it
 * paints a square web-mercator picture of the part of the world in view, through a stand-in "map" that answers
 * its questions for that picture. The picture is laid over the tiles each frame (TileEarth.setFlow), so it shows
 * on the globe, inside the Earth and on the dome. As on /inmotion, when you look or zoom somewhere new the
 * picture is rebuilt for that view and the streaks start afresh.
 *
 * The big curved screen (outputs/mapScreen.js) shows the same picture over its map. While it is up it names the
 * part of the world it shows (setWindow) and the picture is made for that, once the map has stopped moving.
 */
import * as THREE from 'three'

const HEADSET = /OculusBrowser|Quest|Pico/i.test(typeof navigator === 'undefined' ? '' : navigator.userAgent)
const PX = HEADSET ? 1536 : 2048            // the picture's size in pixels
const COUNT = HEADSET ? 2600 : 4200         // particles in the picture (/inmotion: 3,500 for one view)
const EVERY_MS = HEADSET ? 33 : 16          // step the streaks and copy the picture to the graphics card this often, no faster
const LOOK_MS = 400                         // how often to check whether the view has moved on
const MARGIN = 1.25                         // the picture reaches this much past what is in view
const SCREEN_MARGIN = 1.2                   // on the curved screen, the picture is this much wider than the screen's view
const SETTLE_MS = 260                       // and is remade this long after the map stops moving
const SEEN_MAX = 0.95                       // radians either side of the gaze counted as "in view" (a headset reports far more)

const mercX = (lon) => (lon + 180) / 360
const mercY = (lat) => (1 - Math.log(Math.tan(Math.PI / 4 + (Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI) / 360)) / Math.PI) / 2
const latOf = (y) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI

/** What ParticleLayer asks of a map, answered for a square picture `css` pixels across showing `win` of the world. */
function windowMap(css, win) {
  const lng = (ll) => (Array.isArray(ll) ? ll[0] : ll.lng), lat = (ll) => (Array.isArray(ll) ? ll[1] : ll.lat)
  return {
    on() {}, off() {},
    getZoom: () => Math.log2(css / (512 * win.w)),
    getCenter: () => ({ lng: NaN, lat: NaN }),             // no globe geometry: this picture is flat
    project(ll) {
      let dx = mercX(lng(ll)) - win.x
      if (win.w < 1) { dx -= win.w / 2; dx -= Math.round(dx); dx += win.w / 2 }      // the nearer way round the world
      return { x: (dx / win.w) * css, y: ((mercY(lat(ll)) - win.y) / win.w) * css }
    },
    unproject: ([x, y]) => ({ lng: ((win.x + (x / css) * win.w) % 1) * 360 - 180, lat: latOf(win.y + (y / css) * win.w) }),
    // the picture's edges, for a drawer that asks which data tiles cover the view (the fungi threads' density)
    getBounds: () => ({ getWest: () => win.x * 360 - 180, getEast: () => (win.x + Math.min(1, win.w)) * 360 - 180, getNorth: () => latOf(win.y), getSouth: () => latOf(win.y + Math.min(1, win.w)) }),
  }
}

export function createFlowLayers({ earth }) {
  const entries = new Map()       // layer id → { def, layer, canvas, on }
  const win = { x: 0, y: 0, w: 1, lon: 0, lat: 0, seen: Math.PI }      // the picture's window, and the view it was made for
  let lib = null, gone = false, last = 0, looked = 0, shown = false, lastSeen = 0
  let screen = null, screenAt = 0            // the curved screen's view { x, y, span, tall } (mercator center and size), and when it last moved
  const out = document.createElement('canvas'); out.width = out.height = PX
  const ctx = out.getContext('2d')
  const texture = new THREE.CanvasTexture(out)
  texture.colorSpace = THREE.NoColorSpace           // premultiplied sRGB values; the tile shader undoes both
  texture.premultiplyAlpha = true
  texture.minFilter = texture.magFilter = THREE.LinearFilter
  texture.generateMipmaps = false
  const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1), css = Math.round(PX / dpr)
  const map = windowMap(css, win)

  const load = () => (lib ||= Promise.all([import('../../systems/windParticles.js'), import('../../systems/windField.js'), import('../../systems/landMask.js')])
    .then(([particles, wind, land]) => {
      // The one change from /inmotion: its shoreline mask reads the basemap's water shapes off the screen. Here
      // the mask comes from the same land bitmask /inmotion uses on its globe, sampled across the picture.
      class WindowParticles extends particles.ParticleLayer {
        _buildMask() {
          if (this._maskKind !== 'water') return null
          const bits = land.getLandMaskSync()
          if (!bits) { land.loadLandMask().then(() => { if (!this._destroyed) this._mask = this._buildMask() }).catch(() => {}); return null }
          const n = 512, small = document.createElement('canvas'); small.width = small.height = n
          const sctx = small.getContext('2d'), img = sctx.createImageData(n, n)
          for (let y = 0; y < n; y++) {
            const la = latOf(win.y + ((y + 0.5) / n) * win.w)
            for (let x = 0; x < n; x++) img.data[(y * n + x) * 4 + 3] = land.isLand(bits, ((win.x + ((x + 0.5) / n) * win.w) % 1) * 360 - 180, la) ? 0 : 255
          }
          sctx.putImageData(img, 0, 0)
          const mask = document.createElement('canvas'); mask.width = this.canvas.width; mask.height = this.canvas.height
          const mctx = mask.getContext('2d'); mctx.imageSmoothingEnabled = true
          mctx.drawImage(small, 0, 0, mask.width, mask.height)
          return mask
        }
      }
      return { WindowParticles, loadGridField: wind.loadGridField }
    }))

  /** Where the viewer is looking on the Earth, and how far round it they can see (radians), from the tiles' viewer. */
  const _p = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _u = new THREE.Vector3(), _q = new THREE.Vector3()
  function view() {
    const eye = earth.eye, r = eye.length()
    let seen = Math.PI
    _p.copy(eye)
    if (earth.hasGaze) {
      const g = earth.gaze, b = eye.dot(g), disc = b * b - (r * r - 1)
      const half = Math.min(SEEN_MAX, earth.halfAngle)
      if (disc >= 0) {
        const t = r > 1 ? -b - Math.sqrt(disc) : -b + Math.sqrt(disc)      // the near side from outside, the far wall from inside
        if (t > 0) {
          _p.copy(eye).addScaledVector(g, t)
          if (r > 1) seen = Math.atan(t * Math.tan(half))
          else {
            // Inside the Earth: follow the edges of the view out to the wall and measure how far round they land.
            // (An estimate used here before came out up to twice too wide close to the wall, which spread the
            // picture over twice the view and left the streaks blocky: Josh on a Quest, 14 Dec 2026.)
            _a.set(0, 1, 0).cross(g)
            if (_a.lengthSq() < 1e-6) _a.set(1, 0, 0).cross(g)
            _a.normalize(); _b.copy(g).cross(_a)
            const c = Math.cos(half), sn = Math.sin(half)
            seen = 0
            for (let k = 0; k < 4; k++) {
              _u.copy(g).multiplyScalar(c).addScaledVector(k < 2 ? _a : _b, k % 2 ? -sn : sn)
              const bu = eye.dot(_u), s = -bu + Math.sqrt(Math.max(0, bu * bu - (r * r - 1)))
              _q.copy(eye).addScaledVector(_u, s).normalize()
              seen = Math.max(seen, Math.acos(Math.max(-1, Math.min(1, _q.dot(_p) / Math.max(1e-6, _p.length())))))
            }
          }
        }
      }
      if (r > 1) seen = Math.min(seen < Math.PI ? seen : Infinity, Math.acos(1 / r))      // never past the horizon
    } else if (r > 1) seen = Math.acos(1 / r)
    if (_p.lengthSq() < 1e-8) _p.set(1, 0, 0)
    _p.normalize()
    return { lon: (Math.atan2(-_p.z, _p.x) * 180) / Math.PI, lat: (Math.asin(Math.max(-1, Math.min(1, _p.y))) * 180) / Math.PI, seen }
  }

  /** Point the picture at a view and start the streaks afresh there, as /inmotion does when its map settles. */
  function aim(v) {
    const lat = Math.max(-75, Math.min(75, v.lat))
    const w = Math.min(1, (2 * v.seen * MARGIN) / (2 * Math.PI * Math.max(0.2, Math.cos((lat * Math.PI) / 180))))
    win.w = w
    win.x = w >= 1 ? 0 : (((mercX(v.lon) - w / 2) % 1) + 1) % 1
    win.y = w >= 1 ? 0 : Math.max(0, Math.min(1 - w, mercY(lat) - w / 2))
    win.lon = v.lon; win.lat = v.lat; win.seen = v.seen
    for (const e of entries.values()) { e.layer._rebuild(); e.layer._clear() }
    ctx.clearRect(0, 0, PX, PX)
    earth.shared.uFlowRect.value.set(win.x, win.y, win.w)
  }
  /** The same, for the curved screen's view. Its screen is wide and short, so more particles keep the part in view as busy. */
  function aimScreen(v) {
    const w = Math.min(1, v.span * SCREEN_MARGIN)
    win.w = w
    win.x = w >= 1 ? 0 : (((v.x - w / 2) % 1) + 1) % 1
    win.y = w >= 1 ? 0 : Math.max(0, Math.min(1 - w, v.y - w / 2))
    win.forSpan = v.span
    const count = Math.round(COUNT * Math.min(HEADSET ? 2.5 : 4, (w * w) / Math.max(1e-12, Math.min(w, v.span) * Math.min(w, v.span * v.tall))))
    for (const e of entries.values()) { e.layer.setCount(count); e.layer._rebuild(); e.layer._clear() }
    ctx.clearRect(0, 0, PX, PX)
  }
  function staleScreen(v) {
    if (!win.forSpan || v.span > win.forSpan * 1.12 || v.span < win.forSpan / 1.6) return true
    let dx = v.x - (win.x + win.w / 2); dx -= Math.round(dx)
    if (win.w < 1 && Math.abs(dx) > (win.w - v.span) / 2) return true
    const top = v.y - (v.span * v.tall) / 2, bottom = v.y + (v.span * v.tall) / 2
    return (top < win.y - 1e-9 && win.y > 0) || (bottom > win.y + win.w + 1e-9 && win.y + win.w < 1)
  }
  /** True when the view has moved far enough from the one the picture was made for. */
  function stale(v) {
    if (v.seen > win.seen * 1.5 || v.seen < win.seen / 1.7) return true
    const a = (win.lat * Math.PI) / 180, b = (v.lat * Math.PI) / 180, dl = ((v.lon - win.lon) * Math.PI) / 180
    const apart = Math.acos(Math.max(-1, Math.min(1, Math.sin(a) * Math.sin(b) + Math.cos(a) * Math.cos(b) * Math.cos(dl))))
    return win.w < 1 && apart > win.seen * (MARGIN - 0.75)
  }

  function sync() {
    const any = [...entries.values()].some((e) => e.on)
    if (any === shown) return
    shown = any
    if (!any) { ctx.clearRect(0, 0, PX, PX); texture.needsUpdate = true }
    earth.setFlow(any ? texture : null)
  }

  return {
    /** Switch a /inmotion vector layer (wind, currents) on or off. Resolves when its field is loaded and moving. */
    async setLayer(def, on, custom = null) {
      let e = entries.get(def.id)
      if (!e && on) {
        const { WindowParticles, loadGridField } = await load()
        // `custom`: a field that is not a file of its own (bird flight rides in the migration layer's history
        // frames) with the drawing options /inmotion gives it: { field, opts, follow(layer) → stop }.
        const field = custom ? custom.field : await loadGridField(def.dataset, def.expectKind)        // custom.make(map, canvas): a drawer of another kind (the fungi threads)
        if (gone) return
        if (!shown) { if (screen) aimScreen(screen); else aim(view()) }
        const canvas = document.createElement('canvas')
        Object.defineProperty(canvas, 'clientWidth', { value: css })      // never in the page, so it has no layout size
        Object.defineProperty(canvas, 'clientHeight', { value: css })
        const layer = custom?.make ? custom.make(map, canvas) : new WindowParticles(map, canvas, field, { count: COUNT, colorStops: def.stops, ...def.vector, ...(custom?.opts || {}) })
        // Stepped from pump() below, never faster than EVERY_MS. On a fast display the drawer's own loop fades
        // the trails in steps too small for an 8-bit picture, and they stop fading: a gray mark is left behind.
        layer._stopLoop?.()
        entries.set(def.id, e = { def, layer, canvas, on: false })
        custom?.follow?.(layer)
      }
      if (!e) return
      e.on = on
      e.layer.setVisible(on)
      sync()
    },

    /** The field a layer's streaks follow, for a reading at a point. */
    fieldOf: (id) => { const e = entries.get(id); return e?.on ? e.layer.field || null : null },

    /** Once a frame. In a headset the page's own animation clock is stopped, so the particles are stepped here. */
    pump() {
      if (!shown) return
      const now = performance.now()
      if (screen) { if (now - screenAt > SETTLE_MS && staleScreen(screen)) aimScreen(screen) }
      else if (now - looked > LOOK_MS) {
        looked = now
        const v = view()
        // Once the view has stopped zooming, make the picture for exactly that view, so a settled view is as sharp
        // as the picture allows. While it is still moving, only a big change remakes it (the streaks start afresh).
        const still = lastSeen > 0 && Math.abs(v.seen - lastSeen) < lastSeen * 0.02
        lastSeen = v.seen
        if (stale(v) || (still && (v.seen < win.seen / 1.12 || v.seen > win.seen * 1.12))) aim(v)
      }
      if (now - last < EVERY_MS) return
      last = now
      ctx.clearRect(0, 0, PX, PX)
      for (const e of entries.values()) {
        if (!e.on) continue
        e.layer._frame(now)
        if (e.canvas.width) ctx.drawImage(e.canvas, 0, 0, PX, PX)
      }
      texture.needsUpdate = true
      earth.onChange()
    },

    /**
     * The curved screen's view while it is up: mercator center (x, y), width `span` and height as a share of it
     * (`tall`); null when it closes, and the picture goes back to the globe's view.
     */
    setWindow(v) {
      if (!v) {
        if (!screen) return
        screen = null; win.forSpan = 0
        for (const e of entries.values()) e.layer.setCount(COUNT)
        if (shown) aim(view())
        return
      }
      const first = !screen
      if (first || v.x !== screen.x || v.y !== screen.y || v.span !== screen.span) screenAt = performance.now()
      screen = { x: v.x, y: v.y, span: v.span, tall: v.tall }
      if (first && shown) aimScreen(screen)
    },
    get on() { return shown },
    get texture() { return texture },
    get window() { return { ...win } },
    dispose() {
      gone = true
      for (const e of entries.values()) e.layer.destroy()
      entries.clear()
      earth.setFlow(null)
      texture.dispose()
    },
  }
}
