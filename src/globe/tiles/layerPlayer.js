/**
 * Time for the catalog's grid layers, built from /inmotion's own player (Josh, 2026-12-10: "all of the time player
 * work has been done already for the main /inmotion site"). Nothing here is a second implementation:
 *
 *   src/systems/tape.js         TapeField          a layer's history: index + one small picture per frame, read lazily
 *   src/systems/replay.js       ReplayController   the clock: parked at now, play, pause, scrub, step, speed, three passes
 *   src/systems/tapeWarpGL.js   TapeWarpGL         draws any moment: the two frames around it, moved along their motion
 *   src/systems/TransportBar.jsx                   the shared time bar fed by that clock (used by ScreenView)
 *
 * This file is only the glue /inmotion keeps inside its overlay (ScalarOverlayLayer._drawTapeFrame): hand the
 * frames for the clock's time to the drawer, then put the result where this viewer shows it: on the tiled Earth
 * (TileEarth.setOverlay, one whole-world picture laid over the tiles) and on the map the curved screen borrows.
 *
 * One clock drives every layer that is on. The first layer switched on owns it (its history sets the range);
 * the others follow that time as far as their own history reaches.
 */
import * as THREE from 'three'

const SIZE = 1024                 // /inmotion's replay picture size (TAPE_IMG_SIZE): 0.35 degrees a pixel
// /inmotion draws that picture only while the whole globe is in view. Zoomed in it draws from the data grid
// itself, so nothing is lost. Here one picture serves every zoom, so a grid finer than SIZE (rain and methane at
// 0.2 degrees, the ocean layers at 0.25) gets a picture fine enough to hold every cell.
const FINE = 2048
const sizeFor = (tape) => ((tape.meta?.nLon || 0) > SIZE ? FINE : SIZE)

export function createLayerPlayer({ earth, mapbox }) {
  const entries = new Map()       // layer id → { def, tape, gl, lut, lutKey, bits, on }
  const heard = new Set()
  let mods = null, lib = null, controller = null, lead = null, unsub = null, gone = false, waiting = false
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = SIZE
  const ctx = canvas.getContext('2d')
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.wrapS = THREE.RepeatWrapping
  texture.minFilter = texture.magFilter = THREE.LinearFilter
  texture.generateMipmaps = false

  const tell = () => { for (const fn of heard) fn() }
  const load = () => (mods ||= Promise.all([import('../../systems/tape.js'), import('../../systems/replay.js'), import('../../systems/tapeWarpGL.js'),
    import('../../systems/scalarOverlay.js'), import('../../systems/landMask.js'), import('../../systems/windField.js'), import('../../systems/layerDefs.js')])
    .then(([tape, replay, warp, overlay, land, wind, defs]) => ({ ...tape, ...replay, ...warp, buildLut: overlay.buildLut, ...land, loadGridField: wind.loadGridField, tierSees: defs.tierSees })))

  // A layer steps aside where its companion draws (Precipitation under the US rain radar, as on /inmotion): the
  // companion's coverage becomes the drawer's mask, in the land mask's own format (0.1 degree, one bit a cell).
  function coverBits(tier) {
    const COLS = 3600, ROWS = 1800, bits = new Uint8Array((COLS * ROWS) / 8)
    const r0 = Math.max(0, Math.floor((90 - tier.north) * 10)), r1 = Math.min(ROWS - 1, Math.ceil((90 - tier.south) * 10))
    const c0 = Math.max(0, Math.floor((tier.west + 180) * 10)), c1 = Math.min(COLS - 1, Math.ceil((tier.east + 180) * 10))
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const lat = 90 - (r + 0.5) / 10, lng = (c + 0.5) / 10 - 180
      if (!(tier.sees ? tier.sees(lat, lng) : lib.tierSees(tier, lat, lng))) continue
      const i = r * COLS + c
      bits[i >> 3] |= 0x80 >> (i & 7)
    }
    return bits
  }
  /** Is the companion on screen? On the curved screen by the map's zoom; on the globe by the finest tiles shown. */
  const companionShowing = (tier) => (mapbox.wholeZoom() ?? earth.stats?.deepest ?? 0) >= (tier.minzoom ?? 0)

  /** One layer at its tape's current time, the way ScalarOverlayLayer._drawTapeFrame does. False = frames not in yet. */
  function drawOne(e) {
    const { tape, gl } = e
    const { i, j, mix } = tape.locate()
    const a = tape._bytes.get(i)
    if (!a) return false
    const b = j !== i && mix > 0 ? tape._bytes.get(j) : null
    gl.setLut(e.lut, e.lutKey)
    gl.setMask(e.yielding ? (e.cover ||= coverBits(e.yieldTier)) : e.bits)
    const m = tape.meta
    const k = e.range === 'year' ? 'y' : ''                    // the two ranges are two tapes: their frames must not share a slot
    const texA = gl.frameTexture(k + i, a, m.nLon, m.nLat)
    const texB = b ? gl.frameTexture(k + j, b, m.nLon, m.nLat) : null
    const flow = b && tape.useFlow ? tape.flowBetween(i, j) : null
    gl.draw({ meta: m, texA, texB, flowTex: flow ? gl.flowTexture(k + i, flow) : null, flowDs: flow?.ds || 1, mix,
      min: e.def.legend.min, max: e.def.legend.max, feather: e.def.scalar?.feather ? tape.coverPlane() : null })
    return true
  }

  function draw() {
    if (gone) return
    const t = controller ? controller.t : null
    const live = [...entries.values()].filter((e) => e.on)
    const size = live.reduce((m, e) => Math.max(m, e.size), SIZE)
    if (canvas.width !== size) { canvas.width = canvas.height = size; texture.dispose() }   // a new size needs a new texture
    ctx.clearRect(0, 0, size, size)
    let missing = null
    for (const e of live) {
      if (e !== lead && t != null) { e.tape.setTime(t); e.tape.prefetch(e.tape.t, 2) }
      if (!drawOne(e)) { missing ||= e; continue }
      ctx.globalAlpha = e.def.scalar?.opacity ?? 0.6
      ctx.drawImage(e.gl.canvas, 0, 0, size, size)
    }
    ctx.globalAlpha = 1
    texture.needsUpdate = true
    earth.setOverlay(live.length ? texture : null)
    mapbox.gridChanged()                                   // the curved screen, when it has the map
    // a paused clock never ticks again, so draw once more when the frames it needs arrive (as /inmotion does)
    if (missing && !waiting) { waiting = true; missing.tape.whenReady().then(() => { waiting = false; draw() }, () => { waiting = false }) }
  }

  /** The first layer on owns the clock. */
  function chooseLead(force = false) {
    const next = [...entries.values()].find((e) => e.on) || null
    if (next === lead && !force) return
    const was = controller ? { t: controller.t, live: controller.atLive, playing: controller.playing } : null
    unsub?.(); controller?.destroy(); controller = null; unsub = null
    lead = next
    if (lead) {
      controller = new lib.ReplayController(lead.tape, { windowDays: lead.def.tape?.windowDays })
      controller.attach({ tick: draw })
      if (was && !was.live) { controller.seek(was.t); if (was.playing) controller.play() }
      unsub = controller.subscribe(tell)
    }
    tell()
  }

  return {
    /** Switch a grid layer on or off. Resolves once it is drawn (or gone). */
    async setLayer(def, on) {
      const m = lib = await load()
      if (gone) return
      let e = entries.get(def.id)
      if (!on) { if (e) e.on = false; mapbox.showGrid(def.id, false); chooseLead(); draw(); return }
      if (!e) {
        const water = def.scalar?.mask === 'water'
        const [tape, bits, field] = await Promise.all([
          m.TapeField.load(def.tape.dataset, def.tape.expectKind),
          water ? m.loadLandMask().catch(() => null) : null,
          def.tape.noLive ? null : m.loadGridField(def.dataset, def.expectKind).catch(() => null),   // the newest field, as the tape's last frame
        ])
        if (gone) return
        if (field) tape.appendLive(field)
        const { min, max } = def.legend
        e = { def, tape, bits, size: sizeFor(tape), gl: new m.TapeWarpGL(sizeFor(tape)), lut: m.buildLut(def.stops, min, max), lutKey: JSON.stringify([def.stops, min, max]), on: false }
        entries.set(def.id, e)
        await mapbox.addGrid(def, e.gl.canvas)
        if (gone) return
      }
      e.on = true
      mapbox.showGrid(def.id, true)
      chooseLead()
      if (e !== lead) { e.tape.setTime(controller.t) }
      await e.tape.whenReady().catch(() => {})
      draw()
    },
    get controller() { return controller },
    /**
     * /inmotion's year range (`tape.year`: sea temperature and the ocean heat anomaly keep a year of daily fields
     * beside the short history). 'short' or 'year' for a layer that has both, else undefined.
     */
    rangeOf: (id) => { const e = entries.get(id); return e?.def.tape?.year ? e.range || 'short' : undefined },
    async setRange(id, key) {
      const e = entries.get(id)
      if (!e?.def.tape?.year || (e.range || 'short') === key) return
      if (key === 'year' && !e.yearTape) e.yearTape = await lib.TapeField.load(e.def.tape.year.dataset, e.def.tape.expectKind)
      if (gone) return
      e.shortTape ||= e.tape
      e.range = key
      e.tape = key === 'year' ? e.yearTape : e.shortTape
      if (e === lead) chooseLead(true); else if (controller) e.tape.setTime(controller.t)
      await e.tape.whenReady().catch(() => {})
      draw()
    },
    /** A layer's history tape, once it has been switched on (bird flight reads its direction bands). */
    tapeOf: (id) => entries.get(id)?.tape || null,
    /** The layer whose history sets the clock's range, for the time bar's source line. */
    get lead() { return lead?.def || null },
    subscribe(fn) { heard.add(fn); return () => heard.delete(fn) },
    /** Step the clock from a frame loop that is not the page's own (a headset stops the page's while in VR). */
    pump() {
      if (controller?.playing) controller._loop(performance.now())
      let changed = false
      for (const e of entries.values()) {
        if (!e.yieldTier) continue
        const now = e.on && companionShowing(e.yieldTier)
        if (now !== !!e.yielding) { e.yielding = now; changed = true }
      }
      if (changed) draw()
    },
    /** Have a layer step aside wherever `tier` (its companion's coverage) is on screen. Null: never. */
    setYield(id, tier) {
      const e = entries.get(id)
      if (!e || e.yieldTier === tier) return
      e.yieldTier = tier; e.cover = null; e.yielding = false
      draw()
    },
    dispose() {
      gone = true; unsub?.(); controller?.destroy(); heard.clear()
      for (const e of entries.values()) e.gl.destroy()
      texture.dispose()
    },
  }
}
