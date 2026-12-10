/**
 * Screen output: one camera on an ordinary display (laptop, phone, and the page a headset browser shows before
 * "Enter VR"). It owns the renderer, the camera and the controls; the scene (../scene/GlobeScene.js) is shared
 * with the headset and dome outputs and is not changed here.
 *
 *   drag            spin the globe (finer the closer you are)
 *   wheel / pinch   zoom, smooth and damped
 *   click / tap     select a marker (nothing needs hover)
 */
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { lonLatToVec3 } from '../scene/GlobeScene.js'
import { createHeadset } from './headset.js'

const FOV = 35
const HOME_DISTANCE = 4.6      // globe radii from the center: the whole Earth with room around it
const MIN_DISTANCE = 1.18      // roughly regional scale; the Earth image has no more detail than this
const MAX_DISTANCE = 9
const HOME = { lon: -150, lat: 18 }   // the Pacific rim, where most of any month's quakes are

export function createScreenOutput({ container, globeScene, onSelect, earthUrls, headsetHooks = {} }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.domElement.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;outline:none'
  container.appendChild(renderer.domElement)

  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 50)
  lonLatToVec3(HOME.lon, HOME.lat, camera.position).multiplyScalar(HOME_DISTANCE)

  const controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true
  controls.dampingFactor = 0.08
  controls.enablePan = false
  controls.zoomSpeed = 0.55
  controls.minDistance = MIN_DISTANCE
  controls.maxDistance = MAX_DISTANCE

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
    camera.fov = w < h ? Math.min(70, 2 * THREE.MathUtils.radToDeg(Math.atan(Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * (h / w) * 0.92))) : FOV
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
  const tolerance = (px) => (px * 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * (camera.position.length() - 1)) / size.h
  let down = null
  const onDown = (ev) => { down = { x: ev.clientX, y: ev.clientY, at: performance.now() } }
  const onUp = (ev) => {
    if (!down) return
    const moved = Math.hypot(ev.clientX - down.x, ev.clientY - down.y), held = performance.now() - down.at
    down = null
    if (moved > 6 || held > 600) return
    onSelect?.(globeScene.pick(rayAt(ev), tolerance(ev.pointerType === 'touch' ? 20 : 9)))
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

  // A short flight to a point on the globe (used when a marker is selected off to the side).
  const fly = { on: false, from: new THREE.Vector3(), to: new THREE.Vector3(), start: 0, ms: 700 }
  controls.addEventListener('start', () => { fly.on = false })

  // The same renderer and scene in a headset (./headset.js). While a session runs, it draws the frame.
  const headset = createHeadset({ renderer, camera, controls, globeScene,
    hooks: { ...headsetHooks, onSelect, onSession: (on) => { if (!on) layout(); headsetHooks.onSession?.(on) } } })

  renderer.setAnimationLoop((ms) => {
    if (headset.presenting) { headset.frame(ms); return }
    const d = camera.position.length()
    if (fly.on) {
      const k = Math.min(1, (ms - fly.start) / fly.ms), e = k * k * (3 - 2 * k)
      camera.position.copy(fly.from).normalize().lerp(fly.to, e).setLength(d)
      if (k >= 1) fly.on = false
    }
    controls.rotateSpeed = Math.max(0.06, Math.min(1, (d - 1) / (HOME_DISTANCE - 1)) * 0.9)   // fine control up close
    controls.update()
    globeScene.setMarkerScale(Math.max(0.28, Math.min(1.15, Math.pow((d - 1) / (HOME_DISTANCE - 1), 0.6))))
    globeScene.update(ms / 1000)
    renderer.render(globeScene.scene, camera)
  })

  return {
    renderer,
    camera,
    headset,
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
      if (dir.angleTo(camera.position) < 0.5) return
      fly.from.copy(camera.position); fly.start = performance.now(); fly.on = true
    },
    home() {
      lonLatToVec3(HOME.lon, HOME.lat, camera.position).multiplyScalar(HOME_DISTANCE)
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
      controls.dispose()
      renderer.dispose()
      el.remove()
    },
  }
}
