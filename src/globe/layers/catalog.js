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
 *                           'picture' (image or picture tiles the website loads onto its map) | 'lines' (vector tile lines)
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
    const PICTURES = ['clouds', 'rainRadar', 'veg', 'fungi']
    for (const l of LAYERS.filter((d) => PICTURES.includes(d.id))) {
      const lg = l.stops && l.legend && l.legend.max > l.legend.min ? l.legend : null
      grids.push({
        id: l.id, group: l.group, groupLabel: label[l.group] || l.group, kind: 'picture',
        name: l.name, sub: l.sub, hue: l.hue, iconSvg: l.iconSvg,
        source: { name: l.sourceName, url: l.sourceUrl },
        legend: lg ? { min: lg.min, max: lg.max, ticks: lg.ticks || [], stops: l.stops, gradient: rampGradient(l.stops, lg.min, lg.max) } : null,
        def: l,
      })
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
