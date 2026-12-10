/**
 * A TEST of three-globe's ready-made layers on our globe (Josh, 2026-12-10). Not part of the viewer proper.
 *
 * `?lib=points,hex,heat` on /quakes/vr or /quakes/dome adds a three-globe object (its own sphere hidden) to our
 * globe group and feeds it the page's real features (quakes). It answers three questions: do its layers draw
 * correctly on the outside globe, inside the Earth (our group is mirrored there) and on the dome, and what do
 * they cost per frame. The library loads only when the switch is on.
 *
 *   points  three-globe's Points layer: a column per feature, height and color by value
 *   hex     its Hex Bin layer (H3 cells): column height = how many features fall in the cell
 *   heat    its Heatmaps layer: a density surface of the same features
 */
import * as THREE from 'three'

const R = 100                       // three-globe's own radius, in its units
const OUTSIDE = 1.002 / R           // just above our unit sphere
const INSIDE = 0.955 / R            // inside the Earth the viewer is at the center, so the layers sit short of the map

export function threeGlobeFromUrl(scene) {
  const on = (new URLSearchParams(window.location.search).get('lib') || '').split(',').filter(Boolean)
  if (!on.length) return null
  let alive = true, globe = null, seen = null, timer = 0, bump = 0
  const state = { ready: false, error: null, count: 0, layers: on }

  import('three-globe').then(({ default: ThreeGlobe }) => {
    if (!alive) return
    globe = new ThreeGlobe({ animateIn: false }).showGlobe(false).showAtmosphere(false)
    // three-globe puts longitude 0 on +z; ours is on +x (GlobeScene.lonLatToVec3).
    globe.rotation.y = Math.PI / 2
    globe.add(new THREE.AmbientLight(0xffffff, Math.PI))     // its materials are lit; our scene has no lights
    scene.globe.add(globe)
    const t = (f) => { const [lo, hi] = scene.descriptor?.value_range || [0, 1]; return Math.max(0, Math.min(1, (f.properties.value - lo) / (hi - lo))) }
    const lat = (f) => f.geometry.coordinates[1], lng = (f) => f.geometry.coordinates[0]
    if (on.includes('points')) globe.pointLat(lat).pointLng(lng).pointAltitude((f) => 0.01 + 0.25 * t(f) ** 2)
      .pointRadius(0.25).pointColor((f) => `hsl(${50 - 50 * t(f)}, 100%, 55%)`).pointsMerge(true)
    if (on.includes('hex')) globe.hexBinPointLat(lat).hexBinPointLng(lng).hexBinResolution(3).hexBinMerge(true)
      .hexAltitude((d) => Math.min(0.3, d.sumWeight * 0.01)).hexTopColor(() => '#fb923c').hexSideColor(() => '#c2410c')
    if (on.includes('heat')) globe.heatmapPointLat(lat).heatmapPointLng(lng).heatmapPointWeight((f) => 0.2 + t(f))
      .heatmapBandwidth(1.6).heatmapTopAltitude(0.06).heatmapsTransitionDuration(0)
    state.ready = true
    // Follow the page's data and the inside/outside switch. three-globe builds its geometry a little later than
    // the call, so keep the outputs redrawing for a few seconds after each change (the dome only draws on change).
    timer = setInterval(() => {
      const s = scene.inside ? INSIDE : OUTSIDE
      if (globe.scale.x !== s) { globe.scale.setScalar(s); bump = 20 }
      if (scene.features !== seen && scene.features?.length) {
        seen = scene.features; state.count = seen.length; bump = 40
        if (on.includes('points')) globe.pointsData(seen)
        if (on.includes('hex')) globe.hexBinPointsData(seen)
        if (on.includes('heat')) globe.heatmapsData([seen])
      }
      if (bump > 0) { bump--; scene.version++ }
    }, 150)
  }).catch((e) => { state.error = String(e?.message || e); console.error('three-globe test failed:', e) })

  return {
    state,
    get object() { return globe },
    dispose() { alive = false; clearInterval(timer); if (globe) { scene.globe.remove(globe); globe._destructor?.() } },
  }
}
