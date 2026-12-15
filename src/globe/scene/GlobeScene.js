/**
 * The one scene every output draws: screen, headset and dome (docs/briefs/vr-dome-output-plan.md, section 12).
 *
 * It holds the Earth and the markers and knows nothing about cameras, renderers, controls or the page. An output
 * (../outputs/) owns those and calls:
 *
 *   setLayer(descriptor)            how to size and color markers
 *   setFeatures(features, opts)     the layer's contract features (already capped); new ids pulse in
 *   setClock({ t, windowMs, fade, pulseMs })   what moment the globe shows (see below)
 *   update(realSeconds)             once per frame, before rendering
 *   pick(ray, tolerance)            which marker a world-space ray points at
 *   select(id)                      ring the selected marker
 *   setInside(on)                   wrap the Earth around a viewer at its center (see setInside)
 *
 * Everything hangs off `globe`, a group of radius 1 at the origin, so an output can place and scale the whole
 * thing (arm's length in a headset, toward the front of a dome) without touching what is in it.
 *
 * Markers are one instanced mesh: one draw call. The per-marker buffers are made once at `max_features` and
 * reused on every refresh and every frame; nothing is allocated while it runs.
 *
 * The clock. A marker shows when its time is in (t - windowMs, t].
 *   fade 'age'    newest brightest, oldest dimmer but still there (the resting view)
 *   fade 'trail'  fades to nothing by the end of the window (playback and scrubbing)
 *   pulseMs       a marker younger than this, in data time, is drawn enlarged and settles (playback only)
 */
import * as THREE from 'three'
import { rampRgb } from '../contract/features.js'

const _zv = new THREE.Vector3()
const LIFT = 1.004            // markers sit just off the surface
const SIZE_MIN = 0.009        // marker radius at value_range[0], as a fraction of the globe's radius
const SIZE_MAX = 0.05         // marker radius at value_range[1]
const BORN_SECONDS = 2.4      // how long a quake that arrives on a live refresh pulses

/** Longitude and latitude in degrees → a point on the unit sphere, matching the Earth texture's mapping. */
export function lonLatToVec3(lon, lat, out = new THREE.Vector3()) {
  const la = (lat * Math.PI) / 180, lo = (lon * Math.PI) / 180
  return out.set(Math.cos(la) * Math.cos(lo), Math.sin(la), -Math.cos(la) * Math.sin(lo))
}

const MARKER_VERT = /* glsl */ `
  attribute vec3 aColor;
  attribute vec2 aState;      // x: opacity 0..1, y: size multiplier
  uniform float uSize;
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vUv = position.xy;
    vColor = aColor;
    vAlpha = aState.x;
    if (aState.x <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    vec3 p = vec3(position.xy * aState.y * uSize, 0.0);
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0);
  }
`
const MARKER_FRAG = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float r = length(vUv);
    if (r > 1.0) discard;
    float edge = 1.0 - smoothstep(0.9, 1.0, r);
    float rim = smoothstep(0.62, 0.86, r);              // a stronger outline, a lighter middle: overlaps stay readable
    gl_FragColor = vec4(vColor, vAlpha * edge * mix(0.55, 1.0, rim));
    #include <colorspace_fragment>
  }
`
const GLOW_VERT = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vView = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`
const GLOW_FRAG = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    float k = pow(1.0 - abs(dot(vNormal, vView)), 2.6);
    gl_FragColor = vec4(0.35, 0.6, 1.0, 1.0) * k * 0.55;
  }
`

export class GlobeScene {
  constructor() {
    this.scene = new THREE.Scene()
    this.scene.background = new THREE.Color(0x05070c)
    this.globe = new THREE.Group()
    this.scene.add(this.globe)

    this.earthMaterial = new THREE.MeshBasicMaterial({ color: 0x1b2638 })   // until the image arrives
    this.earth = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), this.earthMaterial)
    this.globe.add(this.earth)

    this.glow = new THREE.Mesh(new THREE.SphereGeometry(1.055, 64, 48),
      new THREE.ShaderMaterial({ vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG, side: THREE.BackSide, transparent: true,
        blending: THREE.AdditiveBlending, depthWrite: false }))
    this.globe.add(this.glow)

    this.ring = new THREE.Mesh(new THREE.RingGeometry(1.25, 1.5, 48),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide }))
    this.ring.visible = false
    this.ring.renderOrder = 3
    this.globe.add(this.ring)

    this.descriptor = null
    this.markers = null
    this.count = 0
    this.visibleCount = 0
    this.clock = { t: Date.now(), windowMs: 7 * 864e5, fade: 'age', pulseMs: 0 }
    this.selectedIndex = -1
    this.layerVisible = true
    this.tiles = null             // a tiled Earth (tiles/TileEarth.js), when one is switched on
    this.inside = false
    this.version = 0              // goes up whenever what is drawn changes for a reason other than the clock or the camera
    this._dirty = true
    this._bornUntil = 0
    this._real = 0
    this._m = new THREE.Matrix4()
    this._q = new THREE.Quaternion()
    this._v = new THREE.Vector3()
    this._s = new THREE.Vector3()
    this._z = new THREE.Vector3(0, 0, 1)
    this._inv = new THREE.Matrix4()
    this._ray = new THREE.Ray()
    this._sphere = new THREE.Sphere(new THREE.Vector3(), LIFT)
  }

  /** Give the globe a tiled Earth. `make(options)` builds it (see tiles/TileEarth.js); the plain Earth stays underneath. */
  enableTiles(make) {
    this.tiles = make({ globe: this.globe, onChange: () => { this.version++ } })
    this.tiles.setInside(this.inside)
    return this.tiles
  }

  /** Where the viewer is and looks this frame (world space), so a tiled Earth can choose its tiles. Outputs call this. */
  setViewer(eye, gaze, halfAngle, pxPerRad) {
    if (this.tiles) this.tiles.setViewer(eye, gaze, halfAngle, pxPerRad)
  }

  /**
   * Where the picture of the Earth actually is, as a fraction of the globe's radius. Seen from inside it is drawn a
   * little beyond radius 1 (level with the markers, or the plain Earth image just behind them). Anything that
   * measures how close a viewer is to the surface must use this: zoomed far in, that small difference is kilometres.
   */
  get surfaceRadius() { return this.inside ? (this.tiles ? LIFT : 1.012) : 1 }

  /**
   * The map zoom level a viewer is seeing, on the same scale as the websites' maps (Mapbox zoom: the level at which
   * one screen pixel covers this much ground at this latitude). `eye` and `dir` are in world space; `pxPerRad` is
   * how many pixels the view gives to one radian.
   */
  zoomLevel(eye, dir, pxPerRad) {
    const g = this.globe, r = Math.abs(g.scale.y) * this.surfaceRadius
    _zv.copy(eye).sub(g.position)
    const b = _zv.dot(dir), c = _zv.lengthSq() - r * r, disc = b * b - c
    let dist = Math.abs(_zv.length() - r), cosLat = 1
    if (disc >= 0) {
      const t = c > 0 ? -b - Math.sqrt(disc) : -b + Math.sqrt(disc)       // the near side from outside, the far wall from inside
      if (t > 0) {
        dist = t
        g.worldToLocal(_zv.copy(eye).addScaledVector(dir, t)).normalize()
        cosLat = Math.sqrt(Math.max(0.0025, 1 - _zv.y * _zv.y))
      }
    }
    return Math.log2((2 * Math.PI * cosLat * pxPerRad * r) / (512 * Math.max(1e-9, dist)))
  }

  /** The Earth image (an equirectangular photo, longitude -180 at the left edge). */
  setEarthTexture(texture) {
    texture.colorSpace = THREE.SRGBColorSpace
    this.earthMaterial.map = texture
    this.earthMaterial.color.set(0xffffff)
    this.earthMaterial.needsUpdate = true
    this.version++
  }

  /**
   * Inside view: the viewer stands at the center and the Earth is all around them. Seen from inside, a globe's
   * map is a mirror image (east on the left), so the whole globe is mirrored left to right, which makes it read
   * the right way round. The Earth's surface is drawn a little beyond the markers, since "in front of the
   * surface" now means toward the center.
   */
  setInside(on) {
    this.inside = !!on
    this.earthMaterial.side = on ? THREE.BackSide : THREE.FrontSide
    this.earthMaterial.needsUpdate = true
    this.earth.scale.setScalar(on ? 1.012 : 1)
    this.glow.visible = !on
    this.tiles?.setInside(on)
    this.resetTransform()
  }

  /** Put the globe back at the origin, unturned, at radius 1 (mirrored in the inside view). Outputs call this when they let go of it. */
  resetTransform() {
    this.globe.position.set(0, 0, 0)
    this.globe.quaternion.identity()
    this.globe.scale.set(this.inside ? -1 : 1, 1, 1)
  }

  setLayer(descriptor) {
    if (this.descriptor === descriptor) return
    this.descriptor = descriptor
    if (this.markers) { this.globe.remove(this.markers); this.markers.geometry.dispose(); this.markers.material.dispose() }
    const max = descriptor.max_features
    const geometry = new THREE.PlaneGeometry(2, 2)
    this.aColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3)
    this.aState = new THREE.InstancedBufferAttribute(new Float32Array(max * 2), 2)
    this.aState.setUsage(THREE.DynamicDrawUsage)
    geometry.setAttribute('aColor', this.aColor)
    geometry.setAttribute('aState', this.aState)
    this.uSize = { value: 1 }
    const material = new THREE.ShaderMaterial({ vertexShader: MARKER_VERT, fragmentShader: MARKER_FRAG, uniforms: { uSize: this.uSize },
      transparent: true, depthWrite: false, side: THREE.DoubleSide })
    this.markers = new THREE.InstancedMesh(geometry, material, max)
    this.markers.frustumCulled = false
    this.markers.renderOrder = 2
    this.markers.count = 0
    this.globe.add(this.markers)
    // per-marker facts the clock and the picker read (index = instance)
    this.times = new Float64Array(max)
    this.radii = new Float32Array(max)
    this.dirs = new Float32Array(max * 3)
    this.born = new Float32Array(max).fill(-1e9)
    this.features = []
    this.count = 0
    this.selectedIndex = -1
  }

  /**
   * Replace the markers. Largest values are drawn first, so a small marker is never hidden under a big one.
   * `announce`: ids not present before pulse in (a live refresh). Returns how many were new.
   */
  setFeatures(features, { announce = false } = {}) {
    const d = this.descriptor
    const [lo, hi] = d.value_range
    const before = announce ? new Set(this.features.map((f) => f.id)) : null
    const selectedId = this.selectedIndex >= 0 ? this.features[this.selectedIndex]?.id : null
    const list = features.slice(0, d.max_features).sort((a, b) => b.properties.value - a.properties.value)
    let fresh = 0
    const color = new THREE.Color()
    for (let i = 0; i < list.length; i++) {
      const f = list[i], [lon, lat] = f.geometry.coordinates, v = f.properties.value
      const k = Math.max(0, Math.min(1, (v - lo) / (hi - lo)))
      const radius = SIZE_MIN + (SIZE_MAX - SIZE_MIN) * k
      lonLatToVec3(lon, lat, this._v)
      this.dirs[i * 3] = this._v.x; this.dirs[i * 3 + 1] = this._v.y; this.dirs[i * 3 + 2] = this._v.z
      this._q.setFromUnitVectors(this._z, this._v)
      // larger markers sit a hair lower, so they also sort behind smaller ones at a grazing angle
      this._m.compose(this._v.clone().multiplyScalar(LIFT + (1 - k) * 0.0015), this._q, this._s.set(radius, radius, radius))
      this.markers.setMatrixAt(i, this._m)
      const [r, g, b] = rampRgb(d.color_ramp, v)
      color.setRGB(r, g, b, THREE.SRGBColorSpace)
      this.aColor.setXYZ(i, color.r, color.g, color.b)
      this.times[i] = Date.parse(f.properties.time)
      this.radii[i] = radius
      const isNew = before && !before.has(f.id)
      this.born[i] = isNew ? this._real : -1e9
      if (isNew) fresh++
    }
    this.features = list
    this.count = list.length
    this.markers.count = list.length
    this.markers.instanceMatrix.needsUpdate = true
    this.aColor.needsUpdate = true
    if (fresh) this._bornUntil = this._real + BORN_SECONDS
    this.selectedIndex = selectedId ? list.findIndex((f) => f.id === selectedId) : -1
    this._dirty = true
    this.version++
    return fresh
  }

  setClock(clock) {
    Object.assign(this.clock, clock)
    this._dirty = true
  }

  setLayerVisible(on) {
    this.layerVisible = on
    this._dirty = true
    this.version++
  }

  /** An output scales markers with its zoom, so they do not swell when the camera comes close. */
  setMarkerScale(k) {
    if (this.uSize) this.uSize.value = k
  }

  /** True while markers that arrived on a live refresh are still pulsing. */
  get animating() { return this._real < this._bornUntil }

  /** Ring a marker by feature id (null clears). */
  select(id) {
    this.selectedIndex = id == null ? -1 : this.features.findIndex((f) => f.id === id)
    if (id == null || this.selectedIndex >= 0) this.place = null
    this._dirty = true
    this.version++
  }

  /** Where a feature sits on the unit globe, in the globe's own space. */
  directionOf(id, out = new THREE.Vector3()) {
    if (this.place?.id === id) return lonLatToVec3(this.place.lon, this.place.lat, out)   // a reading at a place, not a marker
    const i = this.features.findIndex((f) => f.id === id)
    return i < 0 ? null : out.set(this.dirs[i * 3], this.dirs[i * 3 + 1], this.dirs[i * 3 + 2])
  }

  /** Call once per frame. Rewrites marker opacity and size only when the clock moved or a pulse is running. */
  update(realSeconds) {
    this._real = realSeconds
    if (this.tiles) this.tiles.update()
    if (!this.markers) return
    const pulsing = realSeconds < this._bornUntil
    if (!this._dirty && !pulsing) return
    this._dirty = false
    const { t, windowMs, fade, pulseMs } = this.clock
    const state = this.aState.array
    let shown = 0
    for (let i = 0; i < this.count; i++) {
      const age = t - this.times[i]
      let alpha = 0, size = 1
      if (this.layerVisible && age >= 0 && age < windowMs) {
        const u = age / windowMs
        alpha = fade === 'trail' ? Math.min(1, (1 - u) * 1.6) : 1 - 0.6 * u
        if (pulseMs > 0 && age < pulseMs) { const p = 1 - age / pulseMs; size = 1 + 1.8 * p * p }
        if (pulsing) {
          const b = realSeconds - this.born[i]
          if (b >= 0 && b < BORN_SECONDS) { const p = 1 - b / BORN_SECONDS; size *= 1 + 1.6 * p * Math.abs(Math.cos(b * 5)); alpha = 1 }
        }
        shown++
      }
      state[i * 2] = alpha
      state[i * 2 + 1] = size
    }
    this.aState.needsUpdate = true
    this.visibleCount = shown
    const s = this.selectedIndex
    if (s >= 0 && state[s * 2] > 0) {
      this._v.set(this.dirs[s * 3], this.dirs[s * 3 + 1], this.dirs[s * 3 + 2])
      this.ring.position.copy(this._v).multiplyScalar(LIFT + 0.002)
      this.ring.quaternion.setFromUnitVectors(this._z, this._v)
      const k = this.radii[s] * (this.uSize?.value || 1) * state[s * 2 + 1]
      this.ring.scale.set(k, k, k)
      this.ring.visible = true
    } else this.ring.visible = false
  }

  /**
   * The feature a world-space ray points at, or null. `tolerance` is the smallest hit radius to allow, in globe
   * radii (an output passes a few pixels' or a controller's worth), so small markers stay easy to hit.
   */
  /** Where on the Earth a world-space ray lands: { lon, lat } in degrees, or null when it misses. */
  placeAt(ray) {
    this.globe.updateWorldMatrix(true, false)
    this._ray.copy(ray).applyMatrix4(this._inv.copy(this.globe.matrixWorld).invert())
    this._ray.direction.normalize()
    // the ground itself, not the markers' height above it: zoomed right in, the eye sits at that height, and every
    // ray would meet it where the eye is
    const hit = this._ray.intersectSphere((this._ground ||= new THREE.Sphere(new THREE.Vector3(), 1)).set(this._ground.center, this.surfaceRadius || 1), this._v)
    if (!hit) return null
    hit.normalize()
    return { lon: (Math.atan2(-hit.z, hit.x) * 180) / Math.PI, lat: (Math.asin(Math.max(-1, Math.min(1, hit.y))) * 180) / Math.PI }
  }

  pick(ray, tolerance = 0) {
    if (!this.markers || !this.count) return null
    this.globe.updateWorldMatrix(true, false)
    this._ray.copy(ray).applyMatrix4(this._inv.copy(this.globe.matrixWorld).invert())
    this._ray.direction.normalize()
    const hit = this._ray.intersectSphere(this._sphere, this._v)
    if (!hit) return null
    hit.normalize()
    const state = this.aState.array, k = this.uSize.value
    let best = -1, bestScore = Infinity
    for (let i = 0; i < this.count; i++) {
      if (state[i * 2] <= 0) continue
      const dot = hit.x * this.dirs[i * 3] + hit.y * this.dirs[i * 3 + 1] + hit.z * this.dirs[i * 3 + 2]
      if (dot < 0.98) continue                         // more than about 11 degrees away
      const ang = Math.acos(Math.min(1, dot))
      const reach = Math.max(this.radii[i] * k * state[i * 2 + 1], tolerance)
      if (ang > reach) continue
      const score = ang / reach                        // nearest to its own center wins
      if (score < bestScore) { bestScore = score; best = i }
    }
    return best < 0 ? null : this.features[best]
  }

  dispose() {
    this.tiles?.dispose()
    this.earth.geometry.dispose(); this.earthMaterial.map?.dispose(); this.earthMaterial.dispose()
    this.glow.geometry.dispose(); this.glow.material.dispose()
    this.ring.geometry.dispose(); this.ring.material.dispose()
    if (this.markers) { this.markers.geometry.dispose(); this.markers.material.dispose() }
  }
}
