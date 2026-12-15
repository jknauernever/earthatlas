/**
 * The map screen: the close-in stage of the VR view.
 *
 * Zoomed in past city scale, a globe is the wrong shape: the place you are looking at is a patch of wall and the rest
 * of the planet curves away around you. So the view hands off to a flat map shown on a very large curved screen that
 * wraps half way around you (180 degrees by default; `curve=120` and the like in the address to compare), floor to
 * well overhead, like a projection in a curved theater. (A table you lean over was tried first; Josh, 10 Dec 2026:
 * it should feel like a big projection of the data, with some curve.)
 *
 * What is on the screen is the websites' own map: a hidden Mapbox map (lent by the tile painter in
 * tiles/proofLayers.js) draws the whole view, and its picture is the screen's texture. Every layer that map has
 * comes along, with nothing re-created here. Wind and ocean currents are the one thing that map does not draw:
 * their moving streaks (tiles/flowLayers.js, /inmotion's own particle drawer) are laid over its picture here.
 *
 * Drawing a Mapbox map is too slow to do every frame in a headset. So the screen moves at once, by sliding and
 * scaling the picture it already has, and the map redraws a few times a second and when you stop. In a headset the
 * page's own animation clock is stopped while VR shows, so the map is drawn by hand from this frame loop.
 *
 *   const screen = createMapScreen({ rig, mapbox })
 *   await screen.open({ lon, lat, zoom }, yOffset)
 *   screen.frame(dt, ms, hands, zoomHeld, pair)   → 'leave' when zoomed out past the screen's range
 *   screen.close()
 *
 * Controls (the same hands as the globe): left stick forward and back zooms on the spot the left controller points
 * at; a held grip or left trigger drags the map with the hand; the right stick slides it.
 */
import * as THREE from 'three'

const HEADSET = /OculusBrowser|Quest|Pico/i.test(typeof navigator === 'undefined' ? '' : navigator.userAgent)
const CURVE = (() => { const v = Number(new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search).get('curve')); return v >= 40 && v <= 300 ? v : 180 })()
const ARC = (CURVE * Math.PI) / 180        // how far round you the screen wraps
const RADIUS = 2.6                         // metres from where you stand to the screen
const ASPECT = 2.5                         // width (along the curve) over height
const MAP_W = HEADSET ? 2048 : 2560        // the hidden map's size, in CSS pixels
const MAP_H = Math.round(MAP_W / ASPECT)
const WIDTH = ARC * RADIUS, HEIGHT = WIDTH / ASPECT
const CENTER_Y = Math.max(1.5, HEIGHT / 2 + 0.12)   // metres above the floor: the bottom edge just clears it
const GRAB = 0.45                          // metres of hand travel that drags the map one screen-width
export const SCREEN_MIN_ZOOM = 8.5          // zoom out past this and the view returns to the globe
export const SCREEN_MAX_ZOOM = 21
const ZOOM_RATE = 3.2                      // levels a second at full stick
const SLIDE_RATE = 0.7                     // screen-heights a second at full stick
const DEAD = 0.18
const REDRAW_MS = 140                      // while moving, ask the map for a new picture this often
const UPLOAD_MS = 90                       // and copy its picture to the screen at most this often

const mercX = (lon) => (lon + 180) / 360
const mercY = (lat) => (1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2
const lonOf = (x) => x * 360 - 180
const latOf = (y) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI
const spanOf = (zoom) => MAP_W / (512 * 2 ** zoom)        // how much of the world's width the screen shows, side to side
const TALL = MAP_H / MAP_W                                // and top to bottom, as a share of that

const VERT = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`
const FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uScale;      // the wanted view's width over the pictured view's
  uniform vec2 uOffset;      // the wanted view's center, measured from the pictured one, in pictured widths
  uniform float uHas;
  uniform sampler2D uFlow;   // wind and current streaks: a square picture of part of the world
  uniform float uFlowOn;
  uniform vec4 uFlowMap;     // screen position → place in that picture: scale (xy), offset (zw)
  varying vec2 vUv;
  void main() {
    vec2 uv = (vUv - 0.5) * uScale + 0.5 + uOffset;
    vec3 color = vec3(0.035, 0.05, 0.08);
    if (uHas > 0.5 && uv.x >= 0.0 && uv.x <= 1.0 && uv.y >= 0.0 && uv.y <= 1.0) color = texture2D(uMap, uv).rgb;
    if (uFlowOn > 0.5) {
      vec2 f = vUv * uFlowMap.xy + uFlowMap.zw;             // x across the picture, y down it
      if (f.x >= 0.0 && f.x <= 1.0 && f.y >= 0.0 && f.y <= 1.0) {
        // premultiplied sRGB values; the faint residue a fading trail never quite loses is cut (as on the globe)
        vec4 flow = texture2D(uFlow, vec2(f.x, 1.0 - f.y));
        float a = max(0.0, flow.a - 0.07) / 0.93;
        vec2 fe = min(f, 1.0 - f);
        color = mix(color, pow(flow.rgb / max(flow.a, 0.004), vec3(2.2)), a * smoothstep(0.0, 0.04, min(fe.x, fe.y)));
      }
    }
    // a soft rim, so the screen has an edge
    vec2 e = min(vUv, 1.0 - vUv);
    color *= smoothstep(0.0, 0.004, min(e.x, e.y * 2.5)) * 0.75 + 0.25;
    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
  }
`

export function createMapScreen({ rig, mapbox }) {
  const uniforms = { uMap: { value: null }, uScale: { value: 1 }, uOffset: { value: new THREE.Vector2() }, uHas: { value: 0 },
    uFlow: { value: null }, uFlowOn: { value: 0 }, uFlowMap: { value: new THREE.Vector4(1, 1, 0, 0) } }
  // a strip bent round the viewer: u runs along the curve, left to right as seen from the middle
  const geometry = new THREE.PlaneGeometry(1, 1, 96, 1)
  const pos = geometry.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const a = pos.getX(i) * ARC
    pos.setXYZ(i, RADIUS * Math.sin(a), pos.getY(i) * HEIGHT, -RADIUS * Math.cos(a))
  }
  geometry.computeBoundingSphere()
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, side: THREE.DoubleSide }))
  mesh.visible = false
  rig.add(mesh)
  const inverse = new THREE.Matrix4()

  let map = null, texture = null, active = false, opening = false
  const want = { x: 0.5, y: 0.5, zoom: 10 }          // the view asked for (mercator center, Mapbox zoom)
  const asked = { x: 0.5, y: 0.5, zoom: 10 }         // the view the map was last told to draw
  const pictured = { x: 0.5, y: 0.5, zoom: 10 }      // the view the screen's picture shows
  let moved = true, askedAt = 0, drawing = false, lastRender = 0, fresh = false, uploadedAt = 0
  const stats = { redraws: 0, byHand: 0 }
  let under = 0                                      // how far two pinches have pushed past the widest view
  const onRender = () => { lastRender = performance.now(); fresh = true; stats.redraws++ }
  const onIdle = () => { drawing = false }

  const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _p = new THREE.Vector3(), _q = new THREE.Quaternion()
  /** Where a controller's ray meets the screen, as a position across it (0..1 each way), or null. */
  function pointed(hand, out) {
    _o.copy(hand.origin).applyMatrix4(inverse)
    _d.copy(hand.dir).transformDirection(inverse)
    const A = _d.x * _d.x + _d.z * _d.z
    if (A < 1e-8) return null
    const B = 2 * (_o.x * _d.x + _o.z * _d.z), C = _o.x * _o.x + _o.z * _o.z - RADIUS * RADIUS
    const disc = B * B - 4 * A * C
    if (disc < 0) return null
    const t = (-B + Math.sqrt(disc)) / (2 * A)             // the far crossing: you stand inside the curve
    if (t <= 0) return null
    const x = _o.x + _d.x * t, y = _o.y + _d.y * t, z = _o.z + _d.z * t
    const u = Math.atan2(x, -z) / ARC + 0.5, v = y / HEIGHT + 0.5
    if (u < 0 || u > 1 || v < 0 || v > 1) return null
    return out.set(u, v)
  }
  const _uv = new THREE.Vector2()

  function ask(ms) {
    asked.x = want.x; asked.y = want.y; asked.zoom = want.zoom
    askedAt = ms; moved = false; drawing = true
    map.jumpTo({ center: [lonOf(want.x), latOf(want.y)], zoom: want.zoom, bearing: 0, pitch: 0 })
  }

  return {
    get available() { return !!mapbox },
    get active() { return active || opening },
    get zoom() { return want.zoom },
    get center() { return { lon: lonOf(want.x), lat: latOf(want.y) } },
    get stats() { return stats },
    /** The place on the map a ray points at, with a reach (degrees) for a loose aim; null off the screen. */
    placeAt(hand, loose) {
      if (!active || !pointed(hand, _uv)) return null
      const span = spanOf(want.zoom)
      const x = want.x + (_uv.x - 0.5) * span, y = want.y - (_uv.y - 0.5) * span * TALL
      return { lon: lonOf(x - Math.floor(x)), lat: latOf(Math.max(0.001, Math.min(0.999, y))), reach: span * 360 * (loose ? 0.02 : 0.008) }
    },

    async open({ lon, lat, zoom }, yOffset = 0) {
      if (active || opening) return
      opening = true
      want.x = mercX(lon); want.y = mercY(Math.max(-84, Math.min(84, lat)))
      want.zoom = Math.max(SCREEN_MIN_ZOOM + 0.5, Math.min(SCREEN_MAX_ZOOM, zoom))
      mesh.position.set(0, CENTER_Y + yOffset, 0)
      mesh.updateMatrixWorld(true)
      inverse.copy(mesh.matrixWorld).invert()
      uniforms.uHas.value = 0
      mesh.visible = true
      map = await mapbox.lend(MAP_W, MAP_H)
      if (!opening) { mapbox.takeBack(); map = null; return }
      mapbox.redrawWhole = () => { drawing = true; map?.triggerRepaint() }       // a layer's time moved
      map.on('render', onRender); map.on('idle', onIdle)
      texture = new THREE.CanvasTexture(map.getCanvas())
      texture.colorSpace = THREE.SRGBColorSpace
      texture.anisotropy = HEADSET ? 4 : 8
      uniforms.uMap.value = texture
      moved = true; fresh = false
      opening = false; active = true
    },

    close() {
      opening = false
      mesh.visible = false
      if (!active) return
      active = false
      map.off('render', onRender); map.off('idle', onIdle)
      mapbox.redrawWhole = null
      mapbox.flow?.setWindow(null)
      uniforms.uFlow.value = null; uniforms.uFlowOn.value = 0
      mapbox.takeBack()
      map = null
      uniforms.uMap.value = null; uniforms.uHas.value = 0
      texture.dispose(); texture = null
    },

    /** One frame. Returns 'leave' when zoomed out past the screen's range. */
    frame(dt, ms, hands, zoomHeld = 0, pair = null) {
      if (!active) return null
      const span = spanOf(want.zoom)
      let leave = false
      for (const h of hands) {
        // a held grip or left trigger: the map follows the hand
        if (h.grabbing) {
          const at = h.point || h.space.position           // a pinch is followed where it is held, not along its ray
          if (pair === null) {
            _p.copy(at).sub(h.prev).applyQuaternion(_q.copy(mesh.quaternion).invert())
            if (_p.lengthSq() > 1e-10) { want.x -= (_p.x / GRAB) * span; want.y += (_p.y / GRAB) * span; moved = true }
          }
          h.prev.copy(at)
        }
        const pad = h.source?.gamepad
        if (!pad) continue
        const sx = pad.axes[2] || 0, sy = pad.axes[3] || 0
        if (h.source.handedness === 'left') {
          if (Math.abs(sy) > DEAD && !h.zoomHeld) {
            const next = Math.min(SCREEN_MAX_ZOOM, want.zoom - sy * ZOOM_RATE * dt)
            if (next < SCREEN_MIN_ZOOM) leave = true
            else if (next !== want.zoom) {
              // keep the pointed spot under the pointer
              const at = pointed(h, _uv), s1 = spanOf(next)
              if (at) { want.x += (at.x - 0.5) * (span - s1); want.y -= (at.y - 0.5) * (span - s1) * TALL }
              want.zoom = next; moved = true
            }
          }
        } else if (Math.abs(sx) > DEAD || Math.abs(sy) > DEAD) {
          want.x += (Math.abs(sx) > DEAD ? sx : 0) * SLIDE_RATE * span * TALL * dt
          want.y += (Math.abs(sy) > DEAD ? sy : 0) * SLIDE_RATE * span * TALL * dt
          moved = true
        }
      }
      // a Zoom button held on the panel (hands have no stick): about the middle of the screen
      if (zoomHeld) {
        const next = Math.min(SCREEN_MAX_ZOOM, want.zoom + zoomHeld * ZOOM_RATE * dt)
        if (next < SCREEN_MIN_ZOOM) leave = true
        else if (next !== want.zoom) { want.zoom = next; moved = true }
      }
      // two pinches (`pair`, in zoom levels this frame): zoom about the middle; pushed well past the widest view, leave
      if (pair) {
        const next = Math.min(SCREEN_MAX_ZOOM, want.zoom + pair)
        if (next >= SCREEN_MIN_ZOOM) { under = 0; if (next !== want.zoom) { want.zoom = next; moved = true } }
        else { under += SCREEN_MIN_ZOOM - next; if (want.zoom !== SCREEN_MIN_ZOOM) { want.zoom = SCREEN_MIN_ZOOM; moved = true } if (under > 0.35) { under = 0; leave = true } }
      } else if (pair === null) under = 0
      want.x -= Math.floor(want.x)
      want.y = Math.max(0.03, Math.min(0.97, want.y))

      mapbox.tick?.()                                      // a layer that moves by itself (kelp, fish) keeps moving while the page's clock is stopped
      // the map: a new picture a few times a second while moving, and once more after stopping
      if (moved && ms - askedAt > REDRAW_MS) ask(ms)
      if (drawing && performance.now() - lastRender > 45) { try { stats.byHand++; map._render(performance.now()) } catch { /* next frame */ } }
      if (fresh && ms - uploadedAt > UPLOAD_MS) {
        fresh = false; uploadedAt = ms
        pictured.x = asked.x; pictured.y = asked.y; pictured.zoom = asked.zoom
        texture.needsUpdate = true
        uniforms.uHas.value = 1
      }
      // until then, slide and scale the picture already on the screen
      const s0 = spanOf(pictured.zoom), s1 = spanOf(want.zoom)
      let dx = want.x - pictured.x
      dx -= Math.round(dx)
      uniforms.uScale.value = s1 / s0
      uniforms.uOffset.value.set(dx / s0, -(want.y - pictured.y) / (s0 * TALL))
      // wind and currents: tell their drawer what the screen shows, and place its picture over the map
      const flow = mapbox.flow
      if (flow) {
        flow.setWindow({ x: want.x, y: want.y, span, tall: TALL })
        flow.pump()
        const fw = flow.window
        if (flow.on && fw.w > 0) {
          const now = spanOf(want.zoom)
          let left = want.x - now / 2 - fw.x
          if (fw.w < 1) { left -= fw.w / 2; left -= Math.round(left); left += fw.w / 2 } else left -= Math.floor(left)
          // down the picture: the screen's top edge is v = 1
          uniforms.uFlowMap.value.set(now / fw.w, -(now * TALL) / fw.w, left / fw.w, (want.y + (now * TALL) / 2 - fw.y) / fw.w)
          uniforms.uFlow.value = flow.texture; uniforms.uFlowOn.value = 1
        } else uniforms.uFlowOn.value = 0
      }
      return leave ? 'leave' : null
    },

    dispose() { this.close(); rig.remove(mesh); mesh.geometry.dispose(); mesh.material.dispose() },
  }
}
