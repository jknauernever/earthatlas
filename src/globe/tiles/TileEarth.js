/**
 * A tiled Earth: the globe's surface as map tiles that sharpen as you get closer, in place of one stretched picture.
 *
 * The idea, which is what keeps a headset fast: every layer that lies on the surface (imagery, depth tiles, ship
 * tracks) is painted ONCE into each tile's own image when the tile loads. Drawing a frame is then a few dozen
 * textured patches, however many layers are on. Only a layer that changes every frame (a color wash over a data
 * grid) is sampled live, in the tile's shader.
 *
 *   const earth = new TileEarth({ globe, painters, onChange })
 *   earth.setViewer(eyeWorld, gazeWorld, halfAngle, pxPerRad)     each frame, from whichever output is drawing
 *   earth.update()                                                  each frame
 *   earth.setWash({ texture, lut, geo, size, opacity })             a live color wash (or null)
 *
 * Tiles are the usual Web Mercator z/x/y. Which ones are drawn is chosen from where the viewer is: a tile is split
 * into its four children while it would be stretched on screen, nearest and most central first, up to a budget.
 * A tile that has not loaded yet is covered by its nearest loaded ancestor. Tiles stop at 85.05° north and south;
 * the scene's ordinary Earth sphere shows through at the poles and while the first tiles load.
 *
 * A painter is `async (ctx, tile, size) => void`: it draws its layer for one tile into a 2D canvas, in order.
 */
import * as THREE from 'three'

const TILE_PX = 256
// On a sharp desktop display (two device pixels to a point) a tile holds 512 pixels, so a map tile is shown at the
// size its website shows it and its lines and lettering are as crisp. A headset keeps 256: it has less to spare.
export const TILE_TEX = typeof window !== 'undefined' && !/OculusBrowser|Quest|Pico|VisionOS|Vision Pro/i.test(navigator.userAgent || '') && (window.devicePixelRatio || 1) >= 1.5 ? 512 : 256
const MIN_Z = 2                    // 16 tiles: always loaded, the backdrop for everything finer
const SEGMENTS = 24
// Zoomed far in, the graphics card's numbers are too coarse to place a point on a planet-sized sphere: the picture
// would shimmer. So a tile at this level or finer is a small flat patch whose corners are measured from its own
// center, and the patch is placed at that center. The placing is done in full precision, relative to the eye.
// A tile this small is flat to well under one of its own pixels.
const FLAT_Z = 10
const INSIDE_RADIUS = 1.004         // seen from inside: level with the markers, which are drawn over the tiles
const HEADSET = /OculusBrowser|Quest|Pico/i.test(typeof navigator === 'undefined' ? '' : navigator.userAgent)

const VERT = /* glsl */ `
  uniform vec3 uTile;        // x, y, tiles across at this zoom
  uniform float uRadius;
  uniform float uFlat;       // 1 = a fine tile: a small patch placed at its own center (see FLAT_Z)
  uniform vec3 uSW; uniform vec3 uSE; uniform vec3 uNW; uniform vec3 uNE;   // its corners, measured from that center
  varying vec2 vUv;
  varying vec2 vLL;          // longitude, latitude in radians
  const float PI = 3.141592653589793;
  void main() {
    vUv = uv;
    vec2 m = (uTile.xy + vec2(uv.x, 1.0 - uv.y)) / uTile.z;
    float lon = m.x * 2.0 * PI - PI;
    float t = PI * (1.0 - 2.0 * m.y);
    float lat = atan(0.5 * (exp(t) - exp(-t)));
    vLL = vec2(lon, lat);
    vec3 p;
    if (uFlat > 0.5) p = mix(mix(uSW, uSE, uv.x), mix(uNW, uNE, uv.x), uv.y);
    else { float c = cos(lat); p = vec3(c * cos(lon), sin(lat), -c * sin(lon)); }
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p * uRadius, 1.0);
  }
`
const FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform sampler2D uGrid;   // r: value 0..1 times coverage, g: coverage (1 where there is data)
  uniform sampler2D uLut;
  uniform float uWash;       // the wash's opacity; 0 = no wash
  uniform vec4 uGridGeo;     // lon0, dLon, lat0, dLat in degrees
  uniform vec2 uGridSize;    // columns, rows
  uniform sampler2D uOver;   // a whole-world web-mercator picture laid over the tiles (a layer at one moment in time)
  uniform float uOverOn;
  uniform float uOverStep;   // half a cell of that picture
  uniform sampler2D uFlow;   // the same kind of picture for moving streaks (wind, currents), on top of it
  uniform float uFlowOn;
  uniform vec3 uFlowRect;    // the part of the world that picture covers, in web-mercator units: left, top, width (it is square)
  varying vec2 vUv;
  varying vec2 vLL;
  void main() {
    vec3 color = texture2D(uMap, vUv).rgb;
    if (uWash > 0.0) {
      vec2 deg = vLL * 57.29577951308232;
      float col = mod(deg.x - uGridGeo.x, 360.0) / uGridGeo.y;
      float row = (deg.y - uGridGeo.z) / uGridGeo.w;
      if (row > -0.5 && row < uGridSize.y - 0.5) {
        vec2 g = texture2D(uGrid, vec2((col + 0.5) / uGridSize.x, (row + 0.5) / uGridSize.y)).rg;
        if (g.g > 0.02) {
          vec3 wash = texture2D(uLut, vec2(clamp(g.r / g.g, 0.0, 1.0), 0.5)).rgb;
          color = mix(color, wash, uWash * smoothstep(0.25, 0.6, g.g));
        }
      }
    }
    if (uOverOn > 0.5 && abs(vLL.y) < 1.4844) {
      float my = 0.5 + log(tan(0.7853981634 + vLL.y * 0.5)) / 6.283185307;
      // Four readings half a cell apart, averaged: the picture is about a third of a degree to the cell, and a
      // single reading shows its water-only edge as stair steps along every coast once you are close.
      vec2 ouv = vec2(vLL.x / 6.283185307 + 0.5, my);
      vec4 over = vec4(0.0);
      for (int k = 0; k < 4; k++) {
        vec4 o = texture2D(uOver, ouv + vec2(k < 2 ? -uOverStep : uOverStep, (k == 0 || k == 2) ? -uOverStep : uOverStep));
        over += vec4(o.rgb * o.a, o.a);
      }
      over *= 0.25;
      color = mix(color, over.rgb / max(over.a, 0.001), over.a);
    }
    if (uFlowOn > 0.5 && abs(vLL.y) < 1.4844) {
      float fx = fract(vLL.x / 6.283185307 + 0.5 - uFlowRect.x) / uFlowRect.z;
      float fy = (0.5 - log(tan(0.7853981634 + vLL.y * 0.5)) / 6.283185307 - uFlowRect.y) / uFlowRect.z;
      if (fx <= 1.0 && fy >= 0.0 && fy <= 1.0) {
        // The picture is premultiplied (so blending between a streak and the empty pixel beside it does not
        // darken its edge) and holds sRGB values. The faint residue a fading trail never quite loses is cut.
        vec4 flow = texture2D(uFlow, vec2(fx, 1.0 - fy));
        float a = max(0.0, flow.a - 0.07) / 0.93;
        vec2 e = min(vec2(fx, fy), 1.0 - vec2(fx, fy));
        float edge = uFlowRect.z > 0.999 ? 1.0 : smoothstep(0.0, 0.05, min(e.x, e.y));
        color = mix(color, pow(flow.rgb / max(flow.a, 0.004), vec3(2.2)), a * edge);
      }
    }
    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
  }
`

const ZERO = new THREE.Vector3()
const latOf = (y, n) => Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n)))
const unit = (lon, lat, out) => out.set(Math.cos(lat) * Math.cos(lon), Math.sin(lat), -Math.cos(lat) * Math.sin(lon))

class Tile {
  constructor(z, x, y, parent) {
    this.z = z; this.x = x; this.y = y; this.parent = parent
    this.key = `${z}/${x}/${y}`
    const n = 2 ** z
    const lon0 = (x / n) * 2 * Math.PI - Math.PI, lon1 = ((x + 1) / n) * 2 * Math.PI - Math.PI
    const latN = latOf(y, n), latS = latOf(y + 1, n), latC = latOf(y + 0.5, n)
    this.center = unit((lon0 + lon1) / 2, latC, new THREE.Vector3())
    if (z >= FLAT_Z) this.corners = [[lon0, latS], [lon1, latS], [lon0, latN], [lon1, latN]].map(([lo, la]) => unit(lo, la, new THREE.Vector3()).sub(this.center))
    const c = new THREE.Vector3()
    let rho = 0
    for (const [lo, la] of [[lon0, latN], [lon1, latN], [lon0, latS], [lon1, latS]]) rho = Math.max(rho, this.center.angleTo(unit(lo, la, c)))
    this.rho = rho                                        // the angle from the center to the farthest corner
    this.reach = 2 * Math.sin(rho / 2)                    // the same, as a straight-line distance on the unit globe
    this.size = Math.max((lon1 - lon0) * Math.cos(latC), latN - latS)   // across, in radians of arc
    this.status = 'new'                                   // new → loading → painted → ready (or error)
    this.children = null
    this.canvas = null; this.mesh = null; this.used = 0; this.px = 0; this.seen = false; this.score = 0
  }
}

export class TileEarth {
  constructor({ globe, painters = [], onChange, maxZoom = 10, budget } = {}) {
    this.holdUntil = 0                                     // no new tiles are fetched before this time (see hold)
    this.describe = null                                   // extra words for statusText (a painter's own state)
    this.onFrame = null                                    // called once a frame (a painter that needs driving)
    this.globe = globe
    this.painters = painters
    this.onChange = onChange || (() => {})
    this.maxZoom = maxZoom
    this.budget = budget || (HEADSET ? 110 : TILE_TEX > TILE_PX ? 160 : 280)         // the most leaf tiles chosen at once
    // How far a tile's pixels may be stretched on screen before it is split. 1: never, so a map's lines are never
    // drawn fatter or softer than on its website. A headset session allows more, to keep its frame rate.
    this.stretch = HEADSET ? 2.2 : 1
    this.stretchVR = this.stretch                          // a flat page, also in a headset's browser, sets 1 (outputs/screen.js)
    this.group = new THREE.Group()
    globe.add(this.group)
    this.inside = false
    this.plane = new THREE.PlaneGeometry(1, 1, SEGMENTS, SEGMENTS)
    const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1)
    blank.needsUpdate = true
    this.blank = blank
    this.shared = {
      uRadius: { value: 1 }, uGrid: { value: blank }, uLut: { value: blank }, uWash: { value: 0 }, uOver: { value: blank }, uOverOn: { value: 0 }, uOverStep: { value: 0.5 / 1024 }, uFlow: { value: blank }, uFlowOn: { value: 0 }, uFlowRect: { value: new THREE.Vector3(0, 0, 1) },
      uGridGeo: { value: new THREE.Vector4(0, 1, 0, 1) }, uGridSize: { value: new THREE.Vector2(1, 1) },
    }
    this.tiles = new Map()
    this.roots = []
    const n = 2 ** MIN_Z
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) this.roots.push(this._tile(MIN_Z, x, y, null))
    this.eye = new THREE.Vector3(0, 0, 4); this.gaze = new THREE.Vector3(0, 0, -1)
    this.hasGaze = false; this.halfAngle = Math.PI; this.pxPerRad = 800
    this._a = new THREE.Vector3(); this._b = new THREE.Vector3()
    this.loading = 0; this.painted = []; this.tick = 0; this.lastSelect = -1e9
    this.leaves = []; this.show = new Set()
    this.stats = { drawn: 0, leaves: 0, ready: 0, loading: 0, deepest: MIN_Z }
    this.disposed = false
  }

  _tile(z, x, y, parent) {
    const key = `${z}/${x}/${y}`
    let t = this.tiles.get(key)
    if (!t) { t = new Tile(z, x, y, parent); this.tiles.set(key, t) }
    return t
  }
  _children(t) {
    if (!t.children) {
      const z = t.z + 1, x = t.x * 2, y = t.y * 2
      t.children = [this._tile(z, x, y, t), this._tile(z, x + 1, y, t), this._tile(z, x, y + 1, t), this._tile(z, x + 1, y + 1, t)]
    }
    return t.children
  }

  /** Inside view: the surface is seen from within, and drawn just beyond the markers. */
  setInside(on) {
    this.inside = !!on
    this.shared.uRadius.value = on ? INSIDE_RADIUS : 1
    for (const t of this.tiles.values()) if (t.mesh) { if (t.corners) t.mesh.position.copy(t.center).multiplyScalar(this.shared.uRadius.value); t.mesh.material.side = on ? THREE.BackSide : THREE.FrontSide; t.mesh.material.needsUpdate = true }
  }

  /** Where the viewer is and looks, in world space. `gaze` null = looks every way. `pxPerRad`: screen pixels per radian of view. */
  setViewer(eye, gaze, halfAngle, pxPerRad) {
    this.globe.updateMatrixWorld()
    this.globe.worldToLocal(this.eye.copy(eye)).divideScalar(this.shared.uRadius.value)   // measured against where the tiles are drawn
    this.hasGaze = !!gaze
    if (gaze) { this.globe.worldToLocal(this.gaze.copy(eye).add(gaze)).divideScalar(this.shared.uRadius.value).sub(this.eye).normalize() }
    this.halfAngle = halfAngle; this.pxPerRad = pxPerRad
  }

  /** The view is still moving (zooming, being dragged): fetch nothing new for `ms`, so tiles are not loaded for places passed through. */
  hold(ms = 300) { this.holdUntil = performance.now() + ms }

  /** A live color wash over a data grid, or null to turn it off. */
  setWash(wash) {
    const s = this.shared
    if (!wash) { s.uWash.value = 0; this.onChange(); return }
    s.uGrid.value = wash.texture; s.uLut.value = wash.lut; s.uWash.value = wash.opacity
    s.uGridGeo.value.set(wash.geo.lon0, wash.geo.dLon, wash.geo.lat0, wash.geo.dLat)
    s.uGridSize.value.set(wash.geo.nLon, wash.geo.nLat)
    this.onChange()
  }

  /** A whole-world web-mercator picture (north at the top) laid over every tile, or null. */
  setOverlay(texture) {
    this.shared.uOver.value = texture || this.blank
    this.shared.uOverOn.value = texture ? 1 : 0
    this.shared.uOverStep.value = 0.5 / (texture?.image?.width || 1024)
    this.onChange()
  }

  /** A second whole-world picture for moving streaks (flowLayers.js), drawn over the first, or null. */
  setFlow(texture) {
    this.shared.uFlow.value = texture || this.blank
    this.shared.uFlowOn.value = texture ? 1 : 0
    this.onChange()
  }

  /** Paint every tile again (a painted layer was turned on or off). */
  setPainters(painters) {
    this.painters = painters
    for (const t of this.tiles.values()) { this._drop(t); t.status = 'new' }
    this.painted.length = 0
    this.onChange()
  }

  _visible(t) {
    const eye = this.eye, r = eye.length()
    if (r > 1.0005) {                                      // from outside: nothing past the horizon
      const horizon = Math.acos(Math.min(1, 1 / r))
      if (t.center.angleTo(this._a.copy(eye).divideScalar(r)) > horizon + t.rho) return false
    }
    if (this.hasGaze) {
      const v = this._a.copy(t.center).sub(eye), d = v.length()
      if (d > 1e-5 && v.angleTo(this.gaze) > this.halfAngle + Math.atan2(t.reach, d)) return false
    }
    return true
  }
  /**
   * How many screen pixels a tile spans. Measured to the nearest part of the tile, not its center: zoomed in until
   * the eye is almost on a tile, the center is many times farther off than the surface in front of you, and
   * measuring to it left that tile several times too coarse (the dome's close zoom never sharpened).
   */
  _px(t) {
    const d = this._a.copy(t.center).sub(this.eye).length()
    const near = Math.max(Math.abs(1 - this.eye.length()), d - t.reach * 0.7, 1e-10)
    return (t.size / near) * this.pxPerRad
  }

  _select() {
    const leaves = this.leaves
    leaves.length = 0
    // The budget is for tiles in view: one out of view is never fetched or drawn, so it costs nothing. (Counting
    // them stopped the zoom about six levels short, since every split leaves siblings behind out of view.)
    let seen = 0
    for (const t of this.roots) { t.seen = this._visible(t); t.px = t.seen ? this._px(t) : 0; leaves.push(t); if (t.seen) seen++ }
    const limit = TILE_TEX * this.stretch
    for (;;) {
      if (seen + 3 > this.budget || leaves.length > this.budget * 6) break
      let pick = -1, most = limit
      for (let i = 0; i < leaves.length; i++) { const t = leaves[i]; if (t.seen && t.z < this.maxZoom && t.px > most) { most = t.px; pick = i } }
      if (pick < 0) break
      const kids = this._children(leaves[pick])
      leaves[pick] = kids[0]
      leaves.push(kids[1], kids[2], kids[3])
      seen--
      for (const k of kids) { k.seen = this._visible(k); k.px = k.seen ? this._px(k) : 0; if (k.seen) seen++ }
    }
    // what to draw: each leaf, or its nearest loaded ancestor while it loads
    const show = this.show
    show.clear()
    let deepest = MIN_Z
    const wanted = []
    for (const leaf of leaves) {
      if (leaf.status === 'new' && (leaf.seen || leaf.z === MIN_Z)) wanted.push(leaf)
      let t = leaf
      while (t && t.status !== 'ready') t = t.parent
      if (t) { show.add(t); t.used = this.tick; if (t.z > deepest) deepest = t.z }
      leaf.used = this.tick
    }
    // nearest the middle of the view first
    for (const t of wanted) t.score = t.z === MIN_Z ? -1 : this.hasGaze ? this._a.copy(t.center).sub(this.eye).angleTo(this.gaze) : this._a.copy(t.center).sub(this.eye).length()
    wanted.sort((a, b) => a.score - b.score)
    const held = performance.now() < this.holdUntil
    for (const t of wanted) { if (this.loading >= 6) break; if (held && t.z > MIN_Z) continue; this._load(t) }
    let ready = 0
    for (const t of this.tiles.values()) {
      if (t.status === 'ready') { ready++; t.mesh.visible = show.has(t) }
    }
    // forget tiles that have not been needed for a while
    const cap = this.budget * 2
    if (ready > cap) {
      const old = []
      for (const t of this.tiles.values()) if (t.status === 'ready' && t.z > MIN_Z && t.used < this.tick - 8) old.push(t)
      old.sort((a, b) => a.used - b.used)
      for (let i = 0; i < old.length && ready > cap; i++, ready--) { this._drop(old[i]); old[i].status = 'new' }
    }
    const s = this.stats
    s.drawn = show.size; s.leaves = leaves.length; s.ready = ready; s.loading = this.loading; s.deepest = deepest
  }

  async _load(t) {
    t.status = 'loading'
    this.loading++
    const painters = this.painters
    try {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = TILE_TEX
      const ctx = canvas.getContext('2d')
      for (const paint of painters) await paint(ctx, t, TILE_TEX)
      if (this.disposed || painters !== this.painters) return          // the layers changed while this was loading
      t.canvas = canvas; t.status = 'painted'
      this.painted.push(t)
    } catch {
      t.status = 'error'
      setTimeout(() => { if (t.status === 'error') t.status = 'new' }, 4000)   // try again later
    } finally {
      this.loading--
    }
  }

  /** A painted tile becomes a textured patch. One or two a frame, so a headset frame never waits on a burst of uploads. */
  _adopt(t) {
    const texture = new THREE.CanvasTexture(t.canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = HEADSET ? 2 : 4
    const material = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, depthTest: false, depthWrite: false,
      side: this.inside ? THREE.BackSide : THREE.FrontSide,
      uniforms: { uTile: { value: new THREE.Vector3(t.x, t.y, 2 ** t.z) }, uMap: { value: texture }, uFlat: { value: t.corners ? 1 : 0 },
        uSW: { value: t.corners?.[0] || ZERO }, uSE: { value: t.corners?.[1] || ZERO }, uNW: { value: t.corners?.[2] || ZERO }, uNE: { value: t.corners?.[3] || ZERO }, ...this.shared } })
    // its own small geometry, so each patch carries its real bounds and is culled per camera (a dome draws six views)
    const geometry = this.plane.clone()
    geometry.boundingSphere = t.corners ? new THREE.Sphere(new THREE.Vector3(), t.reach * 1.05) : new THREE.Sphere(t.center.clone(), t.reach * 1.02 + 0.02)
    const mesh = new THREE.Mesh(geometry, material)
    if (t.corners) mesh.position.copy(t.center).multiplyScalar(this.shared.uRadius.value)
    mesh.renderOrder = 0.5 + t.z * 0.01                    // finer tiles over coarser ones; all under the markers
    mesh.visible = false
    this.group.add(mesh)
    t.mesh = mesh; t.texture = texture; t.status = 'ready'
  }
  _drop(t) {
    if (t.mesh) { this.group.remove(t.mesh); t.mesh.geometry.dispose(); t.mesh.material.dispose(); t.texture.dispose() }
    t.mesh = null; t.texture = null; t.canvas = null
  }

  /** One line on what the tiles are doing, for a headset panel. */
  get statusText() {
    const s = this.stats
    let failed = 0
    for (const t of this.tiles.values()) if (t.status === 'error') failed++
    return `Tiles: ${s.drawn} shown, level ${s.deepest}, ${s.loading} loading${failed ? `, ${failed} failed` : ''}${this.describe ? ` · ${this.describe()}` : ''}`
  }

  /** Once a frame. */
  update() {
    this.onFrame?.()
    let changed = false
    for (let i = 0; i < (HEADSET ? 1 : 3) && this.painted.length; i++) { this._adopt(this.painted.shift()); changed = true }
    const now = performance.now()
    if (changed || now - this.lastSelect > 200) { this.lastSelect = now; this.tick++; this._select() }
    if (changed) this.onChange()
  }

  dispose() {
    this.disposed = true
    for (const t of this.tiles.values()) this._drop(t)
    this.tiles.clear()
    this.globe.remove(this.group)
    this.plane.dispose(); this.blank.dispose()
  }
}
