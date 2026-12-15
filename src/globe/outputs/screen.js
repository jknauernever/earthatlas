/**
 * Screen output: one camera on an ordinary display (laptop, phone, and the page a headset browser shows before
 * "Enter VR"). It owns the renderer, the camera and the controls; the scene (../scene/GlobeScene.js) is shared
 * with the headset and dome outputs and is not changed here.
 *
 *   drag            spin the globe (finer the closer you are)
 *   wheel / pinch   zoom, smooth and damped
 *   click / tap     select a marker (nothing needs hover)
 *
 * Inside view (`inside: true`): the camera sits at the globe's center and looks outward. Drag turns your head,
 * the wheel narrows or widens the view.
 */
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { lonLatToVec3 } from '../scene/GlobeScene.js'
import { createHeadset } from './headset.js'

const FOV = 35
const HOME_DISTANCE = 4.6      // globe radii from the center: the whole Earth with room around it
const MIN_DISTANCE = 1.18      // roughly regional scale; the Earth image has no more detail than this
const MAX_DISTANCE = 9
const TILED_MIN_DISTANCE = 1.004   // with a tiled Earth: about 25 km up, where its finest tiles are sharp
const MAP_MIN_DISTANCE = 1.00002  // a site that opens on its own map place (/shoreline): about 130 m up, street level, as its website zooms
const HOME = { lon: -150, lat: 18 }   // the Pacific rim, where most of any month's quakes are
const INSIDE_FOV = 75, INSIDE_FOV_MIN = 25, INSIDE_FOV_MAX = 100
const INSIDE_DISTANCE = 0.01   // the camera orbits this close to the center, looking across it at the far side

export function createScreenOutput({ container, globeScene, onSelect, earthUrls, headsetHooks = {}, inside = false, home = null }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.domElement.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;outline:none'
  container.appendChild(renderer.domElement)

  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 50)
  let insideFov = INSIDE_FOV
  /** Where the camera sits to look at a point on the globe (given in the globe's own space). */
  const seatFor = (local, out) => (inside
    ? globeScene.globe.localToWorld(out.copy(local)).normalize().multiplyScalar(-INSIDE_DISTANCE)   // across the center from it
    : out.copy(local).normalize().multiplyScalar(HOME_DISTANCE))
  /** The opening seat: over the site's own place at its own map zoom when it names one (layers/index.js `home`). */
  const seatHome = () => {
    const at = home || HOME
    seatFor(lonLatToVec3(at.lon, at.lat), camera.position)
    if (!home?.zoom || inside || !globeScene.tiles) return
    const dir = camera.position.clone().normalize(), look = dir.clone().negate(), eye = new THREE.Vector3()
    const focal = (container.clientHeight || 800) / (2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2)))
    let lo = home?.zoom ? MAP_MIN_DISTANCE : TILED_MIN_DISTANCE, hi = HOME_DISTANCE
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2
      if (globeScene.zoomLevel(eye.copy(dir).multiplyScalar(mid), look, focal) > home.zoom) lo = mid; else hi = mid
    }
    camera.position.copy(dir).multiplyScalar(hi)
  }
  seatHome()

  const controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true
  controls.dampingFactor = 0.08
  controls.enablePan = false
  controls.zoomSpeed = 0.55
  controls.minDistance = inside ? INSIDE_DISTANCE : MIN_DISTANCE
  controls.maxDistance = inside ? INSIDE_DISTANCE : MAX_DISTANCE
  controls.enableZoom = !inside

  // The Earth image: 4K where the device can hold it, 2K otherwise (a small phone, an old GPU).
  const big = renderer.capabilities.maxTextureSize >= 4096 && Math.max(window.screen.width, window.screen.height) * (window.devicePixelRatio || 1) > 1400
  const loader = new THREE.TextureLoader()
  let disposed = false
  loader.load(big ? earthUrls.large : earthUrls.small, (tex) => {
    if (disposed) { tex.dispose(); return }
    tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
    globeScene.setEarthTexture(tex)
  })

  // Room taken by the page's own furniture (left panel, time bar), so the globe sits in the space you can see.
  const inset = { left: 0, bottom: 0 }
  const size = { w: 1, h: 1 }
  function layout() {
    const w = container.clientWidth || 1, h = container.clientHeight || 1
    size.w = w; size.h = h
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    // a portrait phone: pull the home view back so the globe fits the width
    camera.fov = inside ? insideFov : w < h ? Math.min(70, 2 * THREE.MathUtils.radToDeg(Math.atan(Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * (h / w) * 0.92))) : FOV
    camera.setViewOffset(w, h, -inset.left / 2, inset.bottom / 2, w, h)
    camera.updateProjectionMatrix()
  }
  const ro = new ResizeObserver(layout)
  ro.observe(container)
  layout()

  // Click or tap selects; a drag does not.
  const raycaster = new THREE.Raycaster()
  const ndc = new THREE.Vector2()
  const rayAt = (ev) => {
    const r = renderer.domElement.getBoundingClientRect()
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1)
    raycaster.setFromCamera(ndc, camera)
    return raycaster.ray
  }
  // a few pixels, as an angle on the globe
  const tolerance = (px) => (px * 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * (inside ? 1 : camera.position.length() - 1)) / size.h
  let down = null
  const onDown = (ev) => { down = { x: ev.clientX, y: ev.clientY, at: performance.now() } }
  const onUp = (ev) => {
    if (!down) return
    const moved = Math.hypot(ev.clientX - down.x, ev.clientY - down.y), held = performance.now() - down.at
    down = null
    if (moved > 6 || held > 600) return
    const ray = rayAt(ev), reach = tolerance(ev.pointerType === 'touch' ? 20 : 9)
    const f = globeScene.pick(ray, reach), place = f ? null : globeScene.placeAt(ray)
    // not a marker: what the layers that are on show at that place (the page answers with a card, or clears it)
    if (place && headsetHooks.onPlace) headsetHooks.onPlace(place.lon, place.lat, (reach * 180) / Math.PI)
    else onSelect?.(f)
  }
  let lastHover = 0
  const onMove = (ev) => {
    if (ev.pointerType !== 'mouse' || ev.buttons) return
    const now = performance.now()
    if (now - lastHover < 60) return
    lastHover = now
    renderer.domElement.style.cursor = globeScene.pick(rayAt(ev), tolerance(6)) ? 'pointer' : 'grab'
  }
  const el = renderer.domElement
  el.addEventListener('pointerdown', onDown)
  el.addEventListener('pointerup', onUp)
  el.addEventListener('pointermove', onMove)
  el.style.cursor = 'grab'
  const onWheel = (ev) => {
    if (!inside) return
    ev.preventDefault()
    insideFov = Math.max(INSIDE_FOV_MIN, Math.min(INSIDE_FOV_MAX, insideFov + ev.deltaY * 0.05))
    layout()
  }
  el.addEventListener('wheel', onWheel, { passive: false })

  // A short flight to a point on the globe (used when a marker is selected off to the side).
  const fly = { on: false, from: new THREE.Vector3(), to: new THREE.Vector3(), start: 0, ms: 700 }
  controls.addEventListener('start', () => { fly.on = false })

  // The same renderer and scene in a headset (./headset.js). While a session runs, it draws the frame.
  const headset = createHeadset({ renderer, camera, controls, globeScene,
    hooks: { ...headsetHooks, onSelect, onSession: (on) => { if (!on) layout(); headsetHooks.onSession?.(on) } } })

  const _look = new THREE.Vector3()
  const tiled = !!globeScene.tiles                    // a tiled Earth has detail to zoom into
  const deep = tiled && !!home?.zoom                  // zooms as far as the site's own map does
  if (tiled && !inside) controls.minDistance = deep ? MAP_MIN_DISTANCE : TILED_MIN_DISTANCE
  renderer.setAnimationLoop((ms) => {
    if (tiled) globeScene.tiles.stretch = headset.presenting ? globeScene.tiles.stretchVR : 1     // the flat page never stretches a tile
    if (headset.presenting) { headset.frame(ms); return }
    const d = camera.position.length()
    if (tiled) {
      const half = THREE.MathUtils.degToRad(camera.fov / 2)
      camera.getWorldDirection(_look)
      globeScene.setViewer(camera.position, _look, Math.atan(Math.tan(half) * Math.hypot(1, camera.aspect)) + 0.3, (size.h * renderer.getPixelRatio()) / (2 * Math.tan(half)))
      if (!inside) {
        // close to the surface: slower zoom, and a near plane that stays in front of the ground
        const height = d - 1
        controls.zoomSpeed = Math.max(deep ? 0.00002 : 0.05, Math.min(0.55, height * (deep && height < 0.004 ? 2.4 : 1.2)))
        const near = Math.max(deep ? 0.000006 : 0.0004, Math.min(0.05, height * 0.4))
        if (near !== camera.near) { camera.near = near; camera.updateProjectionMatrix() }
      }
    }
    if (fly.on) {
      const k = Math.min(1, (ms - fly.start) / fly.ms), e = k * k * (3 - 2 * k)
      camera.position.copy(fly.from).normalize().lerp(fly.to, e).setLength(d)
      if (k >= 1) fly.on = false
    }
    if (inside) {
      controls.rotateSpeed = -0.45 * (insideFov / INSIDE_FOV)                                  // the picture follows the drag
      globeScene.setMarkerScale(Math.max(0.4, Math.min(1.2, insideFov / INSIDE_FOV)))
    } else {
      controls.rotateSpeed = Math.max(deep ? 0.00001 : tiled ? 0.0015 : 0.06, Math.min(1, (d - 1) / (HOME_DISTANCE - 1)) * 0.9)   // fine control up close
      globeScene.setMarkerScale(Math.max(tiled ? 0.03 : 0.28, Math.min(1.15, Math.pow((d - 1) / (HOME_DISTANCE - 1), 0.6))))
    }
    controls.update()
    globeScene.update(ms / 1000)
    renderer.render(globeScene.scene, camera)
  })

  return {
    renderer,
    camera,
    headset,
    /** The map zoom level in view, on the websites' scale. */
    get zoomLevel() {
      if (headset.presenting) return headset.zoomLevel
      camera.getWorldDirection(_look)
      return globeScene.zoomLevel(camera.position, _look, size.h / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))))
    },
    /** Space covered on the left (an open panel) and the bottom (the time bar), in CSS pixels. */
    setInset(left, bottom) {
      if (inset.left === left && inset.bottom === bottom) return
      inset.left = left; inset.bottom = bottom
      layout()
    },
    /** Turn the globe so a feature faces the viewer, keeping the zoom. Only when it is well off center. */
    face(id) {
      const dir = globeScene.directionOf(id, fly.to)
      if (!dir) return
      seatFor(dir, fly.to).normalize()
      if (fly.to.angleTo(camera.position) < (inside ? 0.3 : 0.5)) return
      fly.from.copy(camera.position); fly.start = performance.now(); fly.on = true
    },
    home() {
      seatHome()
      controls.update()
    },
    dispose() {
      disposed = true
      headset.dispose()
      renderer.setAnimationLoop(null)
      ro.disconnect()
      el.removeEventListener('pointerdown', onDown)
      el.removeEventListener('pointerup', onUp)
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('wheel', onWheel)
      controls.dispose()
      renderer.dispose()
      el.remove()
    },
  }
}
