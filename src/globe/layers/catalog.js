/**
 * The viewer's layer catalog: one description per layer, used by every output (the page's left panel, the VR
 * layers panel, the hidden Mapbox map that draws the globe's tiles and the curved screen).
 *
 * It does not restate the websites' layers. /inmotion's grid layers are read from /inmotion's own definitions
 * (src/systems/layerDefs.js: name, source, color ramp, legend, opacity, land mask), so a change there shows here.
 * Each entry:
 *
 *   id, group, groupLabel   where it sits in the panel
 *   name, sub, hue, iconSvg as the website shows it
 *   kind                    how it is drawn: 'grid' (a colored wash from a data grid, with a history to play) |
 *                           'picture' (image, picture tiles or tile points the website's map draws) |
 *                           'flow' (moving streaks: wind, currents) | 'points' (fires, storms) | 'lines' (vector tile lines)
 *   source { name, url }    the inline credit (prime directive: every value shows its source)
 *   legend { min, max, ticks, stops, gradient }   grid layers
 *   def                     the website's own definition, for the painter
 */
const SHIP_TRACKS = {
  id: 'tracks', group: 'ships', groupLabel: 'Ships', kind: 'lines',
  name: 'Ship tracks', sub: 'tankers, June 2026 · US waters', hue: '#fde047',
  iconSvg: '<path d="M3 17l2 4h14l2-4M5 17V9l7-3 7 3v8M12 6V3"></path>',
  source: { name: 'MarineCadastre AIS', url: 'https://hub.marinecadastre.gov/pages/vesseltraffic' },
  legend: null, def: null,
}

let cached = null
/** The catalog, in panel order. Loads /inmotion's definitions on first use (they are large, so not at page start). */
export function loadCatalog() {
  cached ||= import('../../systems/layerDefs.js').then(({ LAYERS, GROUPS, rampGradient }) => {
    const label = Object.fromEntries(GROUPS.map((g) => [g.id, g.label]))
    const grids = LAYERS
      .filter((l) => l.kind === 'scalar' && typeof l.dataset === 'string' && l.stops && l.legend && l.legend.max > l.legend.min)
      .map((l) => ({
        id: l.id, group: l.group, groupLabel: label[l.group] || l.group, kind: 'grid',
        name: l.name, sub: l.sub, hue: l.hue, iconSvg: l.iconSvg,
        source: { name: l.sourceName, url: l.sourceUrl },
        legend: { min: l.legend.min, max: l.legend.max, ticks: l.legend.ticks || [], stops: l.stops, gradient: rampGradient(l.stops, l.legend.min, l.legend.max) },
        def: l,
      }))
    // Layers /inmotion puts on its map as pictures: clouds (one whole-Earth image), US rain radar and vegetation
    // loss (picture tiles), underground fungi (SPUN's tiles, colored by the map). Drawn by the same map here.
    // The rest of /inmotion: wind and currents (its particle drawer, tiles/flowLayers.js), active fires and
    // storms (a mesh of points each, tiles/pointLayers.js), emission sources (the map draws Climate TRACE's tiles).
    const KINDS = { clouds: 'picture', veg: 'picture', fungi: 'picture', emissions: 'picture', wind: 'flow', currents: 'flow', hotspots: 'points', storms: 'points' }
    const SUBS = { emissions: 'facilities, sized by yearly total · Climate TRACE' }
    for (const l of LAYERS.filter((d) => KINDS[d.id])) {
      const lg = l.stops && l.legend && l.legend.max > l.legend.min ? l.legend : null
      grids.push({
        id: l.id, group: l.group, groupLabel: label[l.group] || l.group, kind: KINDS[l.id],
        name: l.name, sub: SUBS[l.id] || l.sub, hue: l.hue, iconSvg: l.iconSvg,
        source: { name: l.sourceName, url: l.sourceUrl },
        legend: lg ? { min: lg.min, max: lg.max, ticks: lg.ticks || [], stops: l.stops, gradient: rampGradient(l.stops, lg.min, lg.max) } : null,
        def: l,
      })
    }
    // A companion has no button of its own on /inmotion: it is on exactly when its parent is (the US rain radar,
    // which takes the map from Precipitation once zoomed in over the US). The same here: it rides on its parent.
    for (const l of LAYERS.filter((d) => d.companionOf && d.kind === 'raster')) {
      const parent = grids.find((g) => g.id === l.companionOf)
      if (parent) parent.companion = { id: l.id, kind: 'picture', name: l.name, source: { name: l.sourceName, url: l.sourceUrl }, def: l }
    }
    const order = GROUPS.map((g) => g.id)
    grids.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group))
    return [...grids, SHIP_TRACKS]
  })
  return cached
}

/** Layers grouped for a panel: [{ id, label, layers }] in catalog order. */
export function byGroup(catalog) {
  const out = []
  for (const l of catalog) {
    let g = out[out.length - 1]
    if (!g || g.id !== l.group) out.push(g = { id: l.group, label: l.groupLabel, layers: [] })
    g.layers.push(l)
  }
  return out
}
