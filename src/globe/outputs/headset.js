/**
 * Headset output: the same scene (../scene/GlobeScene.js) through WebXR, on the screen output's renderer.
 * Step 4 of docs/briefs/vr-dome-output-plan.md. Built against Meta's Immersive Web Emulator; scale, comfort and
 * frame rate are judged only on a real headset.
 *
 *   the globe      floats in front of you at chest height, about 60 cm across
 *   grip           hold and move a hand to spin the globe; hold both and pull apart or together to resize it
 *   thumbstick     spins and tilts the globe (the fallback when grabbing is awkward)
 *   left stick     forward zooms in on the spot that controller points at, back zooms out. Zoomed out, the globe
 *                  floats in front of you; zoom in past its largest size and you are inside it; zoom back out past
 *                  full size and you are outside again. The same place stays in front of you through the change.
 *   left trigger   hold and move the hand to drag the Earth (as either grip does); a quick tap still selects
 *   North up       on the left panel, or press a thumbstick in: the Earth rights itself, the place ahead of you stays put
 *   trigger        point the ray at a circle to select it, or at a button on the panel to press it
 *   A or X         play / pause
 *
 * Inside view: the globe is several metres across and you stand at its center. Grip and move a hand to drag the
 * world around you; the thumbstick turns it. It is not resized. This is what Enter VR shows unless the page sets
 * `hooks.vrInside` to false (then the globe floats in front of you, as described above).
 *
 * Panels are canvases drawn into textures (no text library, nothing fetched): one on the left with the legend,
 * the time on show, playback and the source credit; one on the right with the selected item's details. They are
 * redrawn only when what they say changes. The frame loop allocates nothing.
 *
 * Everything here is the output's own. It is added to the scene when a session starts and removed when it ends,
 * and the globe group is put back exactly as the screen output left it.
 */
import * as THREE from 'three'
import { formatValue, rampColor } from '../contract/features.js'
import { SHOW_FPS, createMeter, preferSteadyRate } from './meter.js'
import { createMapScreen, SCREEN_MIN_ZOOM } from './mapScreen.js'
import { inputKind, sessionFeatures, watchInputs, tell, PINCH_ANGLE, PINCH_DEAD } from './xrInput.js'
import { placeAt, uprightTurn } from '../scene/orient.js'
import { lonLatToVec3 } from '../scene/GlobeScene.js'

const GLOBE_POS = new THREE.Vector3(0, 1.22, -0.95)   // metres from where you stand: chest height, arm's length
const GLOBE_RADIUS = 0.3
const RADIUS_MIN = 0.12, RADIUS_MAX = 0.9
const INSIDE_RADIUS = 3                               // metres: the inside view's globe, centered at head height
const INSIDE_HEIGHT = 1.4
const HEADSET_PX_PER_RAD = 1150                       // about 20 pixels a degree: what a Quest-class display shows
const INSIDE_DRAG = 1.6                               // radians the world turns per metre a gripping hand moves
const CLOSE_DRAG = 0.75                              // inside, a drag slows by zoom to this power: under 1, so a sweep moves more of the view the closer you are (Josh, 15 Dec 2026)
const DRAG_GAIN = 3                                   // a held grip or trigger moves the Earth this many times the hand's own travel (Josh, 10 Dec 2026: much faster)
const EYE_HEIGHT = 1.5                               // used only when the headset offers no floor-level space
const PICK_TOLERANCE = 0.035                          // globe radii: about a centimetre at the default size
const ZOOM_RATE = 2.6                                 // the zoom doubles in about a quarter of a second at full stick
const ZOOM_MAX = 3, ZOOM_MAX_TILED = 36               // how many times larger the inside globe may grow; a tiled Earth doubles this for each level finer than 10
const TABLE_AT = 10.5                                 // zoom in past this map zoom level and the view hands off to the map table
const FADE_OUT = 0.15, FADE_IN = 0.25                 // seconds: the dip to dark when zoom carries you between outside and inside
const STICK_RATE = 1.6                                // radians per second at full thumbstick
const STICK_DEAD = 0.15
const LOOSE_M = 0.02, LOOSE_PX = 36                  // a hand or a pinch may land this far off a panel, or off a button, and still press it
const BUTTON_ZOOM = 0.6                               // a held Zoom button, as a share of a full push of the zoom stick
let hinted = false                                    // the bare-hands hint has done its job on this page
const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif'

/** A flat panel whose face is a canvas. `draw(ctx, w, h)` paints it and may return clickable regions. */
function makePanel(widthM, heightM, pxW, pxH) {
  const canvas = document.createElement('canvas')
  canvas.width = pxW; canvas.height = pxH
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  // A panel is seen at about its own resolution, so it needs no smaller copies; making them on every redraw is a hitch in a headset.
  texture.generateMipmaps = false
  texture.minFilter = THREE.LinearFilter
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(widthM, heightM),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }))
  mesh.renderOrder = 5
  return { canvas, ctx: canvas.getContext('2d'), texture, mesh, widthM, heightM, buttons: [], inverse: new THREE.Matrix4() }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath()
}

/** Draw text wrapped to `maxW`; returns the y after the last line. */
function wrapText(ctx, text, x, y, maxW, lineH, maxLines = 4) {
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

export function createHeadset({ renderer, camera, controls, globeScene, hooks }) {
  renderer.xr.enabled = true
  const globe = globeScene.globe
  const scene = globeScene.scene

  const rig = new THREE.Group()                    // everything this output adds to the scene
  let yOffset = 0                                   // 0 with a floor-level space; -EYE_HEIGHT with a head-level one
  // A faint ring on the floor, so you are not standing in a void.
  const floor = new THREE.Mesh(new THREE.RingGeometry(1.5, 1.52, 96), new THREE.MeshBasicMaterial({ color: 0x3b4a66, transparent: true, opacity: 0.7 }))
  floor.rotation.x = -Math.PI / 2
  rig.add(floor)

  const info = makePanel(0.56, 0.56, 1024, 1024)
  const card = makePanel(0.56, 0.36, 1024, 660)
  // A reading of the layers at a place: as tall as it needs, up to this panel; past that it scrolls.
  const reading = makePanel(0.56, 0.78, 1024, 1430)
  const readPage = document.createElement('canvas'); readPage.width = 1024; readPage.height = 6000
  let readScroll = 0, readFor = null
  // The catalog's layers (layers/catalog.js), when the page lends them: switches, and a legend for each one on.
  const lay = hooks.layers || null
  const layers = makePanel(0.5, 0.62, 896, 1112)
  layers.mesh.rotation.y = 1.0
  layers.mesh.visible = !!lay
  rig.add(layers.mesh)
  let layersDirty = true
  lay?.subscribe(() => { layersDirty = true })
  info.mesh.rotation.y = 0.5
  card.mesh.rotation.y = -0.5
  card.mesh.visible = false
  reading.mesh.rotation.y = -0.5
  reading.mesh.visible = false
  rig.add(info.mesh, card.mesh, reading.mesh)
  /** The panels stand either side of the globe and step outward as it is made larger. */
  function placePanels(radius) {
    const x = Math.max(0.66, radius + 0.36)
    info.mesh.position.set(-x, 1.3 + yOffset, -0.82)
    card.mesh.position.set(x, 1.3 + yOffset, -0.82)
    reading.mesh.position.set(x, 1.3 + card.heightM / 2 - reading.heightM / 2 + yOffset, -0.82)   // tops level
    layers.mesh.position.set(-x - 0.4, 1.3 + yOffset, -0.47)      // beside the info panel, turned further toward you
    floor.position.y = yOffset
    rig.updateMatrixWorld(true)
    info.inverse.copy(info.mesh.matrixWorld).invert()
    card.inverse.copy(card.mesh.matrixWorld).invert()
    reading.inverse.copy(reading.mesh.matrixWorld).invert()
    layers.inverse.copy(layers.mesh.matrixWorld).invert()
  }
  placePanels(GLOBE_RADIUS)

  // Inputs: four slots, since a headset may report two tracked hands and two pinches at once. What sits in a slot
  // (a controller, a bare hand, a pinch) is read from the input itself, never from the slot's number.
  // A controller draws a ray and a small pointer; a tracked hand a faint ray; a pinch nothing. No models are fetched.
  const rayGeometry = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1)])
  const hands = [0, 1, 2, 3].map((i) => {
    const space = renderer.xr.getController(i)
    const grip = renderer.xr.getControllerGrip(i)          // where a pinch is held: a hand or pinch is dragged from here, not from its ray
    rig.add(grip)
    const line = new THREE.Line(rayGeometry, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75 }))
    line.scale.z = 2.5
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.05, 12), new THREE.MeshBasicMaterial({ color: 0xd1d5db }))
    tip.rotation.x = -Math.PI / 2
    space.add(line, tip)
    rig.add(space)
    const hand = { space, grip, point: space.position, line, source: null, kind: null, loose: false, grabbing: false, byTrigger: false, tapAt: 0, tapFrom: new THREE.Vector3(), prev: new THREE.Vector3(), over: null, wasA: false,
      origin: new THREE.Vector3(), dir: new THREE.Vector3(),
      pinning: false, holdId: null, pinFrom: new THREE.Vector3(), pinOrigin: new THREE.Vector3(), pinDir: new THREE.Vector3() }
    space.addEventListener('connected', (e) => {
      hand.source = e.data; hand.kind = inputKind(e.data); hand.loose = hand.kind !== 'controller'
      line.visible = hand.kind !== 'pinch'; tip.visible = hand.kind === 'controller'
      line.material.opacity = hand.kind === 'hand' ? 0.35 : 0.75
      if (hand.kind === 'controller') endHint()
    })
    // a slot is reused by whatever arrives next, so nothing is carried over
    space.addEventListener('disconnected', () => {
      hand.source = null; hand.kind = null; hand.loose = false; hand.point = space.position
      if (hand.grabbing) grabSpan = 0
      hand.grabbing = false; hand.byTrigger = false; hand.wasA = false; hand.wasStick = false; hand.zoomHeld = false
      hand.pinning = false; hand.holdId = null
    })
    // The right trigger selects. The left trigger grabs the Earth to move it (as either grip does); a quick left
    // tap with no movement still selects, and on a panel it presses the button.
    // A bare hand or a pinch takes its own path (pinchStart, pinchEnd), which ends in the same press and pick.
    const say = (what, src) => tell(`${what} slot ${i} · ${inputKind(src) ?? 'none'} ${src?.handedness ?? '?'} · slot holds ${hand.kind ?? 'none'} ${hand.source?.handedness ?? '?'} · over ${hand.over === null ? 'nothing' : hand.over || 'bare panel'} · ${tableOn() ? 'curved screen' : globeScene.inside ? 'inside' : 'outside'} · held: ${hands.map((h) => `${h.kind ?? '-'}${h.grabbing ? ' drag' : ''}${h.pinning ? ' pinch' : ''}`).join(', ')}`)
    space.addEventListener('selectstart', (e) => {
      if (inputKind(e.data) !== 'controller') { pinchStart(hand); say('pinch', e.data); return }
      if (hand.source?.handedness !== 'left') { onTrigger(hand); say('trigger (select)', e.data); return }
      aim(hand)
      if (hand.over) { onTrigger(hand); say('left trigger (button)', e.data); return }
      hand.grabbing = true; hand.byTrigger = true; hand.prev.copy(space.position); grabSpan = 0
      hand.tapAt = performance.now(); hand.tapFrom.copy(space.position)
      hand.sayFrom = globe.quaternion.clone()
      say('left trigger (drag)', e.data)
    })
    space.addEventListener('selectend', () => {
      if (hand.pinning || hand.holdId) { pinchEnd(hand); return }
      if (!hand.byTrigger) return
      tell(`left trigger released slot ${i} · hand moved ${(hand.tapFrom.distanceTo(space.position) * 100).toFixed(1)} cm · Earth turned ${hand.sayFrom ? (hand.sayFrom.angleTo(globe.quaternion) * 180 / Math.PI).toFixed(1) : '?'} degrees · ${tableOn() ? 'curved screen' : globeScene.inside ? 'inside' : 'outside'}`)
      hand.byTrigger = false; hand.grabbing = false; grabSpan = 0
      if (performance.now() - hand.tapAt < 350 && hand.tapFrom.distanceTo(space.position) < 0.015) onTrigger(hand)
    })
    space.addEventListener('squeezestart', (e) => { hand.grabbing = true; hand.prev.copy(space.position); grabSpan = 0; say('grip', e.data) })
    space.addEventListener('squeezeend', () => { hand.grabbing = false; grabSpan = 0 })
    return hand
  })
  let grabSpan = 0                                  // distance between two gripping hands when the pinch began
  let lastSpan = 0, edge = 1                        // two pinches: the distance a frame ago, and how far past a zoom limit they have pulled
  let grabRadius = GLOBE_RADIUS

  // ─── What the panels say (pushed by the page; redrawn only on change) ─────
  const meter = createMeter()
  let inputWatch = null                              // what inputs this session has reported (xrInput.js)
  let shownZoom = 0, zoomAt = 0
  let state = { title: '', pointsOn: true, descriptor: null, playing: false, speed: 1, timeLabel: '', countText: '', progress: 1, live: true, selected: null }
  let infoDirty = true, cardDirty = true
  // A website's own popup, drawn as that website draws it: its HTML is laid out off screen and painted into the
  // card by the clip recorder's HTML painter (lib/clipDomLayer.js), so the card is the website's, not a copy of it.
  let site = null                    // { id, host, root, off, layer, els }
  let siteAt = 0
  function dropSite() {
    if (!site) return
    try { if (typeof site.off === 'function') site.off() } catch { /* the card's own cleanup */ }
    site.layer?.dispose(); site.host.remove(); site = null
  }
  function siteCard(f) {
    const sec = f?.reading ? f.sections?.[0] : null
    if (!sec?.html) { dropSite(); return null }
    if (site?.id === f.id) return site
    dropSite()
    const host = document.createElement('div')
    host.setAttribute('aria-hidden', 'true')
    host.style.cssText = 'position:fixed;left:-30000px;top:0;width:512px;pointer-events:none;'
    const root = document.createElement('div')
    root.className = 'ea-site-card ea-vr-card'
    root.style.cssText = 'background:#fff;color:#111827;padding:14px;box-sizing:border-box;width:512px;'
    root.innerHTML = sec.html
    host.appendChild(root); document.body.appendChild(host)
    let off = null
    try { off = sec.mount?.(root) } catch { /* the card still shows without its tabs wired */ }
    const mine = site = { id: f.id, host, root, off, layer: null, els: [] }
    import('../../lib/clipDomLayer.js').then((m) => { if (site === mine) { mine.layer = m.createDomLayer(host, '.ea-vr-card'); cardDirty = true } }).catch(() => {})
    return site
  }
  let listCard = null                // the "What's here" list an item's card was opened from
  const fitLine = (c, text, tx, ty, max) => { let t = String(text || ''); if (c.measureText(t).width > max) { while (t.length > 1 && c.measureText(`${t}…`).width > max) t = t.slice(0, -1); t = `${t}…` } c.fillText(t, tx, ty) }
  let logoImg = null                 // a partner's logo for the panel title (state.logo)

  function drawInfo() {
    const { ctx, canvas } = info, d = state.descriptor, W = canvas.width, H = canvas.height
    info.buttons = []
    ctx.clearRect(0, 0, W, H)
    ctx.fillStyle = 'rgba(10, 14, 23, 0.9)'; roundRect(ctx, 0, 0, W, H, 44); ctx.fill()
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)'; ctx.lineWidth = 3; roundRect(ctx, 2, 2, W - 4, H - 4, 42); ctx.stroke()
    if (!d) return
    const x = 64, w = W - 128
    ctx.textBaseline = 'alphabetic'
    const points = state.pointsOn !== false             // a layers-first site may have its point layer off
    const clock = points || state.hasClock              // a layer with a history brings the player with it
    let tx = x
    if (logoImg?.complete && logoImg.naturalWidth) { const h = 70, lw = (h * logoImg.naturalWidth) / logoImg.naturalHeight; ctx.drawImage(logoImg, x, 44, lw, h); tx = x + lw + 26 }
    ctx.fillStyle = '#fff'; ctx.font = `700 ${tx > x ? 54 : 68}px ${FONT}`; ctx.fillText(state.title || d.title, tx, tx > x ? 100 : 122)
    ctx.fillStyle = 'rgba(255,255,255,0.82)'; ctx.font = `400 38px ${FONT}`; ctx.fillText(clock ? state.countText : 'Switch layers on the panel to your left', x, 182)
    // the map zoom level, small, as on the websites' maps
    ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.font = `600 26px ${FONT}`; ctx.textAlign = 'right'
    ctx.fillText(`z${shownZoom.toFixed(1)}`, 984, 76); ctx.textAlign = 'left'

    const button = (id, label, bx, by, bw, bh, on) => {
      ctx.fillStyle = on ? '#fbbf24' : 'rgba(255,255,255,0.12)'; roundRect(ctx, bx, by, bw, bh, 22); ctx.fill()
      ctx.strokeStyle = 'rgba(255,255,255,0.3)'; ctx.lineWidth = 2; roundRect(ctx, bx, by, bw, bh, 22); ctx.stroke()
      ctx.fillStyle = on ? '#111827' : '#fff'; ctx.font = `600 40px ${FONT}`; ctx.textAlign = 'center'
      ctx.fillText(label, bx + bw / 2, by + bh / 2 + 14); ctx.textAlign = 'left'
      info.buttons.push({ id, x: bx, y: by, w: bw, h: bh })
    }
    if (points) {
    // legend: the layer's ramp across its value range, then the size rule
    const [lo, hi] = d.value_range
    ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.font = `600 28px ${FONT}`; ctx.fillText((d.value_label || d.title).toUpperCase(), x, 258)
    const g = ctx.createLinearGradient(x, 0, x + w, 0)
    g.addColorStop(0, rampColor(d.color_ramp, lo))
    for (const [v, c] of d.color_ramp) if (v > lo && v < hi) g.addColorStop((v - lo) / (hi - lo), c)
    g.addColorStop(1, rampColor(d.color_ramp, hi))
    ctx.fillStyle = g; roundRect(ctx, x, 278, w, 34, 17); ctx.fill()
    ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.font = `400 34px ${FONT}`
    ctx.textAlign = 'left'; ctx.fillText(formatValue(d, lo), x, 358)
    ctx.textAlign = 'center'; ctx.fillText(formatValue(d, Math.round((lo + hi) / 2), 0), x + w / 2, 358)
    ctx.textAlign = 'right'; ctx.fillText(`${formatValue(d, hi, 0)}+`, x + w, 358)
    ctx.textAlign = 'left'
    let cx = x + 14
    for (const k of [0, 0.5, 1]) {
      const r = 10 + k * 22
      ctx.strokeStyle = rampColor(d.color_ramp, lo + (hi - lo) * k); ctx.lineWidth = 5
      ctx.beginPath(); ctx.arc(cx + r, 424, r, 0, Math.PI * 2); ctx.stroke()
      cx += r * 2 + 22
    }
    ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.font = `400 32px ${FONT}`
    ctx.fillText(`Larger circle, larger ${(d.value_label || 'value').toLowerCase()}`, cx + 6, 436)
    }
    if (clock) {
    // the time on show, and where it sits in the span
    ctx.fillStyle = '#fff'; ctx.font = `700 42px ${FONT}`; ctx.fillText(state.timeLabel, x, 556)
    ctx.fillStyle = 'rgba(255,255,255,0.18)'; roundRect(ctx, x, 588, w, 12, 6); ctx.fill()
    ctx.fillStyle = '#fbbf24'; roundRect(ctx, x, 588, Math.max(12, w * Math.max(0, Math.min(1, state.progress))), 12, 6); ctx.fill()

    // buttons: play or pause, the three speeds, now, leave
    button('play', state.playing ? 'Pause' : 'Play', x, 640, 250, 96, false)
    let sx = x + 278
    for (const sp of [1, 2, 4]) { button(`speed:${sp}`, `${sp}×`, sx, 640, 122, 96, state.speed === sp); sx += 136 }
    button('now', 'Now', x, 760, 150, 96, state.live)             // lit while showing the newest data
    }
    button('north', 'North up', x + (clock ? 166 : 0), 760, 250, 96, false)
    button('exit', 'Leave VR', x + (clock ? 432 : 266), 760, 250, 96, false)
    // zoom, for hands with no stick: hold a pinch on one to keep going, through the stages as the stick does
    button('zoom:out', '−', x + 698, 760, 92, 96, false)
    button('zoom:in', '+', x + 804, 760, 92, 96, false)

    ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.font = `400 30px ${FONT}`
    if (points) ctx.fillText(`Source: ${d.credit.text}`, x, 930)
    if (tableOn()) {
      ctx.fillText('Map: © Mapbox © OpenStreetMap', x, 972)
    } else if (globeScene.tiles) {
      // the tiled-Earth proof: say what the tiles are doing, since a headset has no console to look in
      ctx.fillStyle = '#93c5fd'; ctx.font = `500 22px ${FONT}`
      ctx.fillText(globeScene.tiles.statusText.slice(0, 84), x, 968)
    } else ctx.fillText('Earth image: NASA Blue Marble', x, 972)
    if (SHOW_FPS) { ctx.fillStyle = '#fbbf24'; ctx.font = `600 26px ${FONT}`; ctx.fillText(inputWatch ? `${meter.text} · ${inputWatch.text}` : meter.text, x, 1008) }
    info.texture.needsUpdate = true
  }

  function drawLayers() {
    const { ctx, canvas } = layers, W = canvas.width, H = canvas.height
    layers.buttons = []
    ctx.clearRect(0, 0, W, H)
    ctx.fillStyle = 'rgba(10, 14, 23, 0.9)'; roundRect(ctx, 0, 0, W, H, 44); ctx.fill()
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)'; ctx.lineWidth = 3; roundRect(ctx, 2, 2, W - 4, H - 4, 42); ctx.stroke()
    const x = 48, w = W - 96
    ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left'
    ctx.fillStyle = '#fff'; ctx.font = `700 52px ${FONT}`; ctx.fillText('Layers', x, 92)
    const list = lay?.catalog
    if (!list) { ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.font = `400 32px ${FONT}`; ctx.fillText('Loading…', x, 160); layers.texture.needsUpdate = true; return }
    // switches, three to a row, in the websites' group order
    const PER = 3, bw = (w - 20 * (PER - 1)) / PER, bh = 70
    // the page's own point layer (earthquakes) leads the list; its legend is on the main panel
    const d = state.descriptor
    const switches = d && hooks.onTogglePoints ? [{ id: '', name: d.title, hue: rampColor(d.color_ramp, (d.value_range[0] + d.value_range[1]) / 2) }, ...list] : list
    switches.forEach((l, i) => {
      const bx = x + (i % PER) * (bw + 20), by = 124 + Math.floor(i / PER) * (bh + 14)
      const on = l.id ? lay.isOn(l.id) : state.pointsOn !== false, busy = l.id ? lay.isLoading(l.id) : false
      ctx.fillStyle = on ? l.hue : 'rgba(255,255,255,0.1)'; roundRect(ctx, bx, by, bw, bh, 18); ctx.fill()
      ctx.strokeStyle = on ? 'rgba(255,255,255,0.6)' : 'rgba(255,255,255,0.28)'; ctx.lineWidth = 2; roundRect(ctx, bx, by, bw, bh, 18); ctx.stroke()
      const text = busy ? `${l.name}…` : l.name
      let size = 28; ctx.font = `600 ${size}px ${FONT}`
      while (size > 16 && ctx.measureText(text).width > bw - 22) { size -= 2; ctx.font = `600 ${size}px ${FONT}` }
      ctx.fillStyle = on ? '#0b1020' : '#fff'; ctx.textAlign = 'center'; ctx.fillText(text, bx + bw / 2, by + bh / 2 + size * 0.36); ctx.textAlign = 'left'
      layers.buttons.push({ id: l.id ? `layer:${l.id}` : 'points', x: bx, y: by, w: bw, h: bh })
    })
    // a legend and its source for each layer that is on, as many as fit
    let y = 124 + Math.ceil(switches.length / PER) * (bh + 14) + 34
    for (const l of list) {
      if (!lay.isOn(l.id) || y > H - 130) continue
      ctx.fillStyle = '#fff'; ctx.font = `600 30px ${FONT}`; ctx.fillText(l.name, x, y)
      ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.font = `400 24px ${FONT}`; ctx.textAlign = 'right'; ctx.fillText(l.source.name.slice(0, 34), x + w, y); ctx.textAlign = 'left'
      if (l.legend) {
        const { min, max, stops, ticks } = l.legend, g = ctx.createLinearGradient(x, 0, x + w, 0)
        for (const [v, c] of stops) if (v >= min && v <= max) g.addColorStop((v - min) / (max - min), c)
        ctx.fillStyle = g; roundRect(ctx, x, y + 16, w, 24, 12); ctx.fill()
        ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.font = `400 26px ${FONT}`
        ticks.forEach((t, i) => {
          const k = ticks.length > 1 ? i / (ticks.length - 1) : 0
          ctx.textAlign = k === 0 ? 'left' : k === 1 ? 'right' : 'center'; ctx.fillText(t, x + w * k, y + 72)
        })
        ctx.textAlign = 'left'
        y += 122
      } else {
        ctx.strokeStyle = l.hue; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(x, y + 28); ctx.lineTo(x + 120, y + 28); ctx.stroke()
        ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.font = `400 26px ${FONT}`; ctx.fillText(l.sub, x + 140, y + 37)
        y += 86
      }
    }
    layers.texture.needsUpdate = true
  }

  /** A reading: every layer's facts and source, the whole text. Taller than the panel, it pages with two arrows. */
  function drawReading(f) {
    const W = 1024, x = 64, w = W - 128, c = readPage.getContext('2d')
    if (readFor !== f.id) { readFor = f.id; readScroll = 0 }
    c.clearRect(0, 0, W, readPage.height); c.textBaseline = 'alphabetic'; c.textAlign = 'left'
    let y = 30
    const rowsAt = []
    const sc = siteCard(f)
    if (sc?.layer) {
      // the website's card itself, two picture pixels to a point, and its tabs and rows as things to press
      c.fillStyle = '#fff'; c.fillRect(0, 0, W, Math.min(readPage.height, sc.root.offsetHeight * 2))
      try { sc.layer.draw(c, sc.host, 0, 0, 2) } catch { /* drawn again on the next pass */ }
      c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1
      const hr = sc.host.getBoundingClientRect()
      sc.els = [...sc.root.querySelectorAll('button, [role="tab"], [data-fp-pick]')].filter((e) => e.offsetParent)
      sc.els.forEach((e, k) => { const r = e.getBoundingClientRect(); rowsAt.push({ id: e.dataset.fpPick != null ? `choose:${e.dataset.fpPick}` : `dom:${k}`, x0: (r.left - hr.left) * 2, w0: r.width * 2, y0: (r.top - hr.top) * 2, h: r.height * 2 }) })
      y = Math.min(readPage.height - 60, sc.root.offsetHeight * 2) + 8
    } else f.sections.forEach((sec, i) => {
      if (i) { c.fillStyle = 'rgba(255,255,255,0.14)'; c.fillRect(x, y, w, 2); y += 44 } else y += 34
      c.fillStyle = '#fff'; c.font = `700 ${i ? 40 : 48}px ${FONT}`
      y = wrapText(c, sec.head, x, y, w, i ? 50 : 58, 3) + 4
      c.font = `600 40px ${FONT}`
      y = wrapText(c, [sec.big, sec.alt].filter(Boolean).join(' · '), x, y, w, 50, 3)
      if (sec.meta) { c.fillStyle = 'rgba(255,255,255,0.66)'; c.font = `400 32px ${FONT}`; y = wrapText(c, sec.meta, x, y + 2, w, 42, 12) }
      // "What's here": one row for each item at the spot; a press opens that item
      if (sec.choices?.length && sec.picks?.length) {
        y += 6
        sec.picks.forEach((p, k) => {
          const y0 = y, h = 118
          c.fillStyle = 'rgba(255,255,255,0.1)'; roundRect(c, x, y0, w, h, 20); c.fill()
          c.strokeStyle = 'rgba(255,255,255,0.28)'; c.lineWidth = 2; roundRect(c, x, y0, w, h, 20); c.stroke()
          c.fillStyle = 'rgba(255,255,255,0.66)'; c.font = `400 28px ${FONT}`; fitLine(c, p.layer, x + 26, y0 + 44, w - 52)
          c.fillStyle = '#fff'; c.font = `600 38px ${FONT}`; fitLine(c, p.title || p.layer, x + 26, y0 + 92, w - 52)
          rowsAt.push({ id: `choose:${k}`, x0: x, w0: w, y0, h }); y += h + 14
        })
        y += 8
      }
      c.fillStyle = 'rgba(147,197,253,0.95)'; c.font = `400 30px ${FONT}`
      for (const l of sec.links) y = wrapText(c, `${l.label.replace(/ ↗$/, '')}: ${l.href.replace(/^https?:\/\//, '').replace(/\/$/, '')}`, x, y + 4, w, 40, 2)
      y += 22
    })
    c.fillStyle = 'rgba(255,255,255,0.5)'; c.font = `400 30px ${FONT}`
    c.fillText(f.properties.details[f.properties.details.length - 1].value, x, y + 20); y += 44
    const { ctx, canvas } = reading, H = canvas.height, foot = 130, room = H - foot
    const pageH = Math.min(y, room), total = pageH + foot
    readScroll = Math.max(0, Math.min(readScroll, y - pageH))
    ctx.clearRect(0, 0, W, H)
    ctx.fillStyle = 'rgba(10, 14, 23, 0.92)'; roundRect(ctx, 0, 0, W, total, 44); ctx.fill()
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)'; ctx.lineWidth = 3; roundRect(ctx, 2, 2, W - 4, total - 4, 42); ctx.stroke()
    ctx.drawImage(readPage, 0, readScroll, W, pageH, 0, 0, W, pageH)
    reading.buttons = []
    for (const r of rowsAt) if (r.y0 >= readScroll && r.y0 + r.h <= readScroll + pageH) reading.buttons.push({ id: r.id, x: r.x0, y: r.y0 - readScroll, w: r.w0, h: r.h })
    const button = (id, label, bx, bw, dim) => {
      const by = pageH + 22, bh = 84
      ctx.fillStyle = `rgba(255,255,255,${dim ? 0.05 : 0.12})`; roundRect(ctx, bx, by, bw, bh, 20); ctx.fill()
      ctx.strokeStyle = `rgba(255,255,255,${dim ? 0.12 : 0.3})`; ctx.lineWidth = 2; roundRect(ctx, bx, by, bw, bh, 20); ctx.stroke()
      ctx.fillStyle = dim ? 'rgba(255,255,255,0.3)' : '#fff'; ctx.font = `600 36px ${FONT}`; ctx.textAlign = 'center'; ctx.fillText(label, bx + bw / 2, by + bh / 2 + 13); ctx.textAlign = 'left'
      if (!dim) reading.buttons.push({ id, x: bx, y: by, w: bw, h: bh })
    }
    if (y > pageH) {
      button('read:up', 'Up', x, 170, readScroll <= 0)
      button('read:down', 'More', x + 190, 170, readScroll >= y - pageH)
    }
    if (listCard && listCard !== f) button('read:back', 'Back', W - x - 360, 170, false)      // from an item, back to the list it was picked from
    button('close', 'Close', W - x - 170, 170, false)
    reading.texture.needsUpdate = true
  }
  function drawCard() {
    const f = state.selected, d = state.descriptor
    reading.mesh.visible = !!f?.reading
    if (!f?.reading) dropSite()
    if (f?.reading) { card.mesh.visible = false; card.buttons = []; drawReading(f); return }
    card.mesh.visible = !!f
    card.buttons = []
    if (!f || (!d && !f.reading)) return
    const { ctx, canvas } = card, W = canvas.width, H = canvas.height
    ctx.clearRect(0, 0, W, H)
    ctx.fillStyle = 'rgba(10, 14, 23, 0.92)'; roundRect(ctx, 0, 0, W, H, 44); ctx.fill()
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)'; ctx.lineWidth = 3; roundRect(ctx, 2, 2, W - 4, H - 4, 42); ctx.stroke()
    const x = 64, w = W - 128
    ctx.fillStyle = f.reading ? f.properties.color : rampColor(d.color_ramp, f.properties.value)
    ctx.beginPath(); ctx.arc(x + 20, 96, 20, 0, Math.PI * 2); ctx.fill()
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 4; ctx.stroke()
    ctx.fillStyle = '#fff'; ctx.font = `700 48px ${FONT}`; ctx.textBaseline = 'alphabetic'
    let y = wrapText(ctx, f.properties.label, x + 62, 112, w - 62, 58, 3) + 18
    for (const row of f.properties.details.slice(0, 4)) {
      ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.font = `400 36px ${FONT}`; ctx.fillText(row.name, x, y)
      ctx.fillStyle = '#fff'
      y = wrapText(ctx, row.value, x + 260, y, w - 260, 46, 2) + 8
    }
    ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.font = `400 30px ${FONT}`
    ctx.fillText(`Source: ${f.properties.source_text || d.credit.text}`, x, H - 118)
    ctx.fillStyle = 'rgba(147,197,253,0.95)'
    wrapText(ctx, f.properties.source_url.replace(/^https?:\/\//, ''), x, H - 76, w - 250, 36, 2)
    // close
    const bw = 170, bh = 80, bx = W - x - bw, by = H - 124
    ctx.fillStyle = 'rgba(255,255,255,0.12)'; roundRect(ctx, bx, by, bw, bh, 20); ctx.fill()
    ctx.strokeStyle = 'rgba(255,255,255,0.3)'; ctx.lineWidth = 2; roundRect(ctx, bx, by, bw, bh, 20); ctx.stroke()
    ctx.fillStyle = '#fff'; ctx.font = `600 36px ${FONT}`; ctx.textAlign = 'center'; ctx.fillText('Close', bx + bw / 2, by + bh / 2 + 13); ctx.textAlign = 'left'
    card.buttons.push({ id: 'close', x: bx, y: by, w: bw, h: bh })
    card.texture.needsUpdate = true
  }

  // ─── Pointing ─────────────────────────────────────────────────────────────
  const _ray = new THREE.Ray(), _local = new THREE.Ray(), _p = new THREE.Vector3()
  /** Where a hand's ray meets a panel: the button id under it, '' for bare panel, null for a miss. Sets hand.reach. */
  function overPanel(hand, panel) {
    if (!panel.mesh.visible) return null
    _local.copy(_ray).applyMatrix4(panel.inverse)
    if (Math.abs(_local.direction.z) < 1e-6) return null
    const k = -_local.origin.z / _local.direction.z
    if (k <= 0) return null
    _local.at(k, _p)
    const hw = panel.widthM / 2, hh = panel.heightM / 2
    const slack = hand.loose ? LOOSE_M : 0
    if (Math.abs(_p.x) > hw + slack || Math.abs(_p.y) > hh + slack) return null
    hand.reach = k * hand.rayScale
    const px = ((_p.x + hw) / panel.widthM) * panel.canvas.width, py = ((hh - _p.y) / panel.heightM) * panel.canvas.height
    for (let i = 0; i < panel.buttons.length; i++) {
      const b = panel.buttons[i]
      if (px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h) return b.id
    }
    if (!hand.loose) return ''
    // a hand or a pinch is less exact than a controller's ray: the nearest button within a small margin counts
    let best = '', bestD = LOOSE_PX * LOOSE_PX
    for (let i = 0; i < panel.buttons.length; i++) {
      const b = panel.buttons[i]
      const dx = Math.max(b.x - px, 0, px - b.x - b.w), dy = Math.max(b.y - py, 0, py - b.y - b.h), d = dx * dx + dy * dy
      if (d < bestD) { bestD = d; best = b.id }
    }
    return best
  }
  function aim(hand) {
    hand.space.getWorldPosition(hand.origin)
    hand.space.getWorldDirection(hand.dir).negate()        // a controller points down its own -z
    _ray.origin.copy(hand.origin); _ray.direction.copy(hand.dir)
    hand.rayScale = 1
    hand.reach = 2.5
    hand.over = overPanel(hand, info) ?? overPanel(hand, layers) ?? overPanel(hand, card) ?? overPanel(hand, reading)
    hand.line.scale.z = hand.reach
  }
  /** Press a panel button. Every input ends here: a controller's trigger and a pinch alike. */
  function press(id) {
    if (id === 'play') hooks.onTogglePlay?.()
    else if (id === 'now') hooks.onLive?.()
    else if (id === 'exit') renderer.xr.getSession()?.end()
    else if (id === 'north') northUp()
    else if (id === 'close') { listCard = null; hooks.onSelect?.(null) }
    else if (id.startsWith('dom:')) { site?.els?.[Number(id.slice(4))]?.click(); cardDirty = true; setTimeout(() => { cardDirty = true }, 250) }   // a tab or button of the website's own card
    else if (id === 'read:back') { const l = listCard; listCard = null; if (l) hooks.onSelect?.(l) }
    else if (id.startsWith('choose:')) {                   // "What's here": a row opens that item's own card
      const list = state.selected, pick = list?.sections?.[0]?.choices?.[Number(id.slice(7))]
      if (pick) pick().then((c) => { if (c && state.selected === list) { listCard = list; hooks.onSelect?.(c) } }).catch(() => {})
    }
    else if (id === 'read:up' || id === 'read:down') { readScroll += id === 'read:up' ? -700 : 700; cardDirty = true }
    else if (id.startsWith('speed:')) hooks.onSpeed?.(Number(id.slice(6)))
    else if (id === 'points') hooks.onTogglePoints?.()
    else if (id.startsWith('layer:')) lay?.setLayer(id.slice(6), !lay.isOn(id.slice(6)))
    else if (id.startsWith('zoom:')) { zoomPulse.dir = id === 'zoom:in' ? 1 : -1; zoomPulse.until = performance.now() + 350 }
  }
  /** Select the marker a ray points at. `loose` (a hand or a pinch) takes the nearest one within a small angle. */
  function pickAlong(origin, dir, loose) {
    if (tableOn()) {                                       // the globe is out of sight: a reading of the place on the map
      const pl = hooks.onPlace && table.placeAt({ origin, dir }, loose)
      if (pl) { listCard = null; hooks.onPlace(pl.lon, pl.lat, pl.reach); if (loose) gestured() }
      return
    }
    let tolerance = PICK_TOLERANCE
    if (loose && surfaceAlong(origin, dir, _hit)) tolerance = Math.max(tolerance, (PINCH_ANGLE * _hit.distanceTo(origin)) / Math.abs(globe.scale.y))
    _ray.origin.copy(origin); _ray.direction.copy(dir)
    const f = globeScene.pick(_ray, tolerance)
    if (f) { hooks.onSelect?.(f); if (loose) gestured(); return }
    const place = hooks.onPlace && globeScene.placeAt(_ray)      // not a marker: a reading of the layers at that place
    if (place) { listCard = null; hooks.onPlace(place.lon, place.lat, Math.max(0.3, (tolerance * 180) / Math.PI)); if (loose) gestured() }
  }
  function onTrigger(hand) {
    aim(hand)
    const id = hand.over
    if (id) { press(id); return }
    if (id === '') return                                  // bare panel: nothing behind it is selected
    pickAlong(hand.origin, hand.dir, false)
  }
  // A pinch, from a bare hand or a transient pointer. Where it points is read when it closes: on Apple Vision Pro
  // that is the one moment the page learns where the wearer is looking. On a button it presses at once (a Zoom
  // button for as long as it is held). Anywhere else it selects when it opens again, if the hand has stayed put.
  const zoomPulse = { dir: 0, until: 0 }
  function pinchStart(hand) {
    hand.loose = true
    aim(hand)
    hand.point = hand.grip.visible ? hand.grip.position : hand.space.position
    hand.pinOrigin.copy(hand.origin); hand.pinDir.copy(hand.dir); hand.pinFrom.copy(hand.point)
    const id = hand.over
    showMark(hand)
    if (id === 'zoom:in' || id === 'zoom:out') { hand.holdId = id; gestured(); return }
    if (id) { press(id); gestured(); return }
    if (id === '') return
    hand.pinning = true
  }
  function pinchEnd(hand) {
    hand.holdId = null
    if (!hand.pinning) return
    hand.pinning = false
    if (hand.grabbing) { hand.grabbing = false; grabSpan = 0; return }     // it was a drag
    pickAlong(hand.pinOrigin, hand.pinDir, true)
  }
  /** A held pinch becomes a drag once the hand has moved a little; until then it is still a select. */
  function startDrags() {
    let go = false
    for (const h of hands) {
      if (h.pinning && !h.grabbing) { if (h.point.distanceTo(h.pinFrom) > PINCH_DEAD) go = true }
      else if (h.pinning) go = true                        // one pinch is already dragging: a second joins at once
    }
    if (!go) return
    let started = false
    for (const h of hands) {
      if (!h.pinning) continue
      if (h.grabbing) h.pinFrom.copy(h.point)              // already dragging: two-hand zoom measures from where it is now
      else { h.grabbing = true; h.prev.copy(h.point); started = true }
    }
    if (started) { grabSpan = 0; gestured() }
  }
  /** The distance between two pinches when they began (the small move that made them a drag is not lost). */
  function spanAtStart(a, b, span) {
    const d = a.pinFrom.distanceTo(b.pinFrom)
    return d > 0.01 ? d : span
  }
  function dropGrabs() {
    for (const h of hands) { h.grabbing = false; h.pinning = false; h.byTrigger = false }
    grabSpan = 0
  }
  function aimHead() {
    const cam = renderer.xr.getCamera()
    cam.getWorldPosition(headAim.origin); cam.getWorldDirection(headAim.dir)
  }

  // ─── The pinch mark and the bare-hands hint ──────────────────────────────
  // A pinch draws no ray on Apple Vision Pro, so a small ring shows where each one landed and fades.
  const markGeometry = new THREE.RingGeometry(0.6, 1, 32)
  const marks = [0, 1].map(() => {
    const m = new THREE.Mesh(markGeometry, new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0, depthTest: false, depthWrite: false }))
    m.renderOrder = 20; m.visible = false
    rig.add(m)
    return m
  })
  let nextMark = 0
  function showMark(hand) {
    let reach = 2.5
    if (hand.over !== null) reach = hand.reach
    else if (!tableOn() && surfaceAlong(hand.origin, hand.dir, _hit)) reach = _hit.distanceTo(hand.origin)
    const m = marks[nextMark]; nextMark = 1 - nextMark
    m.position.copy(hand.origin).addScaledVector(hand.dir, reach * 0.995)
    m.scale.setScalar(reach * 0.011)                       // about the same size to the eye at any distance
    m.material.opacity = 1; m.visible = true
  }
  // Shown a moment after a session starts with no controller in hand, until the first pinch that does something.
  const hint = makePanel(0.7, 0.16, 1024, 234)
  hint.mesh.rotation.x = -0.45
  hint.mesh.visible = false
  rig.add(hint.mesh)
  let hintWait = -1, hintFading = false
  function drawHint() {
    const { ctx, canvas } = hint, W = canvas.width, H = canvas.height
    ctx.clearRect(0, 0, W, H)
    ctx.fillStyle = 'rgba(10, 14, 23, 0.88)'; roundRect(ctx, 0, 0, W, H, 40); ctx.fill()
    ctx.fillStyle = '#fff'; ctx.font = `600 44px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'
    ctx.fillText('Pinch to select  ·  Pinch and drag to spin', W / 2, 96)
    ctx.fillText('Both hands to resize', W / 2, 172)
    ctx.textAlign = 'left'
    hint.texture.needsUpdate = true
  }
  function gestured() { hinted = true; hintWait = -1; if (hint.mesh.visible) hintFading = true }
  function endHint() { hintWait = -1; if (hint.mesh.visible) hintFading = true }
  function stepMarksAndHint(dt) {
    for (const m of marks) {
      if (!m.visible) continue
      m.material.opacity -= dt * 1.6
      if (m.material.opacity <= 0) m.visible = false
      else m.lookAt(_head)
    }
    if (hintWait > 0) {
      hintWait -= dt
      if (hintWait <= 0) {
        let held = false
        for (const h of hands) if (h.kind === 'controller') held = true
        if (!held) {
          drawHint()
          hint.mesh.position.set(0, 0.8 + yOffset, -0.85)
          hint.mesh.material.opacity = 1; hint.mesh.visible = true; hintFading = false
        }
      }
    }
    if (hintFading) {
      hint.mesh.material.opacity -= dt * 2
      if (hint.mesh.material.opacity <= 0) { hint.mesh.visible = false; hintFading = false }
    }
  }
  /** Which way a Zoom button is being held: 1 in, -1 out, 0 neither. Zoom is about the place you face. */
  const headAim = { origin: new THREE.Vector3(), dir: new THREE.Vector3() }
  function heldZoom(now) {
    let dir = now < zoomPulse.until ? zoomPulse.dir : 0
    for (const h of hands) {
      if (!h.holdId) continue
      if (change.on) h.holdId = null                       // after a change of stage, pinch again to go on
      else dir = h.holdId === 'zoom:in' ? 1 : -1
    }
    if (change.on) { zoomPulse.until = 0; return 0 }
    return dir
  }

  // ─── Moving the globe ─────────────────────────────────────────────────────
  const _n = new THREE.Vector3(), _d = new THREE.Vector3(), _axis = new THREE.Vector3(), _q = new THREE.Quaternion()
  const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0)
  // North up: the place straight ahead of you stays there, and the Earth turns until north is toward the ceiling.
  const righting = { on: false, from: new THREE.Quaternion(), to: new THREE.Quaternion(), t: 0, fromZoom: 1, fromPos: new THREE.Vector3() }
  const _head = new THREE.Vector3(), _place = new THREE.Vector3(), _ahead = new THREE.Vector3()
  function northUp() {
    if (tableOn()) return                                  // the table is always north-up
    renderer.xr.getCamera().getWorldPosition(_head)
    if (globeScene.inside) renderer.xr.getCamera().getWorldDirection(_ahead)          // the map ahead of you
    else _ahead.copy(_head).sub(globe.position).normalize()                             // the side of the globe facing you
    // the place ahead of you: where your gaze meets the surface when zoomed in, else the direction from the center
    if (globeScene.inside && zoom > 1 && surfaceAlong(_head, _ahead, _hit)) globe.worldToLocal(_place.copy(_hit)).normalize()
    else placeAt(globe, _ahead, _place)
    righting.from.copy(globe.quaternion)
    uprightTurn(_place, _ahead, globeScene.inside, righting.to)
    righting.fromZoom = zoom; righting.fromPos.copy(globe.position)
    righting.t = 0; righting.on = true
  }

  // ─── Zoom, inside view ────────────────────────────────────────────────────
  // The globe grows around the spot a controller points at, so that spot stays where it is (a comfortable few
  // metres away) while everything on it gets larger. Zooming out shrinks it back toward the center it started from.
  let zoom = 1
  const insideCenter = new THREE.Vector3(), _hit = new THREE.Vector3()
  /** Where a ray meets the globe's surface: the far wall from inside, the near side from outside. */
  function surfaceAlong(origin, dir, out) {
    const r = Math.abs(globe.scale.y) * globeScene.surfaceRadius   // where the picture is drawn, not the nominal radius
    _d.copy(origin).sub(globe.position)
    const b = _d.dot(dir), c = _d.lengthSq() - r * r, disc = b * b - c
    if (disc < 0) return false
    const t = c > 0 ? -b - Math.sqrt(disc) : -b + Math.sqrt(disc)
    if (t < 0) return false
    out.copy(origin).addScaledVector(dir, t)
    return true
  }
  function setZoom(next) {
    zoom = next
    const r = INSIDE_RADIUS * zoom
    globe.scale.set(-r, r, r)
    globeScene.setMarkerScale(Math.pow(zoom, -0.8))
  }
  function zoomBy(factor, hand) {
    const max = globeScene.tiles ? ZOOM_MAX_TILED * 2 ** Math.max(0, globeScene.tiles.maxZoom - 10) : ZOOM_MAX
    const next = Math.max(1, Math.min(max, zoom * factor))
    if (next === zoom) return
    if (next > zoom) {
      if (!surfaceAlong(hand.origin, hand.dir, _hit)) return
      globe.position.sub(_hit).multiplyScalar(next / zoom).add(_hit)       // grow around the pointed spot
    } else {
      const k = zoom > 1 ? (next - 1) / (zoom - 1) : 0
      globe.position.sub(insideCenter).multiplyScalar(k).add(insideCenter) // ease back to the center
    }
    setZoom(next)
  }
  // ─── The map table: the close-in stage ───────────────────────────────────
  // Needs the websites' map (the Mapbox painter of the tiled-Earth proof). Without it, zoom stays on the globe.
  let table = null
  const tableFor = () => (table ||= globeScene.tiles?.mapbox ? createMapScreen({ rig, mapbox: globeScene.tiles.mapbox }) : null)
  const tableOn = () => !!table?.active
  function showTable(view) {
    globe.visible = false
    table.open(view, yOffset)
    placePanels(0.5)                                       // close in beside you, in front of the screen
    infoDirty = true
  }
  function hideTable() {
    table?.close()
    globe.visible = true
  }
  /** Local point on the globe → longitude and latitude in degrees. */
  const lonLatOf = (p) => ({ lon: (Math.atan2(-p.z, p.x) * 180) / Math.PI, lat: (Math.asin(Math.max(-1, Math.min(1, p.y))) * 180) / Math.PI })

  // ─── One zoom, outside to inside ─────────────────────────────────────────
  // Zoomed out, the globe floats in front of you. Zoom in past its largest size and you are inside it, the place the
  // controller pointed at straight ahead; zoom back out past full size and you are outside again, that place facing
  // you. The surface cannot pass through your head, and inside the map is mirrored to read correctly, so the change
  // is a short dip to dark.
  const fade = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0x05070d, side: THREE.BackSide, transparent: true, opacity: 0, depthTest: false, depthWrite: false }))
  fade.renderOrder = 999
  fade.visible = false
  rig.add(fade)
  const change = { on: false, t: 0, done: false, toInside: false, toTable: null, fromTable: false, place: new THREE.Vector3() }
  /** Globe to map table: the place the controller points at becomes the table's center, at the zoom you had reached. */
  function beginTable(hand) {
    if (change.on || !surfaceAlong(hand.origin, hand.dir, _hit)) return
    const level = globeScene.zoomLevel(hand.origin, hand.dir, HEADSET_PX_PER_RAD)
    // The screen centers on the place you are LOOKING at (Josh, 2026-12-10), at the zoom the hand had reached.
    // If your gaze misses the map, it falls back to the spot the hand points at.
    renderer.xr.getCamera().getWorldPosition(_head)
    renderer.xr.getCamera().getWorldDirection(_ahead)
    if (!surfaceAlong(_head, _ahead, _hit)) surfaceAlong(hand.origin, hand.dir, _hit)
    globe.updateMatrixWorld(true)
    globe.worldToLocal(change.place.copy(_hit)).normalize()
    change.toTable = { ...lonLatOf(change.place), zoom: level }
    change.fromTable = false
    change.on = true; change.t = 0; change.done = false
    fade.visible = true
  }
  /** Map table back to the globe: inside it, the table's center straight ahead. */
  function beginFromTable() {
    if (change.on) return
    const c = table.center
    lonLatToVec3(c.lon, c.lat, change.place)
    change.toTable = null; change.fromTable = true; change.toInside = true
    change.on = true; change.t = 0; change.done = false
    fade.visible = true
  }
  function beginChange(toInside, hand) {
    if (change.on) return
    change.toTable = null; change.fromTable = false
    renderer.xr.getCamera().getWorldPosition(_head)
    // The place to keep is the one you face, since the new stage puts it straight ahead. (Not where the controller
    // points: with the globe at full size a hand held out is already inside it, so its ray met the far side and
    // the view jumped to the other side of the world.)
    renderer.xr.getCamera().getWorldDirection(_ahead)
    if (!surfaceAlong(_head, _ahead, _hit)) {
      if (!toInside) return
      _hit.copy(_head).sub(globe.position).setLength(Math.abs(globe.scale.y)).add(globe.position)
    }
    globe.updateMatrixWorld(true)
    globe.worldToLocal(change.place.copy(_hit)).normalize()
    change.on = true; change.t = 0; change.done = false; change.toInside = toInside
    fade.visible = true
  }
  function stepChange(dt) {
    if (!change.on) return
    change.t += dt
    renderer.xr.getCamera().getWorldPosition(_head)
    fade.position.copy(_head)
    if (!change.done && change.t >= FADE_OUT) {
      change.done = true
      righting.on = false
      if (change.toTable) { showTable(change.toTable); return finishFade() }
      if (change.fromTable) hideTable()
      globeScene.setInside(change.toInside)
      if (change.toInside) {
        globe.position.set(0, INSIDE_HEIGHT + yOffset, 0)
        insideCenter.copy(globe.position)
        setZoom(1)
        // the place goes where your gaze meets the surface (your eyes are not at the globe's center)
        renderer.xr.getCamera().getWorldDirection(_ahead)
        if (!surfaceAlong(_head, _ahead, _hit)) _hit.copy(globe.position).addScaledVector(_ahead, INSIDE_RADIUS)
        uprightTurn(change.place, _d.copy(_hit).sub(globe.position).normalize(), true, globe.quaternion)
        placePanels(GLOBE_RADIUS)
        if (change.fromTable) {
          // arrive just below the table's range, so the same stick carries on out (or back in)
          globe.updateMatrixWorld(true)
          const cosLat = Math.sqrt(Math.max(0.0025, 1 - change.place.y * change.place.y))
          const k = (2 ** (SCREEN_MIN_ZOOM - 0.5) * 512) / (2 * Math.PI * cosLat * HEADSET_PX_PER_RAD * globeScene.surfaceRadius)
          if (k > 1) { globe.position.sub(_hit).multiplyScalar(k).add(_hit); setZoom(k) }
        }
      } else {
        zoom = 1
        globe.position.copy(GLOBE_POS); globe.position.y += yOffset
        globe.scale.setScalar(RADIUS_MAX * 0.85)
        globeScene.setMarkerScale(1)
        // the place goes where your gaze meets the globe, else on the side facing you
        renderer.xr.getCamera().getWorldDirection(_ahead)
        if (surfaceAlong(_head, _ahead, _hit)) _ahead.copy(_hit).sub(globe.position).normalize()
        else _ahead.copy(_head).sub(globe.position).normalize()
        uprightTurn(change.place, _ahead, false, globe.quaternion)
        placePanels(globe.scale.x)
      }
    }
    finishFade()
  }
  function finishFade() {
    fade.material.opacity = change.t < FADE_OUT ? change.t / FADE_OUT : Math.max(0, 1 - (change.t - FADE_OUT) / FADE_IN)
    if (change.t >= FADE_OUT + FADE_IN) { change.on = false; fade.visible = false }
  }
  /** The zoom stick: `factor` above 1 zooms in. */
  function zoomStick(factor, hand) {
    if (change.on) return
    globeScene.tiles?.hold()                              // sharpen once the zoom stops, not for every level passed through
    if (globeScene.inside) {
      if (factor < 1 && zoom <= 1) beginChange(false, hand)
      else {
        zoomBy(factor, hand)
        if (factor > 1 && tableFor() && globeScene.zoomLevel(hand.origin, hand.dir, HEADSET_PX_PER_RAD) >= TABLE_AT) beginTable(hand)
      }
    } else {
      const r = Math.max(RADIUS_MIN, Math.min(RADIUS_MAX, globe.scale.x * factor))
      if (factor > 1 && globe.scale.x >= RADIUS_MAX) beginChange(true, hand)
      else if (r !== globe.scale.x) { globe.scale.setScalar(r); placePanels(r) }
    }
  }

  /** Turn the Earth about its own center. */
  function turnAbout(axis, angle) { globe.quaternion.premultiply(_q.setFromAxisAngle(axis, angle)) }
  function moveGlobe(dt) {
    stepChange(dt)
    startDrags()
    // the hands now dragging (up to two): controllers' grips and triggers, and held pinches
    let a = null, b = null
    for (const h of hands) if (h.grabbing) { if (!a) a = h; else if (!b) b = h }
    const zoomHeld = heldZoom(performance.now())
    if (tableOn()) {
      globeScene.tiles?.hold(1000)                          // the globe is out of sight: fetch nothing for it
      for (const h of hands) {
        const pad = h.source?.gamepad
        if (!pad || h.kind !== 'controller') continue        // a hand's own buttons are system gestures, not A or X
        const sy = pad.axes[3] || 0
        if (change.on) h.zoomHeld = true
        else if (Math.abs(sy) <= STICK_DEAD) h.zoomHeld = false
        const aDown = !!pad.buttons[4]?.pressed
        if (aDown && !h.wasA) hooks.onTogglePlay?.()
        h.wasA = aDown
      }
      // two pinches: the map zooms by the change in the distance between them
      let pair = null
      if (a && b && a.loose && b.loose) {
        const span = a.point.distanceTo(b.point)
        if (!grabSpan) { grabSpan = span; lastSpan = spanAtStart(a, b, span) }
        pair = span > 1e-4 && lastSpan > 1e-4 ? Math.log2(span / lastSpan) : 0
        lastSpan = span
      }
      if (!change.on && table.frame(dt, performance.now(), hands, zoomHeld * BUTTON_ZOOM, pair) === 'leave') { beginFromTable(); dropGrabs() }
      return
    }
    if (zoomHeld) {
      aimHead()
      righting.on = false
      zoomStick(Math.exp(zoomHeld * BUTTON_ZOOM * ZOOM_RATE * dt), headAim)
    }
    if (righting.on) {
      if (a) righting.on = false
      else {
        righting.t = Math.min(1, righting.t + dt / 0.7)
        const e = righting.t * righting.t * (3 - 2 * righting.t)
        globe.quaternion.copy(righting.from).slerp(righting.to, e)
        if (globeScene.inside && righting.fromZoom > 1) {       // and back to the center, at the size you started from
          globe.position.lerpVectors(righting.fromPos, insideCenter, e)
          setZoom(Math.pow(righting.fromZoom, 1 - e))
        }
        if (righting.t >= 1) righting.on = false
      }
    }
    const inside = globeScene.inside
    const pinches = !!a && !!b && a.loose && b.loose       // two bare-hand pinches: these also zoom inside, and carry on through the stages
    if (a && b && change.on) {
      a.prev.copy(a.point); b.prev.copy(b.point)
    } else if (a && b && !inside) {
      // both hands: resize by how far apart they are, compared with when the second one closed
      const span = a.point.distanceTo(b.point)
      if (!grabSpan) { grabSpan = pinches ? spanAtStart(a, b, span) : span; grabRadius = globe.scale.x }
      const want = (grabRadius * span) / grabSpan
      const r = Math.max(RADIUS_MIN, Math.min(RADIUS_MAX, want))
      if (r !== globe.scale.x) { globe.scale.setScalar(r); placePanels(r) }
      a.prev.copy(a.point); b.prev.copy(b.point)
      // pulled well past full size: go inside, as the zoom stick does
      if (pinches && want > RADIUS_MAX * 1.25) { aimHead(); beginChange(true, headAim); dropGrabs() }
    } else if (pinches) {
      // inside: zoom on the place you face, by the change in the distance between the hands
      const span = a.point.distanceTo(b.point)
      if (!grabSpan) { grabSpan = span; lastSpan = spanAtStart(a, b, span); edge = 1 }
      if (span > 1e-4 && lastSpan > 1e-4) {
        const f = span / lastSpan
        aimHead()
        globeScene.tiles?.hold()
        if (f < 1 && zoom <= 1) {
          edge *= f                                          // pushed together well past the widest view: back outside
          if (edge < 0.8) { beginChange(false, headAim); dropGrabs() }
        } else {
          edge = 1
          zoomBy(f, headAim)
          if (f > 1 && tableFor() && globeScene.zoomLevel(headAim.origin, headAim.dir, HEADSET_PX_PER_RAD) >= TABLE_AT) { beginTable(headAim); dropGrabs() }
        }
      }
      lastSpan = span
      a.prev.copy(a.point); b.prev.copy(b.point)
    } else {
      for (const h of hands) {
        if (!h.grabbing) continue
        // one hand: the globe turns as if the hand were rolling its surface
        _n.copy(h.point).sub(globe.position).normalize()
        _d.copy(h.point).sub(h.prev)
        _d.addScaledVector(_n, -_d.dot(_n))
        const len = _d.length()
        if (len > 1e-5) {
          if (len > 0.002) globeScene.tiles?.hold()
          _axis.crossVectors(_n, _d).normalize()
          globe.quaternion.premultiply(_q.setFromAxisAngle(_axis, (inside ? (len * INSIDE_DRAG) / Math.pow(Math.max(1, zoom), CLOSE_DRAG) : len / globe.scale.x) * DRAG_GAIN))
        }
        h.prev.copy(h.point)
      }
    }
    for (const h of hands) {
      const pad = h.source?.gamepad
      if (!pad || h.kind !== 'controller') continue
      const sx = pad.axes[2] || 0, sy = pad.axes[3] || 0
      // inside, the surface ahead of you is the far side: turn the other way, slower, and slower still when zoomed in
      const turn = (inside ? -0.6 / zoom : 1) * STICK_RATE * dt
      if (Math.abs(sx) > STICK_DEAD || Math.abs(sy) > STICK_DEAD) righting.on = false
      const zooms = h.source.handedness === 'left'             // the left stick, forward and back, zooms
      // after a change between outside and inside, the stick must come back to the middle before it zooms again
      if (change.on) h.zoomHeld = true
      else if (Math.abs(sy) <= STICK_DEAD) h.zoomHeld = false
      if (zooms && !h.zoomHeld && Math.abs(sy) > STICK_DEAD) zoomStick(Math.exp(-sy * ZOOM_RATE * dt), h)
      if (Math.abs(sx) > STICK_DEAD) turnAbout(Y, sx * turn)
      if (!zooms && Math.abs(sy) > STICK_DEAD) turnAbout(X, sy * turn)
      const aDown = !!pad.buttons[4]?.pressed                // A on the right hand, X on the left
      const stickDown = !!pad.buttons[3]?.pressed            // the thumbstick pressed in: north up
      if (stickDown && !h.wasStick) northUp()
      h.wasStick = stickDown
      if (aDown && !h.wasA) hooks.onTogglePlay?.()
      h.wasA = aDown
    }
  }

  function zoomLevel() {
    if (tableOn()) return table.zoom
    const cam = renderer.xr.getCamera()
    cam.getWorldPosition(_head); cam.getWorldDirection(_ahead)
    return globeScene.zoomLevel(_head, _ahead, HEADSET_PX_PER_RAD)
  }

  // ─── Session ──────────────────────────────────────────────────────────────
  const saved = { camPos: new THREE.Vector3(), camQuat: new THREE.Quaternion(), background: null }
  let presenting = false
  let pageInside = false                              // which view the page had before the session; restored when it ends
  let lastMs = 0
  let redrawAt = 0

  renderer.xr.addEventListener('sessionstart', () => {
    presenting = true
    lastMs = 0
    meter.reset()
    preferSteadyRate(renderer.xr.getSession())
    inputWatch = watchInputs(renderer.xr.getSession())
    saved.camPos.copy(camera.position); saved.camQuat.copy(camera.quaternion)
    saved.far = camera.far; camera.far = 2e6               // a zoomed-in inside globe reaches hundreds of kilometres away
    controls.enabled = false
    camera.clearViewOffset()
    // Carry the view over: whatever faced you on screen faces you in the headset, north up.
    const dir = _n.copy(camera.position).normalize()
    pageInside = globeScene.inside
    change.on = false; fade.visible = false
    hint.mesh.visible = false; hintFading = false; hintWait = hinted ? -1 : 1.5
    for (const m of marks) m.visible = false
    if (hooks.vrInside !== false && !globeScene.inside) {
      // From the outside globe on the screen to the inside one: the part that faced you is straight ahead. Seen from
      // inside the map is mirrored left to right, so that part now lies at (-x, y, z); `dir` points away from it.
      globeScene.setInside(true)
      dir.set(dir.x, -dir.y, -dir.z)
    }
    if (globeScene.inside) {
      // you were looking across the center at -dir: turn the world, north still up, so that part is straight ahead
      globe.rotation.set(0, Math.atan2(-dir.x, dir.z), 0, 'XYZ')
      globe.position.set(0, INSIDE_HEIGHT + yOffset, 0)
      globe.scale.set(-INSIDE_RADIUS, INSIDE_RADIUS, INSIDE_RADIUS)
      insideCenter.copy(globe.position); zoom = 1
    } else {
      const lat = Math.asin(Math.max(-1, Math.min(1, dir.y))), lon = Math.atan2(-dir.z, dir.x)
      globe.rotation.set(lat, -Math.PI / 2 - lon, 0, 'XYZ')
      globe.position.copy(GLOBE_POS); globe.position.y += yOffset
      globe.scale.setScalar(GLOBE_RADIUS)
    }
    globeScene.setMarkerScale(1)
    scene.add(rig)
    placePanels(GLOBE_RADIUS)
    globe.visible = true
    // asked to open at a place (the page's `at=lon,lat,zoom`): straight to the map table when it is close enough
    const at = hooks.startAt
    if (at && tableFor() && at.zoom >= SCREEN_MIN_ZOOM + 0.5) showTable(at)
    infoDirty = cardDirty = layersDirty = true
    hooks.onSession?.(true)
  })
  renderer.xr.addEventListener('sessionend', () => {
    dropSite()
    presenting = false
    hideTable()
    scene.remove(rig)
    if (globeScene.inside !== pageInside) globeScene.setInside(pageInside); else globeScene.resetTransform()
    for (const h of hands) { h.grabbing = false; h.wasA = false; h.pinning = false; h.holdId = null }
    camera.position.copy(saved.camPos); camera.quaternion.copy(saved.camQuat)
    camera.far = saved.far; camera.updateProjectionMatrix()
    controls.enabled = true
    hooks.onSession?.(false)
  })

  return {
    get presenting() { return presenting },
    /** Resolves true when this browser can start an immersive VR session (a headset, or an emulator). */
    async supported() {
      try { return !!(await navigator.xr?.isSessionSupported?.('immersive-vr')) } catch { return false }
    },
    /**
     * Must be called from a click or tap. Throws an Error whose `step` says how far it got ('request' the browser
     * refused the session, 'start' the session opened but could not be shown), for the page to report.
     */
    async enter() {
      let session
      try {
        // 'layers' matters on a real headset: three.js draws through WebXR layers there, and the session must allow them.
        session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: sessionFeatures() })
      } catch (err) { err.step = 'request'; throw err }
      try {
        // Floor-level space where the headset has one; otherwise head-level, with the scene lowered to match.
        let space = 'local-floor'
        try { await session.requestReferenceSpace('local-floor') } catch { space = 'local' }
        yOffset = space === 'local' ? -EYE_HEIGHT : 0
        renderer.xr.setReferenceSpaceType(space)
        await renderer.xr.setSession(session)
      } catch (err) {
        err.step = 'start'
        try { await session.end() } catch { /* already closed */ }
        throw err
      }
    },
    exit() { renderer.xr.getSession()?.end() },
    /** What the panels say. Cheap to call often: nothing is redrawn unless something changed. */
    setState(next) {
      if (next.descriptor !== state.descriptor || next.title !== state.title || next.pointsOn !== state.pointsOn || next.hasClock !== state.hasClock || next.playing !== state.playing || next.speed !== state.speed || next.timeLabel !== state.timeLabel
        || next.countText !== state.countText || next.live !== state.live || Math.abs((next.progress ?? 1) - state.progress) > 0.004) infoDirty = true
      if (next.pointsOn !== state.pointsOn || next.descriptor !== state.descriptor) layersDirty = true
      if ((next.logo || null) !== (state.logo || null)) logoImg = next.logo ? Object.assign(new Image(), { onload: () => { infoDirty = true }, src: next.logo }) : null
      if (next.selected !== state.selected || next.descriptor !== state.descriptor) cardDirty = true
      state = { ...state, ...next }
    },
    /** One frame while a session is running (the screen output's loop calls this instead of its own drawing). */
    frame(ms) {
      const dt = lastMs ? Math.min(0.1, (ms - lastMs) / 1000) : 0
      lastMs = ms
      if (meter.tick(ms) && (SHOW_FPS || globeScene.tiles)) infoDirty = true
      if (ms - zoomAt > 300) {
        zoomAt = ms
        const z = Math.round(zoomLevel() * 10) / 10
        if (z !== shownZoom) { shownZoom = z; infoDirty = true }
      }
      for (const h of hands) aim(h)
      moveGlobe(dt)
      renderer.xr.getCamera().getWorldPosition(_head)
      stepMarksAndHint(dt)
      hooks.tick?.(dt * 1000)
      if (globeScene.tiles) {
        const cam = renderer.xr.getCamera()
        cam.getWorldPosition(_head); cam.getWorldDirection(_ahead)
        globeScene.setViewer(_head, _ahead, 1.25, HEADSET_PX_PER_RAD)
      }
      if (ms >= redrawAt && (infoDirty || cardDirty || layersDirty)) {      // at most 5 redraws a second, and only when something changed
        redrawAt = ms + 200
        if (infoDirty) { infoDirty = false; drawInfo() }
        if (site && ms - siteAt > 500) { siteAt = ms; cardDirty = true }        // a website's card: its photos and little map arrive after it opens
        if (cardDirty) { cardDirty = false; drawCard() }
        if (layersDirty) { layersDirty = false; if (lay) drawLayers() }
      }
      globeScene.update(ms / 1000)
      renderer.render(scene, camera)
    },
    /** For checks from the console and the emulator. */
    northUp,
    get zoom() { return zoom },
    get table() { return table },
    /** For checks from the console. */
    get debug() { return { hands: hands.map((h) => ({ handed: h.source?.handedness, kind: h.kind, grabbing: h.grabbing, byTrigger: h.byTrigger, pos: h.space.position.toArray().map((v) => +v.toFixed(3)) })) } },
    /** The map zoom level ahead of you, on the websites' scale. */
    get zoomLevel() { return zoomLevel() },
    /** For checks from the console: zoom by a factor around where a hand (0 or 1) points. */
    zoomBy(factor, hand = 0) { zoomStick(factor, hands[hand]) },
    debug: { rig, info, card, reading, drawCard, press, hands, layersPanel: layers, hint, marks },
    dispose() {
      renderer.xr.getSession()?.end()
      for (const p of [info, card, layers, reading]) { p.mesh.geometry.dispose(); p.mesh.material.dispose(); p.texture.dispose() }
      floor.geometry.dispose(); floor.material.dispose(); rayGeometry.dispose()
      hint.mesh.geometry.dispose(); hint.mesh.material.dispose(); hint.texture.dispose()
      markGeometry.dispose(); for (const m of marks) m.material.dispose()
    },
  }
}
