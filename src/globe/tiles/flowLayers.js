/**
 * Wind and ocean currents on the globe, drawn by /inmotion's own particle drawer (src/systems/windParticles.js,
 * ParticleLayer): the same fields, colors, speeds and fading streaks. Nothing here is a second implementation.
 *
 * On /inmotion that drawer paints a flat canvas laid over the screen and asks the map where places fall on it.
 * A globe you stand inside has no such screen, so here it paints a picture of the whole world instead (a square
 * web-mercator canvas, north at the top), through a stand-in "map" that answers its questions for that picture.
 * The picture is laid over the tiles each frame (TileEarth.setFlow), so it shows on the globe, inside the Earth
 * and on the dome.
 *
 * Limits: one picture for the whole world, so streaks go soft when you zoom far in, and the curved screen (the
 * close-in stage) does not show them yet. /inmotion rebuilds its picture for each view; that is the next step.
 */
import * as THREE from 'three'

const HEADSET = /OculusBrowser|Quest|Pico/i.test(typeof navigator === 'undefined' ? '' : navigator.userAgent)
const PX = HEADSET ? 1024 : 2048            // the world picture's size in pixels
const COUNT = HEADSET ? 2600 : 6000         // particles, for the whole world (/inmotion: 3,500 for one view)
const EVERY_MS = HEADSET ? 33 : 15          // copy the picture to the graphics card at most this often
const LAT_MAX = 85.0511

const mercY = (lat) => (1 - Math.log(Math.tan(Math.PI / 4 + (Math.max(-LAT_MAX, Math.min(LAT_MAX, lat)) * Math.PI) / 360)) / Math.PI) / 2
const latOf = (y) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI

/** What ParticleLayer asks of a map, answered for a picture of the whole world `css` pixels across. */
function worldMap(css) {
  const zoom = Math.log2(css / 512)
  const lng = (ll) => (Array.isArray(ll) ? ll[0] : ll.lng), lat = (ll) => (Array.isArray(ll) ? ll[1] : ll.lat)
  return {
    on() {}, off() {},
    getZoom: () => zoom,
    getCenter: () => ({ lng: NaN, lat: NaN }),             // no globe geometry: this picture is flat
    project: (ll) => ({ x: ((lng(ll) + 180) / 360) * css, y: mercY(lat(ll)) * css }),
    unproject: ([x, y]) => ({ lng: (x / css) * 360 - 180, lat: latOf(y / css) }),
  }
}

export function createFlowLayers({ earth }) {
  const entries = new Map()       // layer id → { def, layer, canvas, on }
  let lib = null, gone = false, last = 0, shown = false
  const out = document.createElement('canvas'); out.width = out.height = PX
  const ctx = out.getContext('2d')
  const texture = new THREE.CanvasTexture(out)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.wrapS = THREE.RepeatWrapping
  texture.minFilter = texture.magFilter = THREE.LinearFilter
  texture.generateMipmaps = false

  const load = () => (lib ||= Promise.all([import('../../systems/windParticles.js'), import('../../systems/windField.js'), import('../../systems/landMask.js')])
    .then(([particles, wind, land]) => {
      // The one change from /inmotion: its shoreline mask reads the basemap's water shapes off the screen. Here
      // the mask comes from the same land bitmask /inmotion uses on its globe, sampled across the world picture.
      class WorldParticles extends particles.ParticleLayer {
        _buildMask() {
          if (this._maskKind !== 'water') return null
          const bits = land.getLandMaskSync()
          if (!bits) { land.loadLandMask().then(() => { if (!this._destroyed) this._mask = this._buildMask() }).catch(() => {}); return null }
          const n = 720, small = document.createElement('canvas'); small.width = small.height = n
          const sctx = small.getContext('2d'), img = sctx.createImageData(n, n)
          for (let y = 0; y < n; y++) {
            const la = latOf((y + 0.5) / n)
            for (let x = 0; x < n; x++) img.data[(y * n + x) * 4 + 3] = land.isLand(bits, ((x + 0.5) / n) * 360 - 180, la) ? 0 : 255
          }
          sctx.putImageData(img, 0, 0)
          const mask = document.createElement('canvas'); mask.width = this.canvas.width; mask.height = this.canvas.height
          const mctx = mask.getContext('2d'); mctx.imageSmoothingEnabled = true
          mctx.drawImage(small, 0, 0, mask.width, mask.height)
          return mask
        }
      }
      return { WorldParticles, loadGridField: wind.loadGridField }
    }))

  function sync() {
    const any = [...entries.values()].some((e) => e.on)
    if (any === shown) return
    shown = any
    if (!any) { ctx.clearRect(0, 0, PX, PX); texture.needsUpdate = true }
    earth.setFlow(any ? texture : null)
  }

  return {
    /** Switch a /inmotion vector layer (wind, currents) on or off. Resolves when its field is loaded and moving. */
    async setLayer(def, on) {
      let e = entries.get(def.id)
      if (!e && on) {
        const { WorldParticles, loadGridField } = await load()
        const field = await loadGridField(def.dataset, def.expectKind)
        if (gone) return
        const dpr = Math.min(2, window.devicePixelRatio || 1), css = Math.round(PX / dpr)
        const canvas = document.createElement('canvas')
        Object.defineProperty(canvas, 'clientWidth', { value: css })      // never in the page, so it has no layout size
        Object.defineProperty(canvas, 'clientHeight', { value: css })
        const layer = new WorldParticles(worldMap(css), canvas, field, { count: COUNT, colorStops: def.stops, ...def.vector })
        entries.set(def.id, e = { def, layer, canvas, on: false })
      }
      if (!e) return
      e.on = on
      e.layer.setVisible(on)
      sync()
    },

    /** Once a frame. In a headset the page's own animation clock is stopped, so the particles are stepped here. */
    pump() {
      if (!shown) return
      const now = performance.now()
      if (now - last < EVERY_MS) return
      last = now
      ctx.clearRect(0, 0, PX, PX)
      for (const e of entries.values()) {
        if (!e.on) continue
        if (now - (e.layer._lastT || 0) > 24) e.layer._frame(now)
        if (e.canvas.width) ctx.drawImage(e.canvas, 0, 0, PX, PX)
      }
      texture.needsUpdate = true
      earth.onChange()
    },

    dispose() {
      gone = true
      for (const e of entries.values()) e.layer.destroy()
      entries.clear()
      earth.setFlow(null)
      texture.dispose()
    },
  }
}
