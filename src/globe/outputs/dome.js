/**
 * Dome output: the same scene (../scene/GlobeScene.js) as one circular fisheye image ("domemaster") for a
 * planetarium projector. Step 5 of docs/briefs/vr-dome-output-plan.md. Checked against the built-in preview
 * only; it has not been on a real dome.
 *
 * How the image is made. A cube camera sits at the dome's center and draws the scene in six directions. One
 * full-screen shader then resamples that cube into the fisheye circle. The lens mapping is a parameter
 * (equidistant by default), because the Mu 2's has not been confirmed.
 *
 * Directions. The dome's center is the origin, the zenith is +Y and the front of the dome (where the audience
 * faces) is -Z. In the image the zenith is the middle of the circle, the front is the bottom, and the audience's
 * right is the right: the picture as seen from inside, looking up.
 *
 * Two views of the Earth:
 *   inside (default)   the Earth is on the dome itself and the audience sits at its center. The map is mirrored
 *                      so it reads the right way round (north up, east on the right). Half the planet shows at a
 *                      time; the keys turn the rest around.
 *   outside            a globe floating toward the front of the dome, on black (`view: 'outside'`)
 *
 * What is on the dome:
 *   the Earth        the place in focus sits toward the front, part way up; position and zoom (or size) are settable
 *   lower front      title and source on the left, the date in the middle, the legend on the right, each drawn
 *                    on a patch that follows the dome's curve
 *   selection        a label beside the selected item
 * There are no flat panels and nothing here is DOM.
 *
 * Preview (`preview: true`). The fisheye is drawn to a texture and mapped onto the inside of a virtual dome,
 * which you look around on a flat screen or stand inside in a headset. It is the same image the projector would
 * get, through the same lens mapping run backward.
 *
 * Cost. The dome picture is redrawn only when something on it changed, only the cube faces that have something
 * in them are drawn (usually three or four of six), and in a headset the picture is redrawn on every other frame
 * while head tracking stays at full rate. A still dome costs one draw of the virtual dome per eye.
 *
 * Turning. The Earth turns on any axis: drag and the spot you grab follows the pointer. `actions.north()` (U,
 * the North up button, a thumbstick pressed in) rights it; stepping to a quake and reset do too.
 *
 * Controls are the output's own (keyboard and gamepad; see KEYS in ../DomeView.jsx for the list people read).
 * The frame loop allocates nothing.
 */
import { createSiteCard } from './siteCard.js'
import * as THREE from 'three'
import { createClock } from '../scene/clock.js'
import { formatValue, rampColor } from '../contract/features.js'
import { timeLabel } from '../../components/timebar/timeLabel.js'
import { SHOW_FPS, createMeter, preferSteadyRate } from './meter.js'
import { lonLatToVec3 } from '../scene/GlobeScene.js'
import { placeAt, uprightTurn } from '../scene/orient.js'
import { inputKind, sessionFeatures, watchInputs, PINCH_ANGLE, PINCH_DEAD } from './xrInput.js'

const RAD = Math.PI / 180
const HOUR = 3.6e6
const LOCAL_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone
const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif'

export const LENSES = ['equidistant', 'equisolid', 'stereographic', 'orthographic']
export const PRESETS = {
  // Digitalis Digitarium Mu 2: a 2160-pixel circle in a 3840 x 2160 frame, 175 degrees
  mu2: { fov: 175, frame: [3840, 2160] },
}
export const DEFAULTS = { fov: 180, lens: 'equidistant', el: 45, az: 0, size: 56 }

const GLOBE_DISTANCE = 3          // scene units from the dome's center; only the direction and angular size matter
const LABEL_RADIUS = 1.2          // labels are drawn nearer than the globe, without depth, so they are never hidden
const SIZE_MIN = 20, SIZE_MAX = 140
const INSIDE_RADIUS = 20          // the inside view's Earth, around the dome's center
const TILED_ZOOM_MAX = 48          // with a tiled Earth there is detail to zoom into
const ZOOM_MIN = 1, ZOOM_MAX = 4  // inside view: how many times nearer the place in focus is than at rest
const EL_MIN = 15, EL_MAX = 80
const HOME = { lon: -150, lat: 18 }   // the same side of the Earth the screen view opens on
const SPIN_RATE = 40, TILT_RATE = 30, RAISE_RATE = 14   // degrees per second while a key or stick is held
const ZOOM_RATE = 0.45                                  // fraction per second
const AUTO_RATE = 3                                     // degrees per second: once around in two minutes
const FLY_MS = 900
const STICK_DEAD = 0.18

// The virtual dome of the preview, in metres: about the size of a portable dome, seen from a seat near the middle.
const DOME_RADIUS = 3
const SPRING_HEIGHT = 0.9
const EYE_HEIGHT = 1.5            // used only when a headset offers no floor-level space
const SEAT = { x: 0, y: 1.2, z: 1.3 }

const FISHEYE_VERT = /* glsl */ `
  void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
`
// Radius in the circle (0..1) → angle from the zenith, for each lens mapping.
const FISHEYE_FRAG = /* glsl */ `
  uniform samplerCube uCube;
  uniform samplerCube uLabels;
  uniform sampler2D uTele;
  uniform int uMode;        // 0: the cube as it is. 1: the cube, zoomed about the focus. 2: the telephoto picture, zoomed.
  uniform vec3 uFocus;
  uniform vec3 uTeleR;
  uniform vec3 uTeleU;
  uniform float uZoom;
  uniform float uTanA;
  uniform vec2 uCenter;
  uniform float uRadius;
  uniform float uHalfFov;
  uniform int uLens;
  void main() {
    vec2 p = (gl_FragCoord.xy - uCenter) / uRadius;
    float r = length(p);
    if (r > 1.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
    float theta;
    if (uLens == 1) theta = 2.0 * asin(r * sin(uHalfFov * 0.5));
    else if (uLens == 2) theta = 2.0 * atan(r * tan(uHalfFov * 0.5));
    else if (uLens == 3) theta = asin(r * sin(min(uHalfFov, 1.5707963)));
    else theta = r * uHalfFov;
    float phi = atan(p.y, p.x);
    vec3 dir = vec3(sin(theta) * cos(phi), cos(theta), sin(theta) * sin(phi));
    float edge = 1.0 - smoothstep(1.0 - 1.5 / uRadius, 1.0, r);
    // Zoom: every direction on the dome looks at the Earth uZoom times nearer the place in focus, along the same
    // bearing. The whole dome is one evenly magnified region; nothing is stretched more in one part than another.
    vec3 rgb;
    if (uMode == 0) rgb = textureCube(uCube, dir).rgb;
    else {
      float ca = clamp(dot(dir, uFocus), -1.0, 1.0);
      vec3 t = dir - uFocus * ca;
      float tl = length(t);
      float a = acos(ca) / uZoom;
      vec3 w = uFocus * cos(a) + (tl > 1e-6 ? t / tl : vec3(0.0)) * sin(a);
      if (uMode == 1) rgb = textureCube(uCube, w).rgb;
      else rgb = texture2D(uTele, vec2(dot(w, uTeleR), dot(w, uTeleU)) / (dot(w, uFocus) * uTanA) * 0.5 + 0.5).rgb;
    }
    vec4 label = textureCube(uLabels, dir);                // drawn where they are on the dome, never zoomed
    rgb = rgb * (1.0 - label.a) + label.rgb;
    gl_FragColor = vec4(rgb * edge, 1.0);
    #include <colorspace_fragment>
  }
`
const PREVIEW_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`
// The same mappings the other way: a point on the dome → where it sits in the fisheye image.
const PREVIEW_FRAG = /* glsl */ `
  uniform sampler2D uFish;
  uniform float uHalfFov;
  uniform int uLens;
  varying vec3 vDir;
  void main() {
    vec3 d = normalize(vDir);
    float theta = acos(clamp(d.y, -1.0, 1.0));
    float r;
    if (uLens == 1) r = sin(theta * 0.5) / sin(uHalfFov * 0.5);
    else if (uLens == 2) r = tan(theta * 0.5) / tan(uHalfFov * 0.5);
    else if (uLens == 3) r = sin(theta) / sin(min(uHalfFov, 1.5707963));
    else r = theta / uHalfFov;
    vec3 c = vec3(0.012);                                  // the unlit dome fabric below the picture's edge
    if (r <= 1.0 && d.y > -0.02) {
      float phi = atan(d.z, d.x);
      c = max(texture2D(uFish, 0.5 + 0.5 * r * vec2(cos(phi), sin(phi))).rgb, vec3(0.004));
    }
    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
  }
`

/** A piece of the dome's inside surface between two azimuths (0 is the front, positive to the right) and two elevations. */
function domePatch(az0, az1, el0, el1, radius, cols = 40, rows = 6) {
  const pos = [], uv = [], idx = []
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    const u = i / cols, v = j / rows
    const az = az0 + (az1 - az0) * u, el = el0 + (el1 - el0) * v
    pos.push(Math.sin(az) * Math.cos(el) * radius, Math.sin(el) * radius, -Math.cos(az) * Math.cos(el) * radius)
    uv.push(u, v)
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const a = j * (cols + 1) + i, b = a + 1, c = a + cols + 1
    idx.push(a, b, c, b, c + 1, c)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  return g
}

/** A curved label: a canvas on a patch of the dome. Angles in degrees. */
function makeLabel(azDeg, elDeg, pxW, pxH, at) {
  const canvas = document.createElement('canvas')
  canvas.width = pxW; canvas.height = pxH
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  const geometry = at
    ? domePatch((at.az - azDeg / 2) * RAD, (at.az + azDeg / 2) * RAD, at.el * RAD, (at.el + elDeg) * RAD, LABEL_RADIUS)
    : domePatch((-azDeg / 2) * RAD, (azDeg / 2) * RAD, (-elDeg / 2) * RAD, (elDeg / 2) * RAD, LABEL_RADIUS)
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide }))
  mesh.renderOrder = 10
  mesh.frustumCulled = false
  geometry.computeBoundingSphere()
  return { canvas, ctx: canvas.getContext('2d'), texture, mesh }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath()
}
/** Text in the largest size up to `px` that fits `maxW`. */
function fitText(ctx, text, x, y, maxW, px, weight = 400) {
  let size = px
  ctx.font = `${weight} ${size}px ${FONT}`
  while (size > 18 && ctx.measureText(text).width > maxW) { size -= 2; ctx.font = `${weight} ${size}px ${FONT}` }
  ctx.fillText(text, x, y)
}
function wrapText(ctx, text, x, y, maxW, lineH, maxLines) {
  const words = String(text).split(/\s+/)
  let line = '', lines = 0
  for (let i = 0; i < words.length; i++) {
    const test = line ? `${line} ${words[i]}` : words[i]
    if (ctx.measureText(test).width > maxW && line) {
      lines++
      if (lines === maxLines) { ctx.fillText(`${line}…`, x, y); return y + lineH }
      ctx.fillText(line, x, y); y += lineH; line = words[i]
    } else line = test
  }
  if (line) { ctx.fillText(line, x, y); y += lineH }
  return y
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const days = (n) => (n === 1 ? '24 hours' : `${n} days`)

/**
 * options: { preview, preset, fov, lens, el, az, size, play, loop, rotate }
 * hooks:   { onSelect(feature | null), onSession(on) }
 */
export function createDomeOutput({ container, globeScene, descriptor: d, earthUrls, options = {}, hooks = {} }) {
  const preset = PRESETS[options.preset] || null
  const preview = !!options.preview
  const inside = options.view !== 'outside'
  const fov = clamp(Number(options.fov) || preset?.fov || DEFAULTS.fov, 90, 220)
  const lens = Math.max(0, LENSES.indexOf(options.lens || DEFAULTS.lens))
  const headsetBrowser = /OculusBrowser|Quest|Pico/i.test(navigator.userAgent)

  const renderer = new THREE.WebGLRenderer({ antialias: preview, powerPreference: 'high-performance' })
  renderer.domElement.style.cssText = `display:block;width:100%;height:100%;outline:none;touch-action:none;object-fit:contain;background:#000`
  container.appendChild(renderer.domElement)

  const scene = globeScene.scene, globe = globeScene.globe
  const backgroundBefore = scene.background
  scene.background = new THREE.Color(0x000000)        // a dome is dark: anything else lights the whole room
  globeScene.setInside(inside)

  // The Earth image, as the screen output loads it.
  let disposed = false
  new THREE.TextureLoader().load(renderer.capabilities.maxTextureSize >= 4096 ? earthUrls.large : earthUrls.small, (tex) => {
    if (disposed) { tex.dispose(); return }
    tex.anisotropy = Math.min(headsetBrowser ? 4 : 8, renderer.capabilities.getMaxAnisotropy())
    globeScene.setEarthTexture(tex)
  })

  // ─── Scene → cube → fisheye ───────────────────────────────────────────────
  // Half-float targets: the scene is kept in linear light until the last pass, and 8 bits would band the dark ocean.
  const cubeSize = clamp(Number(options.cube) || (headsetBrowser ? 1024 : 1536), 256, 4096)
  const cubeTarget = new THREE.WebGLCubeRenderTarget(cubeSize, { type: THREE.HalfFloatType, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter })
  const cubeCamera = new THREE.CubeCamera(0.05, 60, cubeTarget)
  cubeCamera.coordinateSystem = renderer.coordinateSystem
  cubeCamera.updateCoordinateSystem()
  cubeCamera.updateMatrixWorld(true)
  const cubeFaces = cubeCamera.children                // six cameras, in the cube texture's face order
  const faceDrawn = [false, false, false, false, false, false]
  // The words on the dome (title, date, legend, the info tag) are drawn apart from the Earth, so a zoom of the
  // Earth leaves them where they are.
  const labelTarget = new THREE.WebGLCubeRenderTarget(cubeSize, { type: THREE.HalfFloatType, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter })
  const labelCamera = new THREE.CubeCamera(0.05, 60, labelTarget)
  labelCamera.coordinateSystem = renderer.coordinateSystem
  labelCamera.updateCoordinateSystem()
  labelCamera.updateMatrixWorld(true)
  const labelFaces = labelCamera.children
  const labelDrawn = [false, false, false, false, false, false]
  const labelScene = new THREE.Scene()
  // Zoomed in past TELE_AT the Earth is drawn by one camera at its center that looks at the place in focus through
  // a narrow lens: only the region the dome shows, at the dome's own sharpness. Below that the cube is enough.
  const teleTarget = new THREE.WebGLRenderTarget(1024, 1024, { type: THREE.HalfFloatType, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter })
  const teleCamera = new THREE.PerspectiveCamera(60, 1, 1, 60)
  const fishUniforms = { uLabels: { value: labelTarget.texture }, uTele: { value: teleTarget.texture }, uMode: { value: 0 }, uFocus: { value: new THREE.Vector3(0, 1, 0) },
    uTeleR: { value: new THREE.Vector3(1, 0, 0) }, uTeleU: { value: new THREE.Vector3(0, 1, 0) }, uZoom: { value: 1 }, uTanA: { value: 1 },
    uCube: { value: cubeTarget.texture }, uCenter: { value: new THREE.Vector2() }, uRadius: { value: 1 }, uHalfFov: { value: (fov / 2) * RAD }, uLens: { value: lens } }
  const fishQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ vertexShader: FISHEYE_VERT, fragmentShader: FISHEYE_FRAG, uniforms: fishUniforms, depthTest: false, depthWrite: false }))
  fishQuad.frustumCulled = false
  const fishScene = new THREE.Scene()
  fishScene.add(fishQuad)
  const fishCamera = new THREE.Camera()

  // ─── Preview: the fisheye on the inside of a virtual dome ─────────────────
  let pv = null
  if (preview) {
    const fishSize = preset ? Math.min(...preset.frame) : (headsetBrowser ? 1536 : 2048)
    const target = new THREE.WebGLRenderTarget(fishSize, fishSize, { type: THREE.HalfFloatType, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false })
    const root = new THREE.Group()
    const shell = new THREE.Mesh(new THREE.SphereGeometry(DOME_RADIUS, 96, 48, 0, Math.PI * 2, 0, Math.PI / 2 + 0.03),
      new THREE.ShaderMaterial({ vertexShader: PREVIEW_VERT, fragmentShader: PREVIEW_FRAG, side: THREE.BackSide,
        uniforms: { uFish: { value: target.texture }, uHalfFov: fishUniforms.uHalfFov, uLens: fishUniforms.uLens } }))
    shell.position.y = SPRING_HEIGHT
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(DOME_RADIUS, DOME_RADIUS, SPRING_HEIGHT, 96, 1, true), new THREE.MeshBasicMaterial({ color: 0x08090c, side: THREE.BackSide }))
    wall.position.y = SPRING_HEIGHT / 2
    const floor = new THREE.Mesh(new THREE.CircleGeometry(DOME_RADIUS, 96), new THREE.MeshBasicMaterial({ color: 0x0d0f14 }))
    floor.rotation.x = -Math.PI / 2
    root.add(shell, wall, floor)
    const pscene = new THREE.Scene()
    pscene.background = new THREE.Color(0x000000)
    pscene.add(root)
    const camera = new THREE.PerspectiveCamera(78, 1, 0.05, 30)
    camera.position.set(SEAT.x, SEAT.y, SEAT.z)
    camera.rotation.order = 'YXZ'
    pv = { target, root, shell, scene: pscene, camera, look: { yaw: 0, pitch: 30 }, fishSize }
    renderer.xr.enabled = true
  }

  // ─── Size ─────────────────────────────────────────────────────────────────
  const buffer = new THREE.Vector2()
  let dirty = true                                     // the dome picture needs redrawing
  function layout() {
    const w = container.clientWidth || 1, h = container.clientHeight || 1
    dirty = true
    if (preview) {
      if (renderer.xr.isPresenting) return
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
      renderer.setSize(w, h, false)
      pv.camera.aspect = w / h
      pv.camera.updateProjectionMatrix()
      return
    }
    if (preset) { renderer.setPixelRatio(1); renderer.setSize(preset.frame[0], preset.frame[1], false) }   // the projector's own frame, scaled to the window
    else { renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); renderer.setSize(w, h, false) }
    renderer.getDrawingBufferSize(buffer)
    fishUniforms.uCenter.value.set(buffer.x / 2, buffer.y / 2)
    fishUniforms.uRadius.value = Math.min(buffer.x, buffer.y) / 2
  }
  const ro = new ResizeObserver(layout)
  ro.observe(container)
  layout()

  const zoomMax = globeScene.tiles ? TILED_ZOOM_MAX * 2 ** Math.min(8, Math.max(0, globeScene.tiles.maxZoom - 10)) : ZOOM_MAX
  // ─── The globe on the dome ────────────────────────────────────────────────
  const view = { el: clamp(Number(options.el) || DEFAULTS.el, EL_MIN, EL_MAX), az: clamp(Number(options.az) || DEFAULTS.az, -180, 180),
    size: clamp(Number(options.size) || DEFAULTS.size, SIZE_MIN, SIZE_MAX), zoom: clamp(Number(options.zoom) || 1, ZOOM_MIN, zoomMax), auto: !!options.rotate }
  const home = { ...view }
  // The Earth turns freely, on any axis: its rotation is kept whole, not as a longitude and latitude.
  const earth = new THREE.Quaternion()
  const fly = { on: false, from: new THREE.Quaternion(), to: new THREE.Quaternion(), start: 0 }
  const _g = new THREE.Vector3(), _up = new THREE.Vector3(), _right = new THREE.Vector3(), _back = new THREE.Vector3()
  const _basis = new THREE.Matrix4(), _qb = new THREE.Quaternion(), _qe = new THREE.Quaternion(), _euler = new THREE.Euler()
  const Y = new THREE.Vector3(0, 1, 0)
  /** The orientation of something on the dome at `dir`, upright as the audience sees it (its top toward the zenith). */
  function uprightAt(dir, out) {
    _up.copy(Y).addScaledVector(dir, -Y.dot(dir)).normalize()
    _right.crossVectors(dir, _up)
    _back.copy(dir).negate()
    return out.setFromRotationMatrix(_basis.makeBasis(_right, _up, _back))
  }
  const dirOf = (azDeg, elDeg, out) => out.set(Math.sin(azDeg * RAD) * Math.cos(elDeg * RAD), Math.sin(elDeg * RAD), -Math.cos(azDeg * RAD) * Math.cos(elDeg * RAD))
  const _p = new THREE.Vector3(), _f = new THREE.Vector3(), _gPrev = new THREE.Vector3(), _qt = new THREE.Quaternion()
  /** The dome direction of the place in focus, seen from the Earth's center: ahead when inside, back toward the audience when outside. */
  const focusDir = (out) => (inside ? out.copy(_g) : out.copy(_g).negate())
  /** The rotation that brings (lon, lat) to the focus, north toward the top of the dome. */
  const turnFor = (lon, lat, out) => uprightTurn(lonLatToVec3(lon, lat, _p), focusDir(_f), inside, out)
  /** [lon, lat] of the place now in focus. */
  function focus() {
    globe.quaternion.copy(earth)
    placeAt(globe, focusDir(_f), _p)
    return [Math.atan2(-_p.z, _p.x) / RAD, Math.asin(clamp(_p.y, -1, 1)) / RAD]
  }
  function flyTo(target) { fly.from.copy(earth); fly.to.copy(target); fly.start = performance.now(); fly.on = true }
  /** Turn the Earth back to north-up, keeping the place in focus where it is. */
  function northUp() { const [lon, lat] = focus(); flyTo(turnFor(lon, lat, _qt)) }

  /**
   * How high the place in focus sits. The outside globe rises as it is made larger, so its lower edge stays above
   * the words along the front of the dome: grown where it stood, it ran down over the title, date and legend.
   */
  const LABELS_TOP = 3.5 + 11 + 2
  let tagLift = 0             // degrees the outside globe rises to leave room for the info tag beneath it
  const elNow = () => (inside ? view.el : Math.min(88, Math.max(view.el, LABELS_TOP + tagLift + view.size / 2)))
  // ─── The even zoom of the inside view ─────────────────────────────────────
  const TELE_AT = 2.5
  /** The widest angle from the place in focus to anywhere on the dome. */
  const reachMax = () => Math.min(Math.PI, (90 - view.el) * RAD + (fov / 2) * RAD)
  /** Half the angle of the Earth the dome shows, about the place in focus. */
  const reachNow = () => reachMax() / view.zoom
  const _wt = new THREE.Vector3()
  /** A direction on the dome → the direction from the Earth's center it shows (inside view). */
  function toEarth(dir, out) {
    if (!inside || view.zoom === 1) return out.copy(dir)
    const ca = clamp(dir.dot(_g), -1, 1), a = Math.acos(ca) / view.zoom
    _wt.copy(dir).addScaledVector(_g, -ca)
    const tl = _wt.length()
    out.copy(_g).multiplyScalar(Math.cos(a))
    return tl > 1e-9 ? out.addScaledVector(_wt, Math.sin(a) / tl) : out
  }
  /** The other way: where on the dome a direction from the Earth's center shows, or null when it is out of the picture. */
  function toDome(dir, out) {
    if (!inside || view.zoom === 1) return out.copy(dir)
    const ca = clamp(dir.dot(_g), -1, 1), a = Math.acos(ca) * view.zoom
    if (a > Math.PI - 0.02) return null
    _wt.copy(dir).addScaledVector(_g, -ca)
    const tl = _wt.length()
    out.copy(_g).multiplyScalar(Math.cos(a))
    return tl > 1e-9 ? out.addScaledVector(_wt, Math.sin(a) / tl) : out
  }
  /** Dome pixels per radian of the Earth: the fisheye's own sharpness, times the zoom. */
  const earthPxPerRad = () => ((pv ? pv.fishSize / 2 : fishUniforms.uRadius.value) / ((fov / 2) * RAD)) * (inside ? view.zoom : 1)
  function placeGlobe() {
    _gPrev.copy(_g)
    dirOf(view.az, elNow(), _g)
    if (_gPrev.lengthSq() > 0 && _gPrev.distanceToSquared(_g) > 1e-12) earth.premultiply(_qt.setFromUnitVectors(_gPrev, _g))   // the Earth moves with its place on the dome
    globe.quaternion.copy(earth)
    if (inside) {
      // The Earth is all around, mirrored so the map reads the right way round from inside.
      globe.scale.set(-INSIDE_RADIUS, INSIDE_RADIUS, INSIDE_RADIUS)
      // The Earth stays centered on the audience. The zoom is made in the dome picture itself (the fisheye pass):
      // sliding the Earth toward the focus magnified that one place and left the rest of the dome wide and smeared.
      globe.position.set(0, 0, 0)
      globeScene.setMarkerScale(Math.pow(view.zoom, -0.6))      // the picture magnifies them: they grow a little as you close in, not in step
      return
    }
    globe.position.copy(_g).multiplyScalar(GLOBE_DISTANCE)
    globe.scale.setScalar(GLOBE_DISTANCE * Math.sin((view.size / 2) * RAD))
    globeScene.setMarkerScale(clamp(Math.pow(DEFAULTS.size / view.size, 0.6), 0.35, 1.3))
  }
  dirOf(view.az, elNow(), _g)
  globe.scale.x = inside ? -1 : 1
  turnFor((options.home || HOME).lon, (options.home || HOME).lat, earth)

  // ─── Labels along the lower front, and beside the selection ───────────────
  const rig = new THREE.Group()
  const BAND = { el: 3.5, height: 11, width: 40 }
  const left = makeLabel(BAND.width, BAND.height, 1024, 282, { az: -42, el: BAND.el })
  const middle = makeLabel(BAND.width, BAND.height, 1024, 282, { az: 0, el: BAND.el })
  const right = makeLabel(BAND.width, BAND.height, 1024, 282, { az: 42, el: BAND.el })
  const TAG = { width: 36, height: 14.4 }
  const tag = makeLabel(TAG.width, TAG.height, 1024, 410)
  tag.mesh.visible = false
  const leaderPoints = new Float32Array(6)
  const leader = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(leaderPoints, 3)),
    new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthTest: false }))
  leader.renderOrder = 9; leader.frustumCulled = false; leader.visible = false
  rig.add(left.mesh, middle.mesh, right.mesh, tag.mesh, leader)
  labelScene.add(rig)

  /** On the inside view the words sit on the map, so each block gets a dark backing to stay readable over snow and desert. */
  const backing = (ctx, canvas) => {
    if (!inside) return
    ctx.shadowBlur = 0; ctx.fillStyle = 'rgba(4, 7, 13, 0.62)'
    roundRect(ctx, 0, 0, canvas.width, canvas.height, 36); ctx.fill()
  }
  const ink = (ctx) => { ctx.shadowColor = 'rgba(0,0,0,0.95)'; ctx.shadowBlur = 12; ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left' }
  // A page with a layer list (/inmotion) says what is on: the labels name those layers, not the page's point layer.
  const lay = hooks.layers || null
  const pointsOn = () => (hooks.pointsOn ? !!hooks.pointsOn() : true)
  /** The layers' own replay clock when it leads the time (the point layer is off), else null: the dome's clock leads. */
  const layerClock = () => hooks.layerClock?.() || null
  const layersOn = () => (lay?.catalog || []).filter((l) => lay.isOn(l.id))
  const logo = hooks.logo ? Object.assign(new Image(), { onload: () => drawLeft(), src: hooks.logo }) : null
  function drawLeft() {
    const { ctx, canvas } = left, W = canvas.width
    ctx.clearRect(0, 0, W, canvas.height); backing(ctx, canvas); ink(ctx)
    // a partner's tool: their logo leads the title
    let tx = 24
    if (logo?.complete && logo.naturalWidth) { const h = 96, w = (h * logo.naturalWidth) / logo.naturalHeight; ctx.drawImage(logo, 24, 26, w, h); tx = 24 + w + 30 }
    ctx.fillStyle = '#fff'; fitText(ctx, hooks.title || d.title, tx, 112, W - 24 - tx, 104, 700)
    ctx.fillStyle = 'rgba(255,255,255,0.86)'
    const names = []
    if (pointsOn()) names.push(d.credit.text)
    for (const l of layersOn()) if (!names.includes(l.source.name)) names.push(l.source.name)
    fitText(ctx, names.length ? `Source${names.length > 1 ? 's' : ''}: ${names.join(', ')}` : 'No layers on', 24, 184, W - 48, 44)
    fitText(ctx, lay ? 'Earth image: Mapbox satellite' : 'Earth image: NASA Blue Marble', 24, 242, W - 48, 44)
    left.texture.needsUpdate = true; dirty = true
  }
  /** The legend of the layer that leads the time, else the first layer on that has one. */
  function legendLayer() {
    const on = layersOn().filter((l) => l.legend)
    const lead = lay?.player?.lead
    return on.find((l) => l.id === lead?.id) || on[0] || null
  }
  function drawRight() {
    const { ctx, canvas } = right, W = canvas.width, x = 24, w = W - 48
    const [lo, hi] = d.value_range
    if (!pointsOn()) {
      const l = legendLayer()
      ctx.clearRect(0, 0, W, canvas.height)
      if (l) {
        backing(ctx, canvas); ink(ctx)
        const { min, max, stops, ticks } = l.legend
        ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.font = `600 40px ${FONT}`; fitText(ctx, l.name.toUpperCase(), x, 50, w, 40, 600)
        const g = ctx.createLinearGradient(x, 0, x + w, 0)
        for (const [v, c] of stops) if (v >= min && v <= max) g.addColorStop((v - min) / (max - min), c)
        ctx.shadowBlur = 0; ctx.fillStyle = g; roundRect(ctx, x, 70, w, 40, 20); ctx.fill(); ink(ctx)
        ctx.fillStyle = '#fff'; ctx.font = `400 46px ${FONT}`
        ticks.forEach((t, i) => {
          const k = ticks.length > 1 ? i / (ticks.length - 1) : 0
          ctx.textAlign = k === 0 ? 'left' : k === 1 ? 'right' : 'center'; ctx.fillText(t, x + w * k, 166)
        })
        ctx.textAlign = 'left'; ctx.fillStyle = 'rgba(255,255,255,0.86)'
        fitText(ctx, `Source: ${l.source.name}`, x, 242, w, 44)
      }
      right.texture.needsUpdate = true; dirty = true
      return
    }
    ctx.clearRect(0, 0, W, canvas.height); backing(ctx, canvas); ink(ctx)
    ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.font = `600 40px ${FONT}`; ctx.fillText((d.value_label || d.title).toUpperCase(), x, 50)
    const g = ctx.createLinearGradient(x, 0, x + w, 0)
    g.addColorStop(0, rampColor(d.color_ramp, lo))
    for (const [v, c] of d.color_ramp) if (v > lo && v < hi) g.addColorStop((v - lo) / (hi - lo), c)
    g.addColorStop(1, rampColor(d.color_ramp, hi))
    ctx.shadowBlur = 0; ctx.fillStyle = g; roundRect(ctx, x, 70, w, 40, 20); ctx.fill(); ink(ctx)
    ctx.fillStyle = '#fff'; ctx.font = `400 46px ${FONT}`
    ctx.textAlign = 'left'; ctx.fillText(formatValue(d, lo), x, 166)
    ctx.textAlign = 'center'; ctx.fillText(formatValue(d, Math.round((lo + hi) / 2), 0), x + w / 2, 166)
    ctx.textAlign = 'right'; ctx.fillText(`${formatValue(d, hi, 0)}+`, x + w, 166)
    ctx.textAlign = 'left'
    ctx.fillStyle = 'rgba(255,255,255,0.86)'
    fitText(ctx, `Larger circle, larger ${(d.value_label || 'value').toLowerCase()}`, x, 242, w, 44)
    right.texture.needsUpdate = true; dirty = true
  }
  const shownText = { date: '', line: '' }
  function drawMiddle() {
    const { ctx, canvas } = middle, W = canvas.width
    ctx.clearRect(0, 0, W, canvas.height); backing(ctx, canvas); ink(ctx); ctx.textAlign = 'center'
    ctx.fillStyle = '#fff'; fitText(ctx, shownText.date, W / 2, 118, W - 32, 80, 700)
    ctx.fillStyle = 'rgba(255,255,255,0.86)'; fitText(ctx, shownText.line, W / 2, 200, W - 32, 48)
    middle.texture.needsUpdate = true; dirty = true
  }
  let selected = null
  // The tag is as tall as what it says, up to three times its resting height; a longer reading is cut into pages
  // at its section breaks (M, or More on the preview's panel, turns the page).
  const TAG_PX = 410 / TAG.height, TAG_MAX = 1230, TAG_FOOT = 76
  const tagScratch = document.createElement('canvas').getContext('2d')
  let tagPage = 0, tagPages = 1, tagFor = null
  // a website's own popup on the tag, shared with the headset's card (siteCard.js)
  const siteCards = createSiteCard(() => { if (selected) drawTag() })
  let tagHits = [], tagFrom = 0, tabAt = 0            // what on the website's card can be pressed, and the page shown
  const _tq = new THREE.Quaternion(), _tl = new THREE.Vector3()
  /** Press what a dome direction lands on in the tag: a tab or button of the website's card, or a "What's here" row. */
  function pressTag(dir) {
    if (!tag.mesh.visible || !tagHits.length) return false
    _tl.copy(dir).applyQuaternion(_tq.copy(tag.mesh.quaternion).invert())
    const az = Math.atan2(_tl.x, -_tl.z) / RAD, el = Math.asin(clamp(_tl.y, -1, 1)) / RAD
    if (Math.abs(az) > TAG.width / 2 || Math.abs(el) > TAG.height / 2) return false
    const px = (az / TAG.width + 0.5) * tag.canvas.width, py = (0.5 - el / TAG.height) * tag.canvas.height + tagFrom
    let best = null, bestD = 30 * 30                  // a near miss still presses: tabs are small on a dome
    for (const b of tagHits) {
      const dx = Math.max(b.x - px, 0, px - b.x - b.w), dy = Math.max(b.y - py, 0, py - b.y - b.h), dd = dx * dx + dy * dy
      if (dd < bestD) { bestD = dd; best = b }
    }
    if (best) pressHit(best.id)
    return true                                        // on the tag: never a click on the map behind it
  }
  function pressHit(id) {
    if (id.startsWith('choose:') && chooser) {
      const c = chooser, at = Number(id.slice(7))
      c.choices[at]?.().then((card) => { if (card && chooser === c) { c.at = at; select(card, false, true) } }).catch(() => {})
    } else if (id.startsWith('dom:')) { tagPage = 0; siteCards.press(id) }
  }
  /** The next tab of the website's card, for a presenter with no pointer. */
  function nextTab() {
    const tabs = tagHits.filter((b) => b.id.startsWith('dom:') && b.tab)
    if (!tabs.length) return
    tabAt = (tabAt + 1) % tabs.length; pressHit(tabs[tabAt].id)
  }
  function sizeTag(H) {
    const { canvas } = tag
    if (canvas.height === H) return
    canvas.height = H
    TAG.height = H / TAG_PX
    tag.mesh.geometry.dispose()
    tag.mesh.geometry = domePatch((-TAG.width / 2) * RAD, (TAG.width / 2) * RAD, (-TAG.height / 2) * RAD, (TAG.height / 2) * RAD, LABEL_RADIUS)
    tag.mesh.geometry.computeBoundingSphere()
    tag.texture.dispose()                              // a texture's size is fixed once it is on the card
  }
  /** What the tag says, as blocks: each draws itself at `y` and returns where it ends. */
  function tagBlocks(f, x, w) {
    const blocks = []
    blocks.push((c, y) => {
      c.fillStyle = f.reading ? f.properties.color : rampColor(d.color_ramp, f.properties.value)
      c.beginPath(); c.arc(x + 24, y + 58, 24, 0, Math.PI * 2); c.fill()
      c.strokeStyle = '#fff'; c.lineWidth = 4; c.stroke()
      c.fillStyle = '#fff'; c.font = `700 62px ${FONT}`
      return wrapText(c, f.properties.label, x + 70, y + 78, w - 70, 70, 2) - 40
    })
    if (f.reading) {
      for (const sec of f.sections) blocks.push((c, y) => {
        c.fillStyle = 'rgba(255,255,255,0.16)'; c.fillRect(x, y, w, 2); y += 52
        c.fillStyle = 'rgba(255,255,255,0.72)'; c.font = `600 38px ${FONT}`
        y = wrapText(c, sec.head, x, y, w, 46, 2) + 8
        c.fillStyle = '#fff'; c.font = `700 50px ${FONT}`
        y = wrapText(c, [sec.big, sec.alt].filter(Boolean).join(' · '), x, y, w, 58, 3) - 8
        if (sec.meta) { c.fillStyle = 'rgba(255,255,255,0.7)'; c.font = `400 34px ${FONT}`; y = wrapText(c, sec.meta, x, y, w, 42, 4) }
        if (sec.choices?.length && sec.picks?.length) {    // "What's here": the items at this spot, numbered
          y += 6
          sec.picks.forEach((p, k) => {
            c.fillStyle = 'rgba(255,255,255,0.66)'; c.font = `400 30px ${FONT}`; fitText(c, `${k + 1}  ${p.layer}`, x, y + 30, w, 30)
            c.fillStyle = '#fff'; c.font = `600 40px ${FONT}`; fitText(c, p.title || p.layer, x + 40, y + 78, w - 40, 40, 600)
            y += 100
          })
        }
        c.fillStyle = 'rgba(255,255,255,0.6)'; c.font = `400 30px ${FONT}`
        for (const l of sec.links) y = wrapText(c, `Source: ${l.label.replace(/ ↗$/, '')}`, x, y, w, 38, 1)
        return y - 14
      })
    } else {
      blocks.push((c, y) => {
        y += 44
        for (const row of f.properties.details) {
          c.font = `400 44px ${FONT}`
          c.fillStyle = 'rgba(255,255,255,0.66)'; c.fillText(row.name, x, y)
          c.fillStyle = '#fff'; fitText(c, row.value, x + 190, y, w - 190, 44)
          y += 56
        }
        return y - 40
      })
    }
    return blocks
  }
  function drawTag() {
    const f = selected
    if (!f) return
    const fresh = tagFor !== f.id
    if (fresh) { tagFor = f.id; tagPage = 0 }
    const W = 1024, x = 44, w = W - 88
    const sc = siteCards.of(f)
    if (fresh) { tabAt = 0; tagHits = [] }
    if (sc && fresh) for (const ms of [900, 2500, 5000]) setTimeout(() => { if (selected === f) drawTag() }, ms)   // its photos and little map arrive late
    if (sc?.ready) {
      // the website's card itself, a page of it at a time
      const room = TAG_MAX - TAG_FOOT, total = siteCards.height()
      tagPages = Math.max(1, Math.ceil(total / room)); tagPage %= tagPages
      const from = tagPage * room, body = Math.min(room, total - from)
      const H = Math.round(Math.max(410, body + TAG_FOOT))
      sizeTag(H)
      const { ctx } = tag
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, W, H); ctx.shadowBlur = 0; ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left'
      ctx.save()
      roundRect(ctx, 0, 0, W, H, 40); ctx.clip()
      ctx.fillStyle = 'rgba(8, 11, 18, 0.92)'; ctx.fillRect(0, 0, W, H)
      ctx.beginPath(); ctx.rect(0, 0, W, H - TAG_FOOT); ctx.clip()
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H - TAG_FOOT)
      tagHits = siteCards.paint(ctx, from); tagFrom = from
      ctx.restore()
      ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 4; roundRect(ctx, 2, 2, W - 4, H - 4, 38); ctx.stroke()
      ctx.fillStyle = 'rgba(255,255,255,0.8)'
      const list = chooser && (chooser.at < 0 ? `N opens the first of ${chooser.picks.length}` : `Item ${chooser.at + 1} of ${chooser.picks.length} · N next · P back`)
      fitText(ctx, [tagPages > 1 ? `Page ${tagPage + 1} of ${tagPages} · M for more` : '', list || ''].filter(Boolean).join(' · ') || f.properties.details[f.properties.details.length - 1]?.value || '', x, H - 26, w, 36)
      tag.texture.needsUpdate = true; dirty = true
      return
    }
    tagHits = []
    const blocks = tagBlocks(f, x, w)
    // measure each block, then fill pages greedily
    tagScratch.textBaseline = 'alphabetic'; tagScratch.textAlign = 'left'
    const heights = blocks.map((b) => b(tagScratch, 0)), room = TAG_MAX - TAG_FOOT - 24
    const pages = [[]]
    let used = 0
    heights.forEach((h, i) => {
      if (used && used + h > room) { pages.push([]); used = 0 }
      pages[pages.length - 1].push(i); used += h
    })
    tagPages = pages.length; tagPage %= tagPages
    const mine = pages[tagPage], body = mine.reduce((a, i) => a + heights[i], 0)
    const H = Math.round(Math.max(410, Math.min(TAG_MAX, 24 + body + TAG_FOOT)))
    sizeTag(H)
    const { ctx } = tag
    ctx.clearRect(0, 0, W, H); ctx.shadowBlur = 0; ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left'
    ctx.fillStyle = 'rgba(8, 11, 18, 0.84)'; roundRect(ctx, 0, 0, W, H, 40); ctx.fill()
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 4; roundRect(ctx, 2, 2, W - 4, H - 4, 38); ctx.stroke()
    let y = 24
    for (const i of mine) y = blocks[i](ctx, y)
    ctx.fillStyle = 'rgba(255,255,255,0.7)'
    const list = chooser && (chooser.at < 0 ? `N opens the first of ${chooser.picks.length}` : `Item ${chooser.at + 1} of ${chooser.picks.length} · N next · P back`)
    const foot = tagPages > 1 ? `Page ${tagPage + 1} of ${tagPages} · M for more${list ? ` · ${list}` : ''}` : list ? list
      : f.reading ? f.properties.details[f.properties.details.length - 1]?.value || '' : `Source: ${f.properties.source_text || d.credit.text}`
    fitText(ctx, foot, x, H - 34, w, 36)
    tag.texture.needsUpdate = true; dirty = true
  }

  /** The layers, the point switch or the range changed: say so on the labels and the preview's panel. */
  function refresh() { drawLeft(); drawRight(); textKey = ''; textAt = 0; texted.z = NaN; if (vr) vr.stale = true }
  const unhear = lay?.subscribe?.(refresh)

  // ─── Time ─────────────────────────────────────────────────────────────────
  const clock = createClock(d, { loop: !!options.loop })
  let status = 'loading'
  let wantPlay = !!options.play
  const meter = createMeter()
  let textAt = 0, textKey = ''
  /** The map zoom level at the place in focus, on the websites' scale. */
  function zoomLevel() {
    focusDir(_f)
    if (!inside) _f.negate()                            // toward the globe, from the middle of the dome
    return globeScene.zoomLevel(ORIGIN, _f, earthPxPerRad())
  }
  const texted = { z: NaN, t: NaN, n: -1, playing: false, speed: 0, status: '', fps: '' }
  function refreshText(ms) {
    if (ms - textAt < 200) return
    // formatting a date is slow: only when what the line says could have changed
    const n = globeScene.visibleCount, fps = SHOW_FPS ? meter.text : '', z = Math.round(zoomLevel() * 10) / 10
    const rc = layerClock()
    if (rc) {
      const lead = lay?.player?.lead, range = hooks.range?.()
      const key = `${rc.t}|${rc.playing}|${rc.speed}|${lead?.id}|${range}|${z}|${fps}`
      if (key === textKey) return
      textKey = key; textAt = ms; texted.t = NaN
      const meta = rc.tape.metaAt(rc.t)
      const day = new Date(meta.valid_ms).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
      shownText.date = rc.daily ? day : `${day} · ${new Date(meta.valid_ms).toISOString().slice(11, 16)} UTC`
      const how = rc.playing ? `playing ${rc.speed}×` : rc.atLive ? 'latest' : 'paused'
      shownText.line = `${fps || `${lead?.name || 'Layers'}${range === 'year' ? ' · past year' : ''} · ${how}`} · z${z.toFixed(1)}`
      drawMiddle()
      return
    }
    if (z === texted.z && clock.t === texted.t && n === texted.n && clock.playing === texted.playing && clock.speed === texted.speed && status === texted.status && fps === texted.fps) return
    texted.z = z; texted.t = clock.t; texted.n = n; texted.playing = clock.playing; texted.speed = clock.speed; texted.status = status; texted.fps = fps
    textAt = ms
    const live = clock.live
    // a site with no point layer and no layer in time has no date to show
    const date = hooks.noPoints ? '' : timeLabel({ at: clock.t / 1000, hours: clock.windowMs / HOUR, timeZone: LOCAL_ZONE })
    const count = n.toLocaleString('en-US')
    const line = fps ? fps
      : !pointsOn() ? (layersOn().map((l) => l.name).join(', ') || 'No layers on')     // the point layer is off: no count to give
      : status === 'loading' ? 'Loading…'
      : status === 'error' ? `Could not load ${d.title.toLowerCase()} from ${d.credit.text}`
      : live ? `${count} shown from the past ${days(d.default_window_days)}`
      : `${count} shown from these ${d.playback.trail_hours} hours${clock.playing ? ` · playing ${clock.speed}×` : ' · paused'}`
    const key = `${date}|${line} · z${z.toFixed(1)}`
    if (key === textKey) return
    textKey = key; shownText.date = date; shownText.line = `${line} · z${z.toFixed(1)}`
    drawMiddle()
  }

  // ─── Selection ────────────────────────────────────────────────────────────
  let chooser = null                 // a "What's here" list: { card, picks, at } while it or one of its items is on show
  function select(f, face = true, fromList = false) {
    selected = f || null
    if (!selected) siteCards.drop()
    const sec = selected?.sections?.[0]
    if (sec?.choices?.length && sec.picks?.length) chooser = { card: selected, choices: sec.choices, picks: sec.picks, at: -1 }
    else if (!fromList) chooser = null
    globeScene.select(selected?.id ?? null)
    if (selected?.reading) { const [lon, lat] = selected.geometry.coordinates; globeScene.place = { id: selected.id, lon, lat } }
    tag.mesh.visible = false; leader.visible = false
    dirty = true
    if (selected) {
      drawTag()
      if (face) {
        const [lon, lat] = selected.geometry.coordinates
        flyTo(turnFor(lon, lat, _qt))                                          // to the front, north-up
      }
    }
    hooks.onSelect?.(selected)
  }
  const _stepList = []
  /** Step to the next (+1) or previous (-1) significant item on show, by time. The first press picks the newest. */
  function step(dir) {
    if (chooser) {                                         // several items at one spot: step through them, then back to the list
      const c = chooser, n = c.choices.length
      const at = c.at < 0 ? (dir > 0 ? 0 : n - 1) : c.at + dir
      if (at < 0 || at >= n) { c.at = -1; select(c.card, false); return }
      c.choices[at]().then((card) => { if (card && chooser === c) { c.at = at; select(card, false, true) } }).catch(() => {})
      return
    }
    const sig = d.significant_value ?? d.value_range[0]
    const state = globeScene.aState.array
    _stepList.length = 0
    for (let i = 0; i < globeScene.count; i++) {
      const f = globeScene.features[i]
      if (state[i * 2] > 0 && f.properties.value >= sig) _stepList.push(f)
    }
    if (!_stepList.length) return
    _stepList.sort((a, b) => Date.parse(a.properties.time) - Date.parse(b.properties.time))
    const at = selected ? _stepList.findIndex((f) => f.id === selected.id) : -1
    select(_stepList[at < 0 ? _stepList.length - 1 : (at + dir + _stepList.length) % _stepList.length])
  }
  const _m = new THREE.Vector3(), _n = new THREE.Vector3(), _c = new THREE.Vector3()
  /** Keep the selection's label beside its marker as the globe turns; hide it when the marker goes around the back. */
  let tagOn = false
  function placeTag() {
    // outside, the tag sits upright at the front, under the globe, and the globe rises to make room for it
    const lift = selected && !inside ? TAG.height + 2 : 0
    if (lift !== tagLift) { tagLift = lift; placeGlobe(); dirty = true }
    if (!selected) return
    const local = globeScene.directionOf(selected.id, _m)
    if (!local) { tag.mesh.visible = false; leader.visible = false; return }
    globe.updateMatrixWorld()
    globe.localToWorld(_m.copy(local).multiplyScalar(1.004))                  // where the marker is
    _c.copy(_m).normalize()                                                   // the direction to it from the dome's center
    // outside: on the near side of the globe. inside: where the zoomed picture puts it, above the dome's edge.
    const shown = inside ? toDome(_c, _c) : _c
    const facing = !shown ? -1 : inside ? _c.y - 0.04 : -_n.copy(_m).sub(globe.position).normalize().dot(_c) - 0.12
    const on = facing > 0 && (globeScene.ring.visible || !!selected.reading)   // a reading has no marker to ring
    tag.mesh.visible = on; leader.visible = on
    if (on !== tagOn) { tagOn = on; dirty = true }
    if (!on) return
    if (inside) _m.copy(_c); else _m.normalize()
    const el = Math.asin(clamp(_m.y, -1, 1)) / RAD, az = Math.atan2(_m.x, -_m.z) / RAD
    // beside the marker and level with it, low enough on the dome to read upright; a short tag sits a little above
    const lowest = BAND.el + BAND.height + TAG.height / 2, highest = Math.max(lowest, 72 - TAG.height / 2)
    let tagEl = clamp(TAG.height > 20 ? el : el + 9, lowest, highest)
    let tagAz = az + (TAG.width / 2 + 5) / Math.max(0.35, Math.cos(tagEl * RAD))
    if (!inside) { tagAz = view.az; tagEl = LABELS_TOP + TAG.height / 2 }   // at the front, between the words and the globe
    dirOf(tagAz, tagEl, _c)
    uprightAt(_c, tag.mesh.quaternion)
    // the leader runs from the marker to the label's near bottom corner
    _n.set(-Math.sin((TAG.width / 2) * RAD) * Math.cos((TAG.height / 2) * RAD), -Math.sin((TAG.height / 2) * RAD), -Math.cos((TAG.width / 2) * RAD) * Math.cos((TAG.height / 2) * RAD))
      .applyQuaternion(tag.mesh.quaternion)
    leaderPoints[0] = _m.x * LABEL_RADIUS; leaderPoints[1] = _m.y * LABEL_RADIUS; leaderPoints[2] = _m.z * LABEL_RADIUS
    leaderPoints[3] = _n.x * LABEL_RADIUS; leaderPoints[4] = _n.y * LABEL_RADIUS; leaderPoints[5] = _n.z * LABEL_RADIUS
    leader.geometry.attributes.position.needsUpdate = true
  }

  // ─── Controls: keyboard and gamepad ───────────────────────────────────────
  const held = new Set()
  const speedNow = () => layerClock()?.speed ?? clock.speed
  const playingNow = () => layerClock()?.playing ?? clock.playing
  /** Step the time by hand: one frame of the layers' history, or a quarter of the point layer's trail. */
  function stepTime(dir) {
    const rc = layerClock()
    if (rc) { rc.stepFrames(dir); return }
    clock.playing = false; clock.held = 0
    clock.t = clamp(clock.t + dir * Math.max(HOUR, clock.trailMs / 4), clock.min, clock.now)
  }
  const actions = {
    play: () => { const rc = layerClock(); rc ? rc.toggle() : clock.toggle() },
    speed: (x) => { clock.setSpeed(x); layerClock()?.setSpeed(x) },
    cycleSpeed: () => actions.speed(speedNow() === 1 ? 2 : speedNow() === 2 ? 4 : 1),
    now: () => { const rc = layerClock(); rc ? rc.toLive() : clock.goLive() },
    back: () => stepTime(-1),
    forward: () => stepTime(1),
    /** The short history or the past year, for a layer that keeps both. */
    range: () => { const r = hooks.range?.(); if (r) hooks.onRange?.(r === 'year' ? 'short' : 'year') },
    tab: () => nextTab(),
    more: () => { if (selected && tagPages > 1) { tagPage = (tagPage + 1) % tagPages; drawTag() } },
    next: () => step(1),
    previous: () => step(-1),
    clear: () => select(null),
    auto: () => { view.auto = !view.auto },
    north: () => northUp(),
    reset: () => { fly.on = false; Object.assign(view, home); placeGlobe(); turnFor((options.home || HOME).lon, (options.home || HOME).lat, earth); select(null) },
  }
  const KEY_ACTIONS = { ' ': 'play', '[': 'back', ']': 'forward', y: 'range', m: 'more', t: 'tab', n: 'next', '.': 'next', p: 'previous', ',': 'previous', r: 'auto', u: 'north', Home: 'now', Escape: 'clear', 0: 'reset' }
  const HOLD_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '+', '=', '-', '_', 'PageUp', 'PageDown'])
  const onKeyDown = (ev) => {
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return
    const key = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key
    if (HOLD_KEYS.has(key)) { held.add(key); ev.preventDefault(); return }
    if (ev.repeat) return
    if (key === '1' || key === '2' || key === '4') { actions.speed(Number(key)); return }
    const a = KEY_ACTIONS[key]
    if (a) { actions[a](); ev.preventDefault() }
  }
  const onKeyUp = (ev) => { held.delete(ev.key.length === 1 ? ev.key.toLowerCase() : ev.key) }
  const onBlur = () => held.clear()
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('blur', onBlur)

  // Gamepad buttons act once per press. One list of "was down" flags per pad slot, made once.
  const wasDown = [0, 1, 2, 3, 4, 5].map(() => new Array(20).fill(false))
  const move = { spin: 0, tilt: 0, zoom: 0, raise: 0 }
  const stick = (v) => (Math.abs(v) < STICK_DEAD ? 0 : v)
  function pressed(slot, pad, index) {
    const down = !!pad.buttons[index]?.pressed, was = wasDown[slot][index]
    wasDown[slot][index] = down
    return down && !was
  }
  let leaveHeld = 0
  function readPads(dt) {
    // a headset's controllers (the preview in VR): right stick spins, left stick zooms
    const session = renderer.xr.isPresenting ? renderer.xr.getSession() : null
    if (session) {
      let grips = 0, slot = 0
      for (const src of session.inputSources) {
        const pad = src.gamepad
        // only held controllers: a bare hand also reports buttons, but they are its pinch and the system's gestures
        if (!pad || slot > 1 || inputKind(src) !== 'controller') continue
        const rightHand = src.handedness !== 'left'
        if (rightHand) { move.spin += stick(pad.axes[2] || 0); move.tilt -= stick(pad.axes[3] || 0) } else move.zoom -= stick(pad.axes[3] || 0)
        if (pressed(slot, pad, 0)) actions[rightHand ? 'next' : 'previous']()
        if (pressed(slot, pad, 4)) actions.play()
        if (pressed(slot, pad, 5)) actions.auto()
        if (pressed(slot, pad, 3)) actions.north()                           // press the thumbstick in
        if (pad.buttons[1]?.pressed) grips++
        slot++
      }
      if (vr) { vr.mesh.visible = slot === 0; move.zoom += vr.zoomHeld }   // the hands' panel shows when no controller is held
      leaveHeld = grips >= 2 ? leaveHeld + dt : 0
      if (leaveHeld > 1) { leaveHeld = 0; session.end() }                    // both grips for a second leaves VR
      return
    }
    const pads = navigator.getGamepads ? navigator.getGamepads() : null
    if (!pads) return
    for (let i = 0; i < pads.length && i < 4; i++) {
      const pad = pads[i]
      if (!pad || !pad.connected) continue
      const slot = i + 2
      move.spin += stick(pad.axes[0] || 0); move.tilt -= stick(pad.axes[1] || 0); move.zoom -= stick(pad.axes[3] || 0)
      if (pressed(slot, pad, 0)) actions.play()
      if (pressed(slot, pad, 1)) actions.auto()
      if (pressed(slot, pad, 2)) actions.cycleSpeed()
      if (pressed(slot, pad, 3)) actions.now()
      if (pressed(slot, pad, 4) || pressed(slot, pad, 14)) actions.previous()
      if (pressed(slot, pad, 5) || pressed(slot, pad, 15)) actions.next()
      if (pressed(slot, pad, 9)) actions.reset()
      if (pressed(slot, pad, 8) || pressed(slot, pad, 10)) actions.north()
    }
  }
  function steer(dt, ms) {
    move.spin = 0; move.tilt = 0; move.zoom = 0; move.raise = 0
    if (held.has('ArrowRight')) move.spin += 1
    if (held.has('ArrowLeft')) move.spin -= 1
    if (held.has('ArrowUp')) move.tilt += 1
    if (held.has('ArrowDown')) move.tilt -= 1
    if (held.has('+') || held.has('=')) move.zoom += 1
    if (held.has('-') || held.has('_')) move.zoom -= 1
    if (held.has('PageUp')) move.raise += 1
    if (held.has('PageDown')) move.raise -= 1
    readPads(dt)
    vrHands()
    const turning = move.spin || move.tilt || !!grab || !!vr?.dragging
    if (turning) fly.on = false
    if (fly.on) {
      const k = Math.min(1, (ms - fly.start) / FLY_MS), e = k * k * (3 - 2 * k)
      earth.copy(fly.from).slerp(fly.to, e)
      if (k >= 1) fly.on = false
    }
    const fine = inside ? 1 / view.zoom : clamp(DEFAULTS.size / view.size, 0.3, 1.2)   // slower when zoomed in or when the globe is large
    const side = inside ? 1 : -1
    // spin: around the Earth's own poles, wherever they now point. tilt: around the dome's left-to-right line at the focus.
    let spin = move.spin * SPIN_RATE * fine * dt
    if (view.auto && !selected && !turning) spin -= AUTO_RATE * dt            // a selection holds the globe still
    if (spin) earth.multiply(_qt.setFromAxisAngle(Y, side * spin * RAD))
    if (move.tilt) {
      _up.copy(Y).addScaledVector(_g, -Y.dot(_g)).normalize(); _right.crossVectors(_g, _up)
      earth.premultiply(_qt.setFromAxisAngle(_right, -side * move.tilt * TILT_RATE * fine * dt * RAD))
    }
    if (spin || move.tilt) earth.normalize()
    if (inside) view.zoom = clamp(view.zoom * (1 + move.zoom * ZOOM_RATE * dt), ZOOM_MIN, zoomMax)
    else view.size = clamp(view.size * (1 + move.zoom * ZOOM_RATE * dt), SIZE_MIN, SIZE_MAX)
    view.el = clamp(view.el + move.raise * RAISE_RATE * dt, EL_MIN, EL_MAX)
  }

  // Pointer. Drag turns the Earth on any axis: the spot you grab follows the pointer. Wheel zooms.
  // In the preview, Shift-drag (or a drag that starts off the dome) looks around, and Shift-wheel widens the view.
  const el = renderer.domElement
  let drag = null, grab = null
  const _ray = new THREE.Raycaster(), _ndc = new THREE.Vector2(), _ball2 = new THREE.Sphere(new THREE.Vector3(0, SPRING_HEIGHT, 0), DOME_RADIUS)
  const _hit = new THREE.Vector3(), _d1 = new THREE.Vector3(), _ax = new THREE.Vector3(), _e0 = new THREE.Vector3(), _e1 = new THREE.Vector3()
  /** The dome direction under the pointer, or null when the pointer is off the dome. */
  function domeDirAt(ev, out) {
    const box = el.getBoundingClientRect()
    if (pv) {
      _ndc.set(((ev.clientX - box.left) / box.width) * 2 - 1, -((ev.clientY - box.top) / box.height) * 2 + 1)
      pv.camera.updateMatrixWorld()
      _ray.setFromCamera(_ndc, pv.camera)
      // the far crossing of the dome's sphere: the seat is inside it
      const o = _ray.ray.origin, dir = _ray.ray.direction
      _hit.copy(o).sub(_ball2.center)
      const bq = _hit.dot(dir), cq = _hit.lengthSq() - DOME_RADIUS * DOME_RADIUS, disc = bq * bq - cq
      if (disc < 0) return null
      out.copy(_hit).addScaledVector(dir, -bq + Math.sqrt(disc)).normalize()
      return out.y < -0.02 ? null : out
    }
    const rad = Math.min(box.width, box.height) / 2
    const px = (ev.clientX - (box.left + box.width / 2)) / rad, py = -(ev.clientY - (box.top + box.height / 2)) / rad
    const r = Math.hypot(px, py)
    if (r > 1) return null
    const half = fishUniforms.uHalfFov.value
    const theta = lens === 1 ? 2 * Math.asin(r * Math.sin(half / 2)) : lens === 2 ? 2 * Math.atan(r * Math.tan(half / 2))
      : lens === 3 ? Math.asin(r * Math.sin(Math.min(half, Math.PI / 2))) : r * half
    const k = r > 1e-6 ? Math.sin(theta) / r : 0
    return out.set(px * k, Math.cos(theta), py * k)
  }
  const onDown = (ev) => {
    if (renderer.xr.isPresenting) return
    const d0 = ev.shiftKey || ev.button === 2 ? null : domeDirAt(ev, _d1)
    if (d0) grab = { dir: d0.clone(), x: ev.clientX, y: ev.clientY, at: performance.now() }
    else if (pv) drag = { x: ev.clientX, y: ev.clientY }
    else return
    el.setPointerCapture?.(ev.pointerId); el.style.cursor = 'grabbing'
  }
  const onMove = (ev) => {
    if (grab) {
      const d1 = domeDirAt(ev, _d1)
      if (!d1) return
      const angle = grab.dir.angleTo(d1)
      if (angle < 1e-5) return
      _ax.crossVectors(grab.dir, d1).normalize()
      // Inside, the map is on the dome and follows the pointer one for one (less when zoomed in). Outside, the near
      // side of a small globe is under the pointer: it turns the other way round its center, and further.
      if (inside) earth.premultiply(_qt.setFromUnitVectors(toEarth(grab.dir, _e0), toEarth(d1, _e1))).normalize()   // the place under the pointer stays under it
      else earth.premultiply(_qt.setFromAxisAngle(_ax, -angle / Math.max(0.15, Math.sin((view.size / 2) * RAD)))).normalize()
      grab.dir.copy(d1)
      return
    }
    if (!drag) return
    const k = pv.camera.fov / (container.clientHeight || 1)
    pv.look.yaw += (ev.clientX - drag.x) * k; pv.look.pitch = clamp(pv.look.pitch + (ev.clientY - drag.y) * k, -20, 89)
    drag.x = ev.clientX; drag.y = ev.clientY
  }
  const idleCursor = pv ? 'grab' : ''                  // the projector page keeps its hidden pointer
  const onUp = (ev) => {
    // a click that did not drag: the marker there, or what the layers show at that place
    if (grab && ev && Math.hypot(ev.clientX - grab.x, ev.clientY - grab.y) <= 6 && performance.now() - grab.at < 600) {
      const dir = domeDirAt(ev, _d1)
      if (dir) pickDome(dir)
    }
    drag = null; grab = null; el.style.cursor = idleCursor
  }
  const onWheel = (ev) => {
    ev.preventDefault()
    if (pv && ev.shiftKey) { pv.camera.fov = clamp(pv.camera.fov + (ev.deltaY || ev.deltaX) * 0.05, 35, 110); pv.camera.updateProjectionMatrix(); return }
    const k = Math.exp(-ev.deltaY * 0.0015)
    if (inside) view.zoom = clamp(view.zoom * k, ZOOM_MIN, zoomMax)
    else view.size = clamp(view.size * k, SIZE_MIN, SIZE_MAX)
  }
  const onMenu = (ev) => ev.preventDefault()
  el.addEventListener('pointerdown', onDown)
  el.addEventListener('pointermove', onMove)
  el.addEventListener('pointerup', onUp)
  el.addEventListener('pointercancel', onUp)
  el.addEventListener('wheel', onWheel, { passive: false })
  el.addEventListener('contextmenu', onMenu)
  el.style.cursor = idleCursor

  // ─── The preview in a headset, with bare hands ───────────────────────────
  // A small panel beside you, shown when no controller is held: every control a controller's buttons give, as a
  // button to pinch. A pinch on the dome itself selects the quake it lands on. Where a pinch points is read when
  // it closes (on Apple Vision Pro that is where you are looking); see docs/briefs/vr-hand-input-build-brief.md.
  let vr = null
  if (pv) {
    const canvas = document.createElement('canvas')
    // with a layer list the panel grows downward: a row to step the time, then a switch for each layer
    const switches = lay ? (lay.catalog?.length ?? 23) + (hooks.onTogglePoints ? 1 : 0) : 0    // the list may still be loading
    const tall = 560 + (switches ? 150 + Math.ceil(switches / 3) * 84 + 20 : 0), heightM = (0.34 * tall) / 560
    canvas.width = 1024; canvas.height = tall
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace; texture.generateMipmaps = false; texture.minFilter = THREE.LinearFilter
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.62, heightM), new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }))
    mesh.position.set(-0.62, 1.32 - heightM / 2, -0.8)                 // its top stays where the short panel's was; mesh.rotation.y = 0.6
    mesh.visible = false
    pv.root.add(mesh)
    vr = { canvas, ctx: canvas.getContext('2d'), texture, mesh, widthM: 0.62, heightM, buttons: [], inverse: new THREE.Matrix4(),
      zoomHeld: 0, zoomSrc: null, origin: new THREE.Vector3(), dir: new THREE.Vector3(), playing: null, speed: 0,
      dragging: false, span: 0, hint: true, mark: null,
      // up to two held pinches: where each began (for a select) and the dome direction it last pointed at (for a drag)
      pins: [0, 1].map(() => ({ src: null, has: false, o0: new THREE.Vector3(), d0: new THREE.Vector3(), dome: new THREE.Vector3(), o: new THREE.Vector3(), d: new THREE.Vector3(), pos: new THREE.Vector3() })) }
    // a small ring where a pinch lands, since a pinch draws no ray on Apple Vision Pro
    vr.mark = new THREE.Mesh(new THREE.RingGeometry(0.6, 1, 32), new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0, depthTest: false, depthWrite: false }))
    vr.mark.renderOrder = 20; vr.mark.visible = false
    pv.scene.add(vr.mark)
  }
  function drawVrPanel() {
    const { ctx, canvas } = vr, W = canvas.width, H = canvas.height
    const playing = playingNow(), speed = speedNow()
    vr.buttons = []; vr.playing = playing; vr.speed = speed; vr.stale = false
    ctx.clearRect(0, 0, W, H)
    ctx.fillStyle = 'rgba(10, 14, 23, 0.9)'; roundRect(ctx, 0, 0, W, H, 40); ctx.fill()
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)'; ctx.lineWidth = 3; roundRect(ctx, 2, 2, W - 4, H - 4, 38); ctx.stroke()
    ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'center'
    const button = (id, label, bx, by, bw, on, bh = 110, hue = '#fbbf24') => {
      ctx.fillStyle = on ? hue : 'rgba(255,255,255,0.12)'; roundRect(ctx, bx, by, bw, bh, 22); ctx.fill()
      ctx.strokeStyle = 'rgba(255,255,255,0.3)'; ctx.lineWidth = 2; roundRect(ctx, bx, by, bw, bh, 22); ctx.stroke()
      let size = bh > 90 ? 40 : 30; ctx.font = `600 ${size}px ${FONT}`
      while (size > 18 && ctx.measureText(label).width > bw - 20) { size -= 2; ctx.font = `600 ${size}px ${FONT}` }
      ctx.fillStyle = on ? '#111827' : '#fff'; ctx.fillText(label, bx + bw / 2, by + bh / 2 + size * 0.36)
      vr.buttons.push({ id, x: bx, y: by, w: bw, h: bh })
    }
    button('play', playing ? 'Pause' : 'Play', 40, 40, 220, false)
    button('speed:1', '1×', 284, 40, 130, speed === 1); button('speed:2', '2×', 434, 40, 130, speed === 2); button('speed:4', '4×', 584, 40, 130, speed === 4)
    button('now', 'Now', 738, 40, 246, false)
    button('previous', 'Previous', 40, 174, 220, false); button('next', 'Next', 284, 174, 220, false)
    button('north', 'North up', 528, 174, 220, false)
    button('zoom:out', '−', 772, 174, 96, false); button('zoom:in', '+', 888, 174, 96, false)
    button('auto', 'Auto-spin', 40, 308, 220, false); button('clear', 'Clear', 284, 308, 220, false)
    if (selected && tagPages > 1) button('more', 'More', 528, 308, 186, false)
    button('exit', 'Leave VR', 738, 308, 246, false)
    if (lay?.catalog) {
      // step the time, the year range where the leading layer keeps one, then the layer switches
      button('back', 'Earlier', 40, 560, 220, false); button('forward', 'Later', 284, 560, 220, false)
      const range = hooks.range?.()
      if (range) { button('range:short', 'Recent', 528, 560, 220, range !== 'year'); button('range:year', '1 year', 764, 560, 220, range === 'year') }
      const list = hooks.onTogglePoints ? [{ id: '', name: d.title, hue: rampColor(d.color_ramp, (d.value_range[0] + d.value_range[1]) / 2) }, ...lay.catalog] : lay.catalog
      const bw = (W - 80 - 40) / 3
      list.forEach((l, i) => {
        const on = l.id ? lay.isOn(l.id) : pointsOn(), busy = l.id ? lay.isLoading(l.id) : false
        button(l.id ? `layer:${l.id}` : 'points', busy ? `${l.name}…` : l.name, 40 + (i % 3) * (bw + 20), 710 + Math.floor(i / 3) * 84, bw, on, 70, l.hue)
      })
    }
    if (vr.hint) {                                       // until the first pinch that does something
      ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.font = `500 30px ${FONT}`
      ctx.fillText('Pinch to select  ·  Pinch and drag to spin  ·  Both hands to resize', W / 2, 492)
    }
    ctx.textAlign = 'left'
    vr.texture.needsUpdate = true
  }
  const _vo = new THREE.Vector3(), _vd = new THREE.Vector3(), _vp = new THREE.Vector3(), _pickRay = new THREE.Ray()
  /** The panel button a ray lands on or nearest to (a pinch is not exact), '' for bare panel, null for a miss. */
  function vrButtonAt(origin, dir) {
    _vo.copy(origin).applyMatrix4(vr.inverse); _vd.copy(dir).transformDirection(vr.inverse)
    if (Math.abs(_vd.z) < 1e-6) return null
    const k = -_vo.z / _vd.z
    if (k <= 0) return null
    _vp.copy(_vo).addScaledVector(_vd, k)
    const hw = vr.widthM / 2, hh = vr.heightM / 2
    if (Math.abs(_vp.x) > hw + 0.02 || Math.abs(_vp.y) > hh + 0.02) return null
    const px = ((_vp.x + hw) / vr.widthM) * vr.canvas.width, py = ((hh - _vp.y) / vr.heightM) * vr.canvas.height
    let best = '', bestD = 36 * 36
    for (let i = 0; i < vr.buttons.length; i++) {
      const b = vr.buttons[i]
      const dx = Math.max(b.x - px, 0, px - b.x - b.w), dy = Math.max(b.y - py, 0, py - b.y - b.h), d = dx * dx + dy * dy
      if (d < bestD) { bestD = d; best = b.id }
    }
    return best
  }
  /** Where a ray meets the dome, as a direction from the dome's center, or null off the dome. */
  function vrDomeDir(origin, dir, out) {
    _vo.copy(origin); _vo.y -= SPRING_HEIGHT + pv.root.position.y            // from the dome sphere's center
    const bq = _vo.dot(dir), cq = _vo.lengthSq() - DOME_RADIUS * DOME_RADIUS, disc = bq * bq - cq
    if (disc < 0) return null
    out.copy(_vo).addScaledVector(dir, -bq + Math.sqrt(disc)).normalize()   // the far crossing: you are inside it
    return out.y < -0.02 ? null : out
  }
  /** Select what lies along a direction from the dome's center: a marker, else a reading of the layers at that place. */
  function pickDome(dir) {
    if (pressTag(dir)) return true
    _pickRay.origin.set(0, 0, 0); toEarth(dir, _pickRay.direction)
    const r = Math.abs(globe.scale.y)
    const f = globeScene.pick(_pickRay, inside ? PINCH_ANGLE / view.zoom : (PINCH_ANGLE * (GLOBE_DISTANCE - r)) / r)
    if (f) { select(f); return true }
    const place = hooks.onPlace && globeScene.placeAt(_pickRay)
    if (place) hooks.onPlace(place.lon, place.lat, inside ? Math.max(0.15, 0.6 / view.zoom) : 0.6, zoomLevel())
    return !!place
  }
  /** Select the quake a ray from the hand lands on, where it meets the dome. */
  function vrPick(origin, dir) {
    if (!vrDomeDir(origin, dir, _vp)) return
    if (pickDome(_vp)) vrGestured()
  }
  function vrGestured() { if (vr.hint) { vr.hint = false; drawVrPanel() } }
  function vrMark(point) {
    vr.mark.position.copy(point)
    vr.mark.scale.setScalar(point.distanceTo(vr.origin) * 0.011)
    vr.mark.material.opacity = 1; vr.mark.visible = true
  }
  /** A pose as a ray. False when the headset gives no pose. */
  function rayOf(pose, origin, dir) {
    if (!pose) return false
    const m = pose.transform.matrix
    origin.set(m[12], m[13], m[14]); dir.set(-m[8], -m[9], -m[10]).normalize()
    return true
  }
  const onVrSelectStart = (ev) => {
    const src = ev.inputSource
    if (inputKind(src) === 'controller') return            // controllers keep their own buttons
    if (!rayOf(ev.frame?.getPose(src.targetRaySpace, renderer.xr.getReferenceSpace()), vr.origin, vr.dir)) return
    const id = vr.mesh.visible ? vrButtonAt(vr.origin, vr.dir) : null
    if (id !== null) vrMark(vr.mesh.localToWorld(_vp))      // _vp: where the ray met the panel
    if (id === 'zoom:in' || id === 'zoom:out') { vr.zoomHeld = id === 'zoom:in' ? 1 : -1; vr.zoomSrc = src; vrGestured(); return }
    if (id === 'exit') { renderer.xr.getSession()?.end(); return }
    if (id && id.startsWith('speed:')) { actions.speed(Number(id.slice(6))); vrGestured(); return }
    if (id && id.startsWith('layer:')) { lay.setLayer(id.slice(6), !lay.isOn(id.slice(6))); vrGestured(); return }
    if (id === 'points') { hooks.onTogglePoints?.(); vrGestured(); return }
    if (id && id.startsWith('range:')) { if (hooks.range?.() !== id.slice(6)) actions.range(); vrGestured(); return }
    if (id) { actions[id]?.(); vrGestured(); return }
    if (id === '') return
    const pin = !vr.pins[0].src ? vr.pins[0] : !vr.pins[1].src ? vr.pins[1] : null
    if (!pin) return
    pin.src = src; pin.o0.copy(vr.origin); pin.d0.copy(vr.dir)
    pin.has = !!vrDomeDir(vr.origin, vr.dir, pin.dome)
    if (pin.has) vrMark(_vp.copy(pin.dome).multiplyScalar(DOME_RADIUS * 0.98).setY(_vp.y + SPRING_HEIGHT + pv.root.position.y))
  }
  const onVrSelectEnd = (ev) => {
    const src = ev.inputSource
    if (vr.zoomSrc === src) { vr.zoomSrc = null; vr.zoomHeld = 0; return }
    const pin = vr.pins[0].src === src ? vr.pins[0] : vr.pins[1].src === src ? vr.pins[1] : null
    if (!pin) return
    pin.src = null
    vr.span = 0
    const other = vr.pins[0].src || vr.pins[1].src
    if (!vr.dragging && !other) vrPick(pin.o0, pin.d0)      // it never moved: a select
    if (!other) vr.dragging = false
  }
  /** Each frame in a headset: a held pinch that has moved drags the Earth; two zoom by the distance between them. */
  const _dome1 = new THREE.Vector3()
  function vrHands() {
    if (!vr || !renderer.xr.isPresenting) return
    const [p, q] = vr.pins
    if (!p.src && !q.src) return
    const frame = renderer.xr.getFrame(), ref = renderer.xr.getReferenceSpace()
    if (!frame || !ref) return
    for (const pin of vr.pins) {
      if (!pin.src) continue
      pin.ok = rayOf(frame.getPose(pin.src.targetRaySpace, ref), pin.o, pin.d)
      const held = pin.src.gripSpace ? frame.getPose(pin.src.gripSpace, ref) : null      // where the pinch is held
      if (held) pin.pos.copy(held.transform.position); else pin.pos.copy(pin.o)
    }
    if (p.src && q.src) {
      const span = p.pos.distanceTo(q.pos)
      if (vr.span > 1e-4 && span > 1e-4) {
        const f = span / vr.span
        if (inside) view.zoom = clamp(view.zoom * f, ZOOM_MIN, zoomMax)
        else view.size = clamp(view.size * f, SIZE_MIN, SIZE_MAX)
        if (!vr.dragging) { vr.dragging = true; vrGestured() }
      }
      vr.span = span
      for (const pin of vr.pins) if (pin.ok) pin.has = !!vrDomeDir(pin.o, pin.d, pin.dome)   // so nothing jumps when one lets go
      return
    }
    vr.span = 0
    const pin = p.src ? p : q
    if (!pin.ok || !vrDomeDir(pin.o, pin.d, _dome1)) return
    if (!pin.has) { pin.dome.copy(_dome1); pin.has = true; return }
    const angle = pin.dome.angleTo(_dome1)
    if (!vr.dragging) {
      if (angle < 0.035 && pin.pos.distanceTo(pin.o0) < PINCH_DEAD * 4) return            // still a select: about 2 degrees
      vr.dragging = true; vrGestured()
    } else if (angle > 1e-5) {
      _ax.crossVectors(pin.dome, _dome1).normalize()
      // as the mouse drag does: inside the map follows the hand; outside the near side of the globe is under it
      earth.premultiply(_qt.setFromAxisAngle(_ax, inside ? angle / view.zoom : -angle / Math.max(0.15, Math.sin((view.size / 2) * RAD)))).normalize()   // near enough for a hand
    }
    pin.dome.copy(_dome1)
  }

  const onSessionStart = () => {
    const session = renderer.xr.getSession()
    preferSteadyRate(session); meter.reset(); hooks.onSession?.(true)
    watchInputs(session)
    if (!vr) return
    vr.zoomHeld = 0; vr.zoomSrc = null; vr.dragging = false; vr.span = 0; vr.pins[0].src = vr.pins[1].src = null; vr.mark.visible = false
    pv.root.updateMatrixWorld(true)
    vr.inverse.copy(vr.mesh.matrixWorld).invert()
    drawVrPanel()
    session.addEventListener('selectstart', onVrSelectStart)
    session.addEventListener('selectend', onVrSelectEnd)
  }
  const onSessionEnd = () => { if (vr) { vr.mesh.visible = false; vr.mark.visible = false; vr.zoomHeld = 0; vr.zoomSrc = null; vr.dragging = false; vr.pins[0].src = vr.pins[1].src = null } meter.reset(); layout(); hooks.onSession?.(false) }
  renderer.xr.addEventListener('sessionstart', onSessionStart)
  renderer.xr.addEventListener('sessionend', onSessionEnd)

  drawLeft(); drawRight(); drawMiddle()
  placeGlobe()

  // ─── Drawing the dome picture ─────────────────────────────────────────────
  const labels = [left, middle, right, tag]
  const frustum = new THREE.Frustum(), _pm = new THREE.Matrix4(), _ball = new THREE.Sphere()
  /** Does anything on the dome fall inside this cube face? An empty face is not drawn. */
  const _look = new THREE.Vector3()
  const looksDown = cubeFaces.map((cam) => cam.getWorldDirection(_look).y < -0.9)
  function faceNeeded(cam, i) {
    if (inside) return !(looksDown[i] && fov <= 180)
    frustum.setFromProjectionMatrix(_pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse))
    _ball.center.copy(globe.position); _ball.radius = Math.abs(globe.scale.y) * 1.07      // the globe and its glow
    return frustum.intersectsSphere(_ball)
  }
  function labelNeeded(cam) {
    frustum.setFromProjectionMatrix(_pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse))
    for (let i = 0; i < labels.length; i++) {
      const mesh = labels[i].mesh
      if (!mesh.visible) continue
      _ball.copy(mesh.geometry.boundingSphere).applyMatrix4(mesh.matrixWorld)
      if (frustum.intersectsSphere(_ball)) return true
    }
    return false
  }
  const _clear = new THREE.Color()
  /** The Earth: into the cube, or zoomed in past TELE_AT into the telephoto picture. Then the words into their own cube. */
  function drawCube() {
    scene.updateMatrixWorld()
    const tele = inside && view.zoom >= TELE_AT
    fishUniforms.uMode.value = !inside || view.zoom === 1 ? 0 : tele ? 2 : 1
    fishUniforms.uFocus.value.copy(_g); fishUniforms.uZoom.value = view.zoom
    if (tele) {
      const A = reachNow() * 1.02, tanA = Math.tan(A)
      // as sharp at its middle as the dome is there, and no larger than the card allows
      const want = Math.min(4096, renderer.capabilities.maxTextureSize, Math.max(512, Math.ceil((2 * earthPxPerRad() * tanA) / 256) * 256))
      if (teleTarget.width !== want) teleTarget.setSize(want, want)
      uprightAt(_g, teleCamera.quaternion)
      teleCamera.fov = (2 * A) / RAD; teleCamera.updateProjectionMatrix(); teleCamera.updateMatrixWorld(true)
      fishUniforms.uTanA.value = tanA
      fishUniforms.uTeleR.value.set(1, 0, 0).applyQuaternion(teleCamera.quaternion)
      fishUniforms.uTeleU.value.set(0, 1, 0).applyQuaternion(teleCamera.quaternion)
      renderer.setRenderTarget(teleTarget); renderer.render(scene, teleCamera)
    } else {
      for (let i = 0; i < 6; i++) {
        if (faceNeeded(cubeFaces[i], i)) { renderer.setRenderTarget(cubeTarget, i); renderer.render(scene, cubeFaces[i]); faceDrawn[i] = true }
        else if (faceDrawn[i]) { renderer.setRenderTarget(cubeTarget, i); renderer.clear(); faceDrawn[i] = false }   // it had something last time
      }
    }
    labelScene.updateMatrixWorld()
    renderer.getClearColor(_clear)
    const alpha = renderer.getClearAlpha()
    renderer.setClearColor(0x000000, 0)                  // clear behind the words: the Earth shows through
    for (let i = 0; i < 6; i++) {
      if (labelNeeded(labelFaces[i])) { renderer.setRenderTarget(labelTarget, i); renderer.render(labelScene, labelFaces[i]); labelDrawn[i] = true }
      else if (labelDrawn[i]) { renderer.setRenderTarget(labelTarget, i); renderer.clear(); labelDrawn[i] = false }
    }
    renderer.setClearColor(_clear, alpha)
  }
  /** The scene into the cube, then the cube into the fisheye (to the screen, or to the preview's texture). */
  function drawDome() {
    const target = renderer.getRenderTarget(), xr = renderer.xr.enabled
    renderer.xr.enabled = false
    drawCube()
    if (pv) { fishUniforms.uCenter.value.set(pv.fishSize / 2, pv.fishSize / 2); fishUniforms.uRadius.value = pv.fishSize / 2 }
    renderer.setRenderTarget(pv ? pv.target : null)
    renderer.render(fishScene, fishCamera)
    renderer.setRenderTarget(target)
    renderer.xr.enabled = xr
  }

  // ─── The frame ────────────────────────────────────────────────────────────
  let last = 0, frame = 0, sceneVersion = -1
  const applied = { t: NaN, playing: false, speed: 1 }
  const ORIGIN = new THREE.Vector3()                   // the audience: the dome's center
  const placedQ = new THREE.Quaternion(2, 2, 2, 2)       // never a real rotation, so the first frame places the globe
  const placed = { el: NaN, az: NaN, size: NaN, zoom: NaN }
  renderer.setAnimationLoop((ms) => {
    const dt = last ? Math.min(0.1, (ms - last) / 1000) : 0
    last = ms
    frame++
    meter.tick(ms)
    steer(dt, ms)
    if (!placedQ.equals(earth) || view.el !== placed.el || view.az !== placed.az || view.size !== placed.size || view.zoom !== placed.zoom) {
      placed.zoom = view.zoom; placed.el = view.el; placed.az = view.az; placed.size = view.size
      placeGlobe()
      placedQ.copy(earth)
      dirty = true
    }
    if (wantPlay && status === 'ready') { wantPlay = false; clock.play() }
    clock.tick(dt * 1000)
    // hand the moment to the scene only when it moved, so a still globe rewrites no markers
    if (clock.t !== applied.t || clock.playing !== applied.playing || clock.speed !== applied.speed) {
      applied.t = clock.t; applied.playing = clock.playing; applied.speed = clock.speed
      clock.apply(globeScene)
      dirty = true
    }
    if (globeScene.version !== sceneVersion) { sceneVersion = globeScene.version; dirty = true }
    if (globeScene.animating) dirty = true
    // the tiles to load: inside, the region about the focus that the zoomed dome shows, at the dome's sharpness there
    if (globeScene.tiles) {
      if (inside) globeScene.setViewer(ORIGIN, _g, Math.min(Math.PI, reachNow() * 1.1), earthPxPerRad())
      else globeScene.setViewer(ORIGIN, Y, (fov / 2) * RAD + 0.12, earthPxPerRad())
    }
    globeScene.update(ms / 1000)
    placeTag()
    refreshText(ms)
    // In a headset the dome picture is redrawn on every other frame; your view of the dome is still drawn on all of them.
    if (dirty && !(renderer.xr.isPresenting && (frame & 1))) { drawDome(); dirty = false }
    if (!pv) return
    if (renderer.xr.isPresenting && (vr.stale || playingNow() !== vr.playing || speedNow() !== vr.speed)) drawVrPanel()
    if (vr.mark.visible) {
      vr.mark.material.opacity -= dt * 1.6
      if (vr.mark.material.opacity <= 0) vr.mark.visible = false
      else if (renderer.xr.isPresenting) vr.mark.lookAt(renderer.xr.getCamera().getWorldPosition(_dome1))
    }
    if (!renderer.xr.isPresenting) pv.camera.rotation.set(pv.look.pitch * RAD, pv.look.yaw * RAD, 0)   // the picture follows the drag
    renderer.render(pv.scene, pv.camera)
  })

  return {
    renderer,
    clock,
    view,
    preview,
    inside,
    get zoomLevel() { return zoomLevel() },
    /** Zoom to a map zoom level (the website's scale), within the dome's limits. */
    zoomTo(level) { const z = zoomLevel(); if (Number.isFinite(z)) { view.zoom = clamp(view.zoom * 2 ** (level - z), ZOOM_MIN, zoomMax); dirty = true } },
    focus,
    fov,
    lens: LENSES[lens],
    select,
    step,
    actions,
    refresh,
    /** 'loading' | 'ready' | 'error', for the line under the date. */
    setStatus(next) { status = next; textAt = 0 },
    meter,
    get presenting() { return renderer.xr.isPresenting },
    /** The preview can be entered in a headset; the fisheye itself cannot. */
    async supported() {
      if (!pv || !navigator.xr?.isSessionSupported) return false
      try { return await navigator.xr.isSessionSupported('immersive-vr') } catch { return false }
    },
    /** Must be called from a click or tap. Throws an Error whose `step` says how far it got, as the headset output does. */
    async enterVR() {
      let session
      try {
        session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: sessionFeatures() })
      } catch (err) { err.step = 'request'; throw err }
      try {
        let space = 'local-floor'
        try { await session.requestReferenceSpace('local-floor') } catch { space = 'local' }
        pv.root.position.y = space === 'local' ? -EYE_HEIGHT : 0
        renderer.xr.setReferenceSpaceType(space)
        await renderer.xr.setSession(session)
      } catch (err) {
        err.step = 'start'
        try { await session.end() } catch { /* already closed */ }
        throw err
      }
    },
    debug: { rig, tag, left, middle, right, cubeTarget, pv, fishUniforms, faceDrawn, get hands() { return vr } },
    dispose() {
      disposed = true
      unhear?.()
      siteCards.drop()
      labelTarget.dispose(); teleTarget.dispose()
      renderer.setAnimationLoop(null)
      try { renderer.xr.getSession()?.end() } catch { /* not in a session */ }
      renderer.xr.removeEventListener('sessionstart', onSessionStart)
      renderer.xr.removeEventListener('sessionend', onSessionEnd)
      ro.disconnect()
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
      el.removeEventListener('pointerdown', onDown)
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerup', onUp)
      el.removeEventListener('pointercancel', onUp)
      el.removeEventListener('wheel', onWheel)
      el.removeEventListener('contextmenu', onMenu)
      labelScene.remove(rig)
      scene.background = backgroundBefore
      globeScene.setInside(false)
      for (const l of [left, middle, right, tag]) { l.mesh.geometry.dispose(); l.mesh.material.dispose(); l.texture.dispose() }
      leader.geometry.dispose(); leader.material.dispose()
      cubeTarget.dispose()
      fishQuad.geometry.dispose(); fishQuad.material.dispose()
      if (vr) { vr.texture.dispose(); vr.mark.geometry.dispose(); vr.mark.material.dispose() }
      if (pv) { pv.target.dispose(); pv.root.traverse((o) => { o.geometry?.dispose(); o.material?.dispose() }) }
      renderer.dispose()
      el.remove()
    },
  }
}
