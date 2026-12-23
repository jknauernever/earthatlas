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
  const [{ SHORELINE_TREE, layerConfig, pinSpecOf }, { resolveTree }, L, A, SF] = await Promise.all([
    import('../../shoreline/shorelineTree.js'), import('../../lib/siteContent.js'), import('../../shoreline/shorelineLayers.js'), import('../../lib/localAerials.js'),
    import('../../lib/seafloor.js'),
  ])
  const sfIndex = await SF.loadSeafloorIndex()        // seafloor depth, on by default on /shoreline as on every site; null where there is no bake
  const tree = resolveTree(SHORELINE_TREE, null)          // the website's defaults (an admin's edits are not read here)
  const cfg = layerConfig(tree)
  const pack = {
    key: 'shoreline', ids: [...L.ALL_IDS, 'seafloor'],
    load: () => L.loadShorelineData(),
    // the base photos first, as /shoreline opens (useMapPhotos, choice 'best'): Sentinel-2 below zoom 11, the
    // County's 2025 aerials from there, over Mapbox's own satellite photos
    add: (map, data) => {
      const ph = A.photoLayers('best')
      if (A.addLocalAerials(map, ph.choice)) A.setBaseImagery(map, ph.base)
      const ctl = L.addShorelineLayers(map, data, cfg)
      // the seafloor tint goes over the photos and under the website's layers (lib/seafloor.js, as useSeafloor does)
      let sfOn = null
      return {
        ...ctl,
        setVisible(off) {
          ctl.setVisible(off)
          const want = !!sfIndex && !off.has('seafloor')
          if (want === sfOn) return
          sfOn = want
          try { if (want) SF.addSeafloor(map, sfIndex); else SF.removeSeafloor(map) } catch (e) { console.warn('[globe] seafloor:', e) }
        },
      }
    },
  }
  const GROUP = { kelp: ['habitat', 'Habitat', 'habitat'], eelgrass: ['habitat', 'Habitat', 'habitat'], forage: ['habitat', 'Habitat', 'fish'], fish: ['habitat', 'Habitat', 'fish'],
    geology: ['shore', 'Shoreline', 'shore'], mods: ['shore', 'Shoreline', 'structure'], parcels: ['property', 'Property', 'property'], buildings: ['property', 'Property', 'property'] }
  /**
   * What a click at a place opens, from the website's own popup code: a pin nearest the click first, then a line or
   * area, then the property under it. `html` is the website's own card (the web page shows it as is); `details`
   * are its first facts as rows, for the headset card and the dome tag.
   */
  const nodeOf = (leaf) => Object.values(tree.byId).find((n) => n.leaf === leaf && n.kind !== 'class')
  const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})` }
  pack.read = async (map, pt, { lon, lat }, off) => {
    const [P, pop, PP, H] = await Promise.all([import('../../friends/habitatPopups.js'), import('../../friends/popupCard.js'), import('../../shoreline/propertyPopup.js'), import('../../friends/habitatOverlay.js')])
    pop.installPopupCardHandlers?.()
    P.preloadFriendsContent?.()                       // photos and articles for the cards; a card opened before it lands is thinner
    const tol = 8, shown = (id) => { const row = L.rowOfLayer(id); return map.getLayer(id) && (!row || !off.has(row)) }
    const live = L.CLICK_LAYERS.filter(shown)
    const feats = live.length ? map.queryRenderedFeatures([[pt.x - tol, pt.y - tol], [pt.x + tol, pt.y + tol]], { layers: live }) : []
    const hits = [], seen = new Set()
    for (const f of feats) {
      const row = L.rowOfLayer(f.layer.id)
      if (!row) continue
      const sse = L.sseLayerId(row), props = f.properties || {}, title = P.featureTitle(sse, props, {})
      const point0 = f.geometry?.type === 'Point', key = point0 ? `${row}|${title}` : row
      if (seen.has(key)) continue
      seen.add(key)
      const at = point0 ? map.project(f.geometry.coordinates) : null
      hits.push({ row, sse, props, title, pin: L.isPinLayer(f.layer.id), dist: at ? Math.hypot(at.x - pt.x, at.y - 10 - pt.y) : Infinity })
    }
    const parcel = !off.has('parcels') && map.getLayer('sl-parcels-fill') ? map.queryRenderedFeatures(pt, { layers: ['sl-parcels-fill'] })[0] : null
    if (parcel) {
      const fid = parcel.properties.fid
      hits.push({ row: 'parcels', fid, pin: false, title: `Parcel ${parcel.properties.PIN}`, pinNo: parcel.properties.PIN,
        bbox: PP.parcelBbox(map.querySourceFeatures('sl-parcels', { sourceLayer: 'parcels', filter: ['==', ['get', 'fid'], Number(fid)] })) })
    }
    if (!hits.length) return null

    // one item's card: the website's own popup, and its first facts as rows
    const cardOf = async (hit) => {
      const n = nodeOf(hit.row), [url, name] = n?.source || []
      if (hit.row === 'parcels') {
        const [rec, projects] = await Promise.all([PP.fetchParcelDetail(hit.fid), PP.loadFriendsProjects()])
        if (!rec) return null
        const p = rec.p || {}, acres = Number(p.Acres || p.Legal_Acre) || 0, wf = Number(p.WF_LGTH) || 0
        return {
          label: rec.ad?.[0]?.FULLADDR || `Parcel ${p.PIN ?? hit.pinNo ?? ''}`.trim(), layer: n?.name || 'Properties', color: '#e5e7eb',
          html: PP.buildPropertyPopupHtml(hit.fid, rec, [lon, lat], projects), wide: true,
          mount: (root) => PP.mountPropertyPopup(root, { at: [lon, lat], bbox: hit.bbox, fid: hit.fid }),
          details: [{ name: 'Parcel', value: String(p.PIN ?? hit.pinNo ?? '') }, ...(acres ? [{ name: 'Size', value: `${acres >= 10 ? Math.round(acres) : acres.toFixed(2)} acres` }] : []),
            ...(wf ? [{ name: 'Waterfront', value: `${Math.round(wf).toLocaleString('en-US')} ft` }] : [])],
          sourceText: name || 'San Juan County GIS', sourceUrl: url || '',
        }
      }
      const conf = P.LAYERS[hit.sse] || {}
      const rows = P.extractFields(hit.props, conf.popupFields || []).slice(0, 5)
      return {
        label: hit.title, layer: n?.name || conf.name || '', color: conf.accent || '#93c5fd',
        html: P.buildFriendsPopup(hit.sse, hit.props, { related: false, detailsExpanded: true, photos: n?.media || [], autoPhotos: n?.style?.autoPhotos !== false }),
        details: rows.map((r) => ({ name: r.label.length > 30 ? `${r.label.slice(0, 29)}…` : r.label, value: String(r.value).replace(/<[^>]+>/g, '') })),
        sourceText: conf.sourceCredit || name || 'Friends of the San Juans', sourceUrl: url || pop.FRIENDS_SITE,
      }
    }
    // as on the website: a pin opens directly (the nearest), one item opens directly, several offer "What's here"
    const pins = hits.filter((h) => h.pin).sort((a, b) => a.dist - b.dist)
    if (pins.length) return cardOf(pins[0])
    if (hits.length === 1) return cardOf(hits[0])
    const rows = hits.map((h, k) => ({ h, k })).sort((a, b) => cfg.order.indexOf(a.h.row) - cfg.order.indexOf(b.h.row) || a.k - b.k).map((x) => x.h)
    const swatch = (h) => {
      const n = nodeOf(h.row), c = P.LAYERS[h.sse] || {}
      if (h.row === 'fish') return P.fishIconSvg(16)
      if (h.row === 'parcels') return pop.swatchHtml('fill', n.style.line, rgba(n.style.line, 0.25))
      if (n?.style?.glyph) return `<img src="${H.pinDataUri(pinSpecOf(n.style))}" alt="" style="width:14px;height:15px;object-fit:contain">`
      return pop.swatchHtml(c.swatch === 'point' ? 'line' : c.swatch, n?.style?.line || c.accent, n?.style?.fill ? rgba(n.style.fill, 0.3) : c.swatchColor)
    }
    const top = await cardOf(rows[0])
    return {
      ...(top || {}), label: 'What’s here', layer: `${rows.length} items at this spot`, wide: false, mount: undefined,
      html: pop.buildChooserCard(rows.map((h) => ({ swatch: swatch(h), layerName: nodeOf(h.row)?.name || P.LAYERS[h.sse]?.name || '', title: h.title,
        titleHtml: h.row === 'fish' ? P.fishUseLinesHtml(P.fishUseEntries(h.props, P.fishCodesForMode('all'))) : undefined }))),
      details: rows.slice(0, 6).map((h) => ({ name: (nodeOf(h.row)?.name || '').slice(0, 30), value: h.title })),
      choices: rows.map((h) => () => cardOf(h)),
      choiceNames: rows.map((h) => ({ layer: nodeOf(h.row)?.name || P.LAYERS[h.sse]?.name || '', title: String(h.title || '').replace(/<[^>]+>/g, '') })),
    }
  }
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
  if (sfIndex) {
    const ids = SF.seafloorSourceIds(sfIndex), first = SF.SEAFLOOR_SOURCES[ids[0]]
    out.push({ id: 'seafloor', group: 'base', groupLabel: 'Base map', kind: 'style', pack, name: 'Seafloor depth', sub: SF.seafloorArea(sfIndex) || '',
      hue: SF.SEAFLOOR_HUE, iconSvg: ICONS.shore, source: { name: ids.map((id) => SF.SEAFLOOR_SOURCES[id].short).join(', '), url: first?.href || '' },
      legend: null, def: null, minZoom: 0 })
  }
  const order = ['habitat', 'shore', 'property', 'base']
  out.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group))
  return out
}
