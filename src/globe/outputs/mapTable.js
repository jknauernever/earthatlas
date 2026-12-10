/**
 * The map table: the close-in stage of the VR view.
 *
 * Zoomed in past city scale, a globe is the wrong shape: the place you are looking at is a patch of wall and the rest
 * of the planet curves away around you. So the view hands off to a flat map on a table in front of you, a few metres
 * across, that you stand at and lean over.
 *
 * What is on the table is the websites' own map: a hidden Mapbox map (lent by the tile painter in
 * tiles/proofLayers.js) draws the whole view, and its picture is the table's texture. Every layer that map has comes
 * along, with nothing re-created here.
 *
 * Drawing a Mapbox map is too slow to do every frame in a headset. So the table moves at once, by sliding and scaling
 * the picture it already has, and the map redraws a few times a second and when you stop. In a headset the page's
 * own animation clock is stopped while VR shows, so the map is drawn by hand from this frame loop.
 *
 *   const table = createMapTable({ rig, mapbox })
 *   await table.open({ lon, lat, zoom }, yOffset)
 *   table.frame(dt, ms, hands)        → 'leave' when zoomed out past the table's range
 *   table.close()
 *
 * Controls (the same hands as the globe): left stick forward and back zooms on the spot the left controller points
 * at; a held grip or left trigger drags the map with the hand; the right stick slides it.
 */
import * as THREE from 'three'

const HEADSET = /OculusBrowser|Quest|Pico/i.test(typeof navigator === 'undefined' ? '' : navigator.userAgent)
const MAP_PX = HEADSET ? 1536 : 2048       // the hidden map's size, in CSS pixels
const SIZE = 2.4                           // metres across
const HEIGHT = 0.92                        // metres: the table's center above the floor
const AHEAD = 1.35                         // metres in front of where you stand
const TILT = 0.38                          // radians the far edge is raised, so the map faces you a little
export const TABLE_MIN_ZOOM = 8.5          // zoom out past this and the view returns to the globe
export const TABLE_MAX_ZOOM = 21
const ZOOM_RATE = 3.2                      // levels a second at full stick
const SLIDE_RATE = 0.7                     // table-widths a second at full stick
const DEAD = 0.18
const REDRAW_MS = 140                      // while moving, ask the map for a new picture this often
const UPLOAD_MS = 90                       // and copy its picture to the table at most this often

const mercX = (lon) => (lon + 180) / 360
const mercY = (lat) => (1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2
const lonOf = (x) => x * 360 - 180
const latOf = (y) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI
const spanOf = (zoom) => MAP_PX / (512 * 2 ** zoom)       // how much of the world's width the table shows

const VERT = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`
const FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uScale;      // the wanted view's width over the pictured view's
  uniform vec2 uOffset;      // the wanted view's center, measured from the pictured one, in pictured widths
  uniform float uHas;
  varying vec2 vUv;
  void main() {
    vec2 uv = (vUv - 0.5) * uScale + 0.5 + uOffset;
    vec3 color = vec3(0.035, 0.05, 0.08);
    if (uHas > 0.5 && uv.x >= 0.0 && uv.x <= 1.0 && uv.y >= 0.0 && uv.y <= 1.0) color = texture2D(uMap, uv).rgb;
    // a soft rim, so the table has an edge
    vec2 e = min(vUv, 1.0 - vUv);
    color *= smoothstep(0.0, 0.012, min(e.x, e.y)) * 0.75 + 0.25;
    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
  }
`

export function createMapTable({ rig, mapbox }) {
  const uniforms = { uMap: { value: null }, uScale: { value: 1 }, uOffset: { value: new THREE.Vector2() }, uHas: { value: 0 } }
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(SIZE, SIZE), new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms }))
  mesh.rotation.x = -Math.PI / 2 + TILT
  mesh.visible = false
  rig.add(mesh)
  const inverse = new THREE.Matrix4()

  let map = null, texture = null, active = false, opening = false
  const want = { x: 0.5, y: 0.5, zoom: 10 }          // the view asked for (mercator center, Mapbox zoom)
  const asked = { x: 0.5, y: 0.5, zoom: 10 }         // the view the map was last told to draw
  const pictured = { x: 0.5, y: 0.5, zoom: 10 }      // the view the table's picture shows
  let moved = true, askedAt = 0, drawing = false, lastRender = 0, fresh = false, uploadedAt = 0
  const stats = { redraws: 0, byHand: 0 }
  const onRender = () => { lastRender = performance.now(); fresh = true; stats.redraws++ }
  const onIdle = () => { drawing = false }

  const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _p = new THREE.Vector3(), _q = new THREE.Quaternion()
  /** Where a controller's ray meets the table, as a position across it (0..1 each way), or null. */
  function pointed(hand, out) {
    _o.copy(hand.origin).applyMatrix4(inverse)
    _d.copy(hand.dir).transformDirection(inverse)
    if (Math.abs(_d.z) < 1e-5) return null
    const t = -_o.z / _d.z
    if (t <= 0) return null
    const u = (_o.x + _d.x * t) / SIZE + 0.5, v = (_o.y + _d.y * t) / SIZE + 0.5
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

    async open({ lon, lat, zoom }, yOffset = 0) {
      if (active || opening) return
      opening = true
      want.x = mercX(lon); want.y = mercY(Math.max(-84, Math.min(84, lat)))
      want.zoom = Math.max(TABLE_MIN_ZOOM + 0.5, Math.min(TABLE_MAX_ZOOM, zoom))
      mesh.position.set(0, HEIGHT + yOffset, -AHEAD)
      mesh.updateMatrixWorld(true)
      inverse.copy(mesh.matrixWorld).invert()
      uniforms.uHas.value = 0
      mesh.visible = true
      map = await mapbox.lend(MAP_PX)
      if (!opening) { mapbox.takeBack(); map = null; return }      // closed while the map was being borrowed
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
      mapbox.takeBack()
      map = null
      uniforms.uMap.value = null; uniforms.uHas.value = 0
      texture.dispose(); texture = null
    },

    /** One frame. Returns 'leave' when zoomed out past the table's range. */
    frame(dt, ms, hands) {
      if (!active) return null
      const span = spanOf(want.zoom)
      let leave = false
      for (const h of hands) {
        // a held grip or left trigger: the map follows the hand
        if (h.grabbing) {
          _p.copy(h.space.position).sub(h.prev).applyQuaternion(_q.copy(mesh.quaternion).invert())
          if (_p.lengthSq() > 1e-10) { want.x -= (_p.x / SIZE) * span; want.y += (_p.y / SIZE) * span; moved = true }
          h.prev.copy(h.space.position)
        }
        const pad = h.source?.gamepad
        if (!pad) continue
        const sx = pad.axes[2] || 0, sy = pad.axes[3] || 0
        if (h.source.handedness === 'left') {
          if (Math.abs(sy) > DEAD && !h.zoomHeld) {
            const next = Math.min(TABLE_MAX_ZOOM, want.zoom - sy * ZOOM_RATE * dt)
            if (next < TABLE_MIN_ZOOM) leave = true
            else if (next !== want.zoom) {
              // keep the pointed spot under the pointer
              const at = pointed(h, _uv), s1 = spanOf(next)
              if (at) { want.x += (at.x - 0.5) * (span - s1); want.y -= (at.y - 0.5) * (span - s1) }
              want.zoom = next; moved = true
            }
          }
        } else if (Math.abs(sx) > DEAD || Math.abs(sy) > DEAD) {
          want.x += (Math.abs(sx) > DEAD ? sx : 0) * SLIDE_RATE * span * dt
          want.y += (Math.abs(sy) > DEAD ? sy : 0) * SLIDE_RATE * span * dt
          moved = true
        }
      }
      want.x -= Math.floor(want.x)
      want.y = Math.max(0.03, Math.min(0.97, want.y))

      // the map: a new picture a few times a second while moving, and once more after stopping
      if (moved && ms - askedAt > REDRAW_MS) ask(ms)
      if (drawing && performance.now() - lastRender > 45) { try { stats.byHand++; map._render(performance.now()) } catch { /* next frame */ } }
      if (fresh && ms - uploadedAt > UPLOAD_MS) {
        fresh = false; uploadedAt = ms
        pictured.x = asked.x; pictured.y = asked.y; pictured.zoom = asked.zoom
        texture.needsUpdate = true
        uniforms.uHas.value = 1
      }
      // until then, slide and scale the picture already on the table
      const s0 = spanOf(pictured.zoom), s1 = spanOf(want.zoom)
      let dx = want.x - pictured.x
      dx -= Math.round(dx)
      uniforms.uScale.value = s1 / s0
      uniforms.uOffset.value.set(dx / s0, -(want.y - pictured.y) / s0)
      return leave ? 'leave' : null
    },

    dispose() { this.close(); rig.remove(mesh); mesh.geometry.dispose(); mesh.material.dispose() },
  }
}
