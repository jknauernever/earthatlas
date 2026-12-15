/**
 * /inmotion's point layers on the globe: active fires and storms.
 *
 * On /inmotion these are painted on a flat canvas over the screen. Here each is one instanced mesh on the globe
 * (one draw call, like the earthquake markers in scene/GlobeScene.js), so it shows on the globe, inside the Earth
 * and on the dome. The data, colors and sizes are /inmotion's own: each layer's loader and style in
 * src/systems/layerDefs.js, and the storm stage colors in src/systems/stormsOverlay.js.
 *
 * The curved screen shows the same points as circles on the map it borrows (proofLayers.js, addPoints).
 *
 * Not carried over yet: the pulse, selection, the storms' wind fields and forecast cones, named-fire flames.
 */
import * as THREE from 'three'
import { lonLatToVec3 } from '../scene/GlobeScene.js'

const HEADSET = /OculusBrowser|Quest|Pico/i.test(typeof navigator === 'undefined' ? '' : navigator.userAgent)
const LIFT = 1.0045                 // just above the earthquake markers' surface
const GLOBE_PX = 420                // /inmotion sizes these in screen pixels; this many pixels = one globe radius

const VERT = /* glsl */ `
  attribute vec3 aColor;
  attribute float aAlpha;
  uniform float uSize;
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vUv = position.xy;
    vColor = aColor;
    vAlpha = aAlpha;
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position.xy * uSize, 0.0, 1.0);
  }
`
const FRAG = /* glsl */ `
  uniform float uGlow;        // 1: a soft glow (fires); 0: a disc with a rim (storms)
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float r = length(vUv);
    if (r > 1.0) discard;
    float glow = pow(1.0 - r, 1.6);
    float disc = (1.0 - smoothstep(0.9, 1.0, r)) * mix(0.55, 1.0, smoothstep(0.62, 0.86, r));
    gl_FragColor = vec4(vColor, vAlpha * mix(disc, glow, uGlow));
    #include <colorspace_fragment>
  }
`

/** items: [{ lon, lat, radius (globe radii), color (css), alpha }] → one instanced mesh. */
function build(items, glow) {
  const n = items.length
  const geometry = new THREE.PlaneGeometry(2, 2)
  const aColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3)
  const aAlpha = new THREE.InstancedBufferAttribute(new Float32Array(n), 1)
  geometry.setAttribute('aColor', aColor); geometry.setAttribute('aAlpha', aAlpha)
  const uSize = { value: 1 }
  const material = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { uSize, uGlow: { value: glow ? 1 : 0 } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide })
  const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, n))
  mesh.count = n
  mesh.frustumCulled = false
  mesh.renderOrder = glow ? 1.5 : 1.8                 // under the earthquake markers (2)
  const v = new THREE.Vector3(), q = new THREE.Quaternion(), z = new THREE.Vector3(0, 0, 1), s = new THREE.Vector3(), m = new THREE.Matrix4(), c = new THREE.Color()
  items.forEach((it, i) => {
    lonLatToVec3(it.lon, it.lat, v)
    q.setFromUnitVectors(z, v)
    m.compose(v.clone().multiplyScalar(LIFT), q, s.set(it.radius, it.radius, it.radius))
    mesh.setMatrixAt(i, m)
    c.setStyle(it.color, THREE.SRGBColorSpace)
    aColor.setXYZ(i, c.r, c.g, c.b)
    aAlpha.setX(i, it.alpha)
  })
  mesh.instanceMatrix.needsUpdate = true
  return { mesh, uSize }
}

const rgb = (css) => css.replace(/rgba\(([^,]+),([^,]+),([^,]+),[^)]+\)/, 'rgb($1,$2,$3)')   // a color without its alpha

/** Active fires: /inmotion's clusters, strongest first, sized and lit by radiative power as its `ping` style says. */
async function fires(def, given = null, maxRender = null) {
  const events = given || (await def.load()).events
  const p = def.ping, cap = HEADSET ? 2200 : (maxRender ?? p.maxRender)
  return {
    glow: true,
    items: [...events].sort((a, b) => (b.frps || b.frp || 0) - (a.frps || a.frp || 0)).slice(0, cap).map((e) => {
      // /inmotion's rule (eventPings.js): a glow may not outgrow its cluster's footprint on the ground, except
      // by the share its intensity earns (sizeFloor), so belts of weak fires do not smear into a wall.
      const full = p.maxR(e) / GLOBE_PX
      const footprint = e.km ? ((e.km / 111) * Math.PI / 180) * 0.65 : Infinity
      const radius = Math.min(full, Math.max(2.5 / GLOBE_PX, footprint, full * (p.sizeFloor ? p.sizeFloor(e) : 0)))
      return { lon: e.lng, lat: e.lat, px: p.maxR(e), radius, color: rgb(p.hot(e) ? p.glowColorHot : p.glowColor), alpha: p.baseAlpha(e) }
    }),
  }
}

/** Storms: each cyclone now (a ringed disc in its stage color), the fixes behind it and the forecast points ahead. */
async function storms(def) {
  const [{ events }, { stageColor }] = await Promise.all([def.load(), import('../../systems/stormsOverlay.js')])
  const items = []
  for (const s of events) {
    for (const f of s.past || []) if (Number.isFinite(f.lat) && Number.isFinite(f.lng)) items.push({ lon: f.lng, lat: f.lat, px: 3, radius: 0.006, color: stageColor(f.type ?? s.type, f.cat ?? 0), alpha: 0.6 })
    for (const f of s.forecast || []) if (f.tau > 0 && Number.isFinite(f.lat) && Number.isFinite(f.lng)) items.push({ lon: f.lng, lat: f.lat, px: 4.5, radius: 0.009, color: stageColor(f.type ?? s.type, f.cat ?? 0), alpha: 0.85 })
    if (Number.isFinite(s.lat) && Number.isFinite(s.lng)) items.push({ lon: s.lng, lat: s.lat, px: 13, radius: 0.032, color: stageColor(s.type, s.cat ?? 0), alpha: 1 })
  }
  return { glow: false, items }
}

const BUILDERS = { hotspots: fires, storms }
export const POINT_LAYER_IDS = Object.keys(BUILDERS)

export function createPointLayers({ scene, mapbox, earth = null, zoomNow = () => 0 }) {
  const entries = new Map()       // layer id → { mesh, uSize, on }
  let gone = false

  // ─── Finer data as you zoom in (/inmotion's `variants`: fires go from 0.5 degree clusters to 0.25 past zoom
  // 4.5 and about 5 km past 6.5, so a fire resolves into its shape). /inmotion draws the strongest in view;
  // on a globe that is the strongest around the place you are looking at, rebuilt as the view moves on.
  const NEAR = [Math.PI, 0.45, 0.2]                       // how far round from the gaze point each step reaches (radians)
  const _eye = new THREE.Vector3(), _at = new THREE.Vector3(), _v = new THREE.Vector3()
  function gazePoint(out) {
    if (!earth?.eye) return false
    _eye.copy(earth.eye)
    const r = _eye.length()
    if (!earth.hasGaze) { if (r <= 1) return false; out.copy(_eye).normalize(); return true }
    const g = earth.gaze, b = _eye.dot(g), disc = b * b - (r * r - 1)
    if (disc < 0) return false
    const t = r > 1 ? -b - Math.sqrt(disc) : -b + Math.sqrt(disc)
    if (!(t > 0)) return false
    out.copy(_eye).addScaledVector(g, t).normalize()
    return true
  }
  const pointsJson = (made) => ({
    type: 'FeatureCollection',
    features: made.items.map((it) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [it.lon, it.lat] }, properties: { r: it.px, c: it.color, a: it.alpha } })),
  })
  async function useVariant(e, idx) {
    const v = e.def.variants[idx], reach = NEAR[Math.min(idx, NEAR.length - 1)]
    let events = e.loaded.get(idx)
    const here = idx > 0 && gazePoint(_at)
    if (here) {
      const cos = Math.cos(reach)
      events = events.filter((ev) => lonLatToVec3(ev.lng, ev.lat, _v).dot(_at) >= cos)
    }
    const made = await fires(e.def, events, v.maxRender)
    if (gone) return
    const next = build(made.items, made.glow)
    next.mesh.visible = e.on
    scene.globe.remove(e.mesh); e.mesh.geometry.dispose(); e.mesh.material.dispose()
    e.mesh = next.mesh; e.uSize = next.uSize; e.count = made.items.length
    scene.globe.add(e.mesh)
    e.active = idx; e.builtAt = here ? _at.clone() : null; e.reach = reach
    mapbox?.setPoints?.(e.id, pointsJson(made))
    scene.version++
  }
  function stepVariants(e) {
    if (!e.def?.variants || !e.on || e.busy) return
    const zoom = zoomNow(), vs = e.def.variants
    let want = 0
    for (let i = 0; i < vs.length; i++) if (zoom >= vs[i].minZoom) want = i
    if (want > 0 && !e.loaded.has(want) && !e.loading.has(want)) {
      e.loading.add(want)
      e.def.loadVariant(vs[want].dataset).then((p) => { e.loaded.set(want, p.events) }).catch(() => { /* stay on a coarser step */ })
    }
    let use = 0
    for (let i = want; i >= 0; i--) if (e.loaded.has(i)) { use = i; break }
    const moved = use > 0 && e.active === use && e.builtAt && gazePoint(_at) && _at.angleTo(e.builtAt) > e.reach / 3
    if (use === e.active && !moved) return
    e.busy = true
    useVariant(e, use).catch(() => {}).then(() => { e.busy = false })
  }
  return {
    /** Switch a point layer on or off. Resolves when its data is on the globe. */
    async setLayer(layer, on) {
      let e = entries.get(layer.id)
      if (!e && on) {
        const made = await BUILDERS[layer.id](layer.def)
        if (gone) return
        e = { ...build(made.items, made.glow), on: false, count: made.items.length, id: layer.id, def: layer.def, active: 0, loaded: new Map(), loading: new Set(), busy: false }
        if (layer.def.variants) e.loaded.set(0, (await layer.def.load()).events)
        e.mesh.visible = false
        scene.globe.add(e.mesh)
        entries.set(layer.id, e)
        // the same points for whole views of the map (the curved screen), in /inmotion's pixel sizes
        await mapbox?.addPoints?.(layer.id, pointsJson(made), made.glow)
      }
      if (!e) return
      e.on = on
      e.mesh.visible = on
      mapbox?.showPoints?.(layer.id, on)
      scene.version++
    },
    count: (id) => entries.get(id)?.count ?? 0,
    /** Once a frame: the points keep the earthquake markers' size as the view zooms. */
    /** The clusters now drawn for a layer with finer steps (fires), for a reading at a point. */
    eventsOf: (id) => { const e = entries.get(id); return e?.loaded?.get(e.active) || null },
    pump() { const k = scene.uSize?.value ?? 1; for (const e of entries.values()) { e.uSize.value = k; stepVariants(e) } },
    dispose() {
      gone = true
      for (const e of entries.values()) { scene.globe.remove(e.mesh); e.mesh.geometry.dispose(); e.mesh.material.dispose() }
      entries.clear()
    },
  }
}
