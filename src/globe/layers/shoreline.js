/**
 * /shoreline in the globe viewer: the website's own map layers, added to the viewer's hidden map by the website's
 * own function (src/shoreline/shorelineLayers.js: addShorelineLayers), so colors, pins, widths and the zoom each
 * layer shows from are /shoreline's, not a copy. Names, sources and panel order come from its tree
 * (src/shoreline/shorelineTree.js). Nothing in src/shoreline is changed.
 *
 * Each catalog entry is kind 'style': one on/off id of the website's map. They share one `pack`, which the map
 * painter (tiles/proofLayers.js) adds once and then shows or hides a layer at a time.
 */
const ICONS = {
  habitat: '<path d="M12 21c0-6 3-7 3-12M12 21c0-5-3-6-3-10M12 21V8"></path>',
  property: '<path d="M4 20V9l8-5 8 5v11M9 20v-6h6v6"></path>',
  fish: '<path d="M3 12c3-5 9-6 14-2l4-3v10l-4-3c-5 4-11 3-14-2z"></path>',
  shore: '<path d="M2 16c3-3 5 3 8 0s5 3 8 0 3 1 4 0M2 9c3-3 5 3 8 0s5 3 8 0 3 1 4 0"></path>',
  structure: '<path d="M4 20V8h16v12M4 13h16M9 8V4M15 8V4"></path>',
}

export async function loadCatalog() {
  const [{ SHORELINE_TREE, layerConfig }, { resolveTree }, L, A] = await Promise.all([
    import('../../shoreline/shorelineTree.js'), import('../../lib/siteContent.js'), import('../../shoreline/shorelineLayers.js'), import('../../lib/localAerials.js'),
  ])
  const tree = resolveTree(SHORELINE_TREE, null)          // the website's defaults (an admin's edits are not read here)
  const cfg = layerConfig(tree)
  const pack = {
    key: 'shoreline', ids: L.ALL_IDS,
    load: () => L.loadShorelineData(),
    // the base photos first, as /shoreline opens (useMapPhotos, choice 'best'): Sentinel-2 below zoom 11, the
    // County's 2025 aerials from there, over Mapbox's own satellite photos
    add: (map, data) => { if (A.addLocalAerials(map, null)) A.setBaseImagery(map, 'best'); return L.addShorelineLayers(map, data, cfg) },
  }
  const GROUP = { kelp: ['habitat', 'Habitat', 'habitat'], eelgrass: ['habitat', 'Habitat', 'habitat'], forage: ['habitat', 'Habitat', 'fish'], fish: ['habitat', 'Habitat', 'fish'],
    geology: ['shore', 'Shoreline', 'shore'], mods: ['shore', 'Shoreline', 'structure'], parcels: ['property', 'Property', 'property'], buildings: ['property', 'Property', 'property'] }
  const out = []
  const entry = (node, root) => {
    const [group, groupLabel, icon] = GROUP[root.id] || ['shore', 'Shoreline', 'shore']
    const st = node.style || {}, rs = root.style || {}
    const [url, name] = node.source || root.source || []
    out.push({
      id: node.leaf, group, groupLabel, kind: 'style', pack,
      name: node.name, sub: `from zoom ${Math.round((cfg.zoom[node.leaf] ?? root.minZoom ?? 0) * 10) / 10}`,
      hue: st.line || st.fill || st.pinColor || st.color || rs.color || '#94a3b8', iconSvg: ICONS[icon],
      source: { name: name || 'Friends of the San Juans', url: url || '' },
      legend: null, def: null, minZoom: cfg.zoom[node.leaf] ?? root.minZoom ?? 0,
    })
  }
  for (const root of tree.roots) {
    const items = (root.children || []).filter((c) => c.kind === 'item' && c.leaf)
    if (items.length) for (const c of items) entry(c, root)
    else if (root.leaf) entry(root, root)
  }
  const order = ['habitat', 'shore', 'property']
  out.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group))
  return out
}
