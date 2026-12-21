/**
 * Collections on a subsite's map (docs/COLLECTIONS_PLAN.md §5) — shared by every subsite that shows them.
 * Server: lib/content/collections.js, read via GET /api/auth/ea/collections?site= (public, CDN ~1 min).
 *
 *   useCollections(site)            the published collections + entries shown on this subsite, as a tree
 *   addCollectionLayers(map, …)     one clustered GeoJSON source + cluster / count / pin layers (ids COLLECTION_LAYERS)
 *   collectionHit(map, point)       what a click landed on: { cluster } or { entryId }
 *   openEntryPopup(map, entry, …)   the entry's card (photo album, title, description, provenance) in the shared popup frame
 *
 * URL state (the host site writes these): coff = collection ids turned off (comma), entry = the open entry's id.
 */
import { useEffect, useMemo, useState } from 'react'
import mapboxgl from 'mapbox-gl'
import { buildPopupCard, escapeHtml } from '../friends/popupCard.js'
import { addMarkerImage, markerDataUri, markerAnchor, loadIconLibrary, sizeScale } from '../lib/markers.js'
import { keepPopupOnMap } from '../lib/popupFit.js'
import { renderLightMarkdown } from './lightMarkdown.js'
import { readVideoUrl } from '../../lib/content/videoUrl.js'

const SOURCE = 'ea-collections'
export const COLLECTION_LAYERS = ['ea-col-clusters', 'ea-col-count', 'ea-col-pins']
const CLUSTER_COLOR = '#1f2937'
// A collection with no pin color of its own (and none on the collection it's inside) takes one of these, by position.
const PALETTE = ['#d9480f', '#7048e8', '#0c8599', '#c2255c', '#2b8a3e', '#e67700']
// The default icon: a plain white dot
export const DOT = { glyph: 'M12 7.5a4.5 4.5 0 1 0 0 9a4.5 4.5 0 1 0 0-9z' }
export const DEFAULT_COLOR = PALETTE[0]

/**
 * A style ({ pinColor, glyph, shape, size }) → marker spec (src/lib/markers.js). glyph: a library id ('ph-bird', needs `library`
 * loaded) or one of the site's own glyphs (`glyphs`: { id: { spec } }); anything unknown → the dot.
 */
export function markerOf(style = {}, { glyphs = {}, library = null, fallback } = {}) {
  const g = style.glyph
  const icon = !g ? fallback?.icon || DOT : library?.ICONS[g] ? { d: library.ICONS[g].d, box: library.ICON_BOX } : glyphs[g]?.spec || DOT
  return { shape: style.shape || fallback?.shape || 'pin', color: style.pinColor || fallback?.color || DEFAULT_COLOR, icon, size: style.size || fallback?.size || 'm' }
}

// ---------- data ----------

/**
 * The tree: roots = top-level collections, each with children (nested collections) and its own entries.
 * Every collection gets `pin` (its pin spec, inherited from the collection it's inside when it has no style of
 * its own), `path` (names from the top, for the popup's eyebrow) and `total` (entries including nested ones).
 */
export function buildCollectionTree(data, glyphs = {}, library = null) {
  const byId = new Map((data?.collections || []).map((c) => [c.id, { ...c, children: [], entries: [] }]))
  const roots = []
  for (const c of byId.values()) (c.parentId != null && byId.has(c.parentId) ? byId.get(c.parentId).children : roots).push(c)
  const sort = (list) => list.sort((a, b) => a.position - b.position || a.id - b.id)
  sort(roots)
  for (const e of data?.entries || []) byId.get(e.collectionId)?.entries.push(e)
  const visit = (c, parent, i) => {
    // Unset parts of the style come from the collection it's inside (top level: a palette color, a pin, the dot)
    c.pin = markerOf(c.style || {}, { glyphs, library, fallback: parent ? parent.pin : { color: PALETTE[i % PALETTE.length], shape: 'pin', icon: DOT } })
    c.path = parent ? [...parent.path, c.name] : [c.name]
    // Where the data comes from: its own source, or the one of the collection it's inside
    c.credit = c.source || (parent ? parent.credit : null)
    // Entries show to visitors without a photo: its own setting, else the one of the collection it's inside, else no
    c.photoFree = typeof c.style?.photoFree === 'boolean' ? c.style.photoFree : parent ? parent.photoFree : false
    // The map zoom its entries show from: its own, else the one of the collection it's inside, else every zoom (null)
    c.minZoom = Number.isFinite(c.style?.minZoom) ? c.style.minZoom : parent ? parent.minZoom : null
    c.rootId = parent ? parent.rootId : c.id
    sort(c.children).forEach((k) => visit(k, c, i))
    c.total = c.entries.length + c.children.reduce((n, k) => n + k.total, 0)
  }
  roots.forEach((c, i) => visit(c, null, i))
  const entries = new Map((data?.entries || []).map((e) => [e.id, e]))
  return { roots, byId, entries }
}

/** Published data + the editing view (useCollectionEditing().manage): the editing view wins, so hidden collections and
 *  entries still missing a photo show while editing. */
function mergeData(pub, manage) {
  if (!manage) return pub
  // Something removed while editing leaves the editing view at once; the published copy catches up within a minute
  const mine = new Set(manage.collections.map((c) => c.id)), homes = new Set(manage.collections.map((c) => c.homeSite))
  const editable = new Set(manage.collections.filter((c) => c.canEditEntries).map((c) => c.id))
  const cols = new Map((pub?.collections || []).filter((c) => mine.has(c.id) || !homes.has(c.homeSite)).map((c) => [c.id, c]))
  for (const c of [...manage.collections, ...(manage.attached || [])]) cols.set(c.id, { ...cols.get(c.id), ...c })
  const ents = new Map((pub?.entries || []).filter((e) => !editable.has(e.collectionId) && cols.has(e.collectionId)).map((e) => [e.id, e]))
  for (const e of manage.entries) ents.set(e.id, e)
  return { collections: [...cols.values()], entries: [...ents.values()] }
}

/**
 * The published collections for a subsite (plus, while editing, the editing view: `manage`).
 * Never throws: with accounts off (or a failed read) there are none. refresh() re-reads past the CDN copy (after editing).
 */
/**
 * The left panel's top level in one order: the page's datasets (resolveTree roots, src/lib/siteContent.js) and the
 * top-level collections together (Josh 2026-11-17: a collection can sit anywhere among the datasets). A collection
 * with no saved place comes after the datasets. Returns [{ id, node } | { id: 'col-<id>', collection }].
 */
export function mixPanelRows(nodes = [], collections = []) {
  const rows = [
    ...nodes.map((node, i) => ({ id: node.id, node, at: node.order ?? node.index ?? i, tie: i })),
    ...collections.map((collection, i) => ({ id: `col-${collection.id}`, collection, at: collection.panelPosition, tie: nodes.length + i })),
  ]
  const placed = (r) => r.at != null
  return rows.sort((a, b) => (placed(a) && placed(b) ? a.at - b.at : placed(b) - placed(a)) || a.tie - b.tie)
}

export function useCollections(site, { glyphs, manage = null } = {}) {
  const [pub, setPub] = useState(null)
  const [library, setLibrary] = useState(null)
  const [nonce, setNonce] = useState(0)
  const data = useMemo(() => (pub ? mergeData(pub, manage) : null), [pub, manage])
  // The icon library loads only when a collection uses one of its icons
  const needsLibrary = !!data?.collections?.some((c) => c.style?.glyph?.startsWith('ph-'))
  useEffect(() => { if (needsLibrary && !library) loadIconLibrary().then(setLibrary) }, [needsLibrary, library])
  useEffect(() => {
    const ac = new AbortController()
    fetch(`/api/auth/ea/collections?site=${encodeURIComponent(site)}${nonce ? `&fresh=${nonce}` : ''}`, { signal: ac.signal })
      .then((r) => (r.ok ? r.json() : { collections: [], entries: [] }))
      .then(setPub)
      .catch((e) => { if (e.name !== 'AbortError') setPub({ collections: [], entries: [] }) })
    return () => ac.abort()
  }, [site, nonce])
  const tree = useMemo(() => buildCollectionTree(data, glyphs, library), [data, glyphs, library])
  // After editing: re-read past the CDN copy, and replace this browser's own stored copy of the plain address too
  // (it would otherwise be served once more on the next page load, showing the editor their old order)
  const refresh = () => { setNonce(Date.now()); fetch(`/api/auth/ea/collections?site=${encodeURIComponent(site)}`, { cache: 'reload' }).catch(() => {}) }
  return { ready: !!data && (!needsLibrary || !!library), tree, library, refresh }
}

/** Is this collection showing: neither it nor anything it's inside is in the off set. */
export function collectionShowing(tree, id, off) {
  for (let c = tree.byId.get(id); c; c = c.parentId != null ? tree.byId.get(c.parentId) : null) if (off.has(c.id)) return false
  return true
}

/** Is the map zoomed out past the zoom this collection shows from (style.minZoom, CollectionForm's "Shows from zoom")? */
export const zoomHides = (c, zoom) => c?.minZoom != null && zoom < c.minZoom
/** The panel's note for a collection the map is zoomed out past: the same words as a zoom-limited dataset row. */
export const zoomGate = (c, zoom) => (zoomHides(c, zoom) ? `shows from zoom ${c.minZoom}` : null)

// URL helpers: coff = ids off, entry = open entry
export function readCollectionUrl(sp) {
  const n = (v) => { const x = Number(v); return Number.isSafeInteger(x) && x > 0 ? x : null }
  return { off: new Set((sp.get('coff') || '').split(',').map(n).filter(Boolean)), entry: n(sp.get('entry')) }
}
export function writeCollectionUrl(sp, { off, entry }) {
  if (off?.size) sp.set('coff', [...off].sort((a, b) => a - b).join(','))
  if (entry) sp.set('entry', String(entry))
}

// ---------- map ----------

// Each entry's marker is drawn at its collection's size (one image per marker; the layer scales it)
const PIN_SIZE = ['coalesce', ['get', 'size'], 1]
// The image name carries the style, so a changed marker gets a fresh image
const iconName = (c) => `ea-col-${c.id}-${c.pin.shape}-${c.pin.color.slice(1)}-${(c.style?.glyph || 'dot')}`

/** Add (or refresh) the collections source + layers on top of the map. Safe to call after every style load. */
// Per map: what is drawn now ({ tree, off, gated }), so a zoom across a collection's "shows from zoom" redraws it.
// The collections share one clustered source, so a layer minzoom can't hide one collection: its entries leave the
// source instead, which also keeps them out of the cluster counts.
const DRAWN = new WeakMap()
const gatedKey = (tree, zoom) => [...tree.byId.values()].filter((c) => zoomHides(c, zoom)).map((c) => c.id).join(',')
function watchZoom(map) {
  if (DRAWN.has(map)) return
  DRAWN.set(map, {})
  map.on('zoom', () => {
    const d = DRAWN.get(map)
    if (d.tree && gatedKey(d.tree, map.getZoom()) !== d.gated) addCollectionLayers(map, d.tree, d.off)
  })
}

export async function addCollectionLayers(map, tree, off) {
  const all = [...tree.byId.values()]
  watchZoom(map)
  await Promise.all(all.filter((c) => !map.hasImage(iconName(c))).map((c) => addMarkerImage(map, iconName(c), c.pin)))
  const zoom = map.getZoom()
  Object.assign(DRAWN.get(map), { tree, off, gated: gatedKey(tree, zoom) })
  const features = []
  for (const c of all) {
    if (!collectionShowing(tree, c.id, off) || zoomHides(c, zoom)) continue
    for (const e of c.entries) features.push({ type: 'Feature', id: e.id, geometry: { type: 'Point', coordinates: [e.lon, e.lat] }, properties: { e: e.id, icon: iconName(c), anchor: markerAnchor(c.pin.shape), size: sizeScale(c.pin.size), title: e.title, c: c.id } })
  }
  const fc = { type: 'FeatureCollection', features }
  if (map.getSource(SOURCE)) {
    map.getSource(SOURCE).setData(fc)
    if (map.getLayer('ea-col-pins')) map.setLayoutProperty('ea-col-pins', 'icon-size', PIN_SIZE)
    raiseCollectionLayers(map); return
  }
  map.addSource(SOURCE, { type: 'geojson', data: fc, cluster: true, clusterMaxZoom: 13, clusterRadius: 36 })
  map.addLayer({ id: 'ea-col-clusters', type: 'circle', source: SOURCE, filter: ['has', 'point_count'],
    paint: { 'circle-color': CLUSTER_COLOR, 'circle-opacity': 0.88, 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2,
      'circle-radius': ['step', ['get', 'point_count'], 13, 10, 16, 50, 20] } })
  map.addLayer({ id: 'ea-col-count', type: 'symbol', source: SOURCE, filter: ['has', 'point_count'],
    layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-size': 12, 'text-font': ['DIN Pro Bold', 'Arial Unicode MS Bold'], 'text-allow-overlap': true },
    paint: { 'text-color': '#ffffff' } })
  map.addLayer({ id: 'ea-col-pins', type: 'symbol', source: SOURCE, filter: ['!', ['has', 'point_count']],
    layout: { 'icon-image': ['get', 'icon'], 'icon-anchor': ['get', 'anchor'], 'icon-size': PIN_SIZE, 'icon-allow-overlap': true, 'icon-ignore-placement': true } })
}

/** Keep the collections above layers a site adds or re-adds later. */
export function raiseCollectionLayers(map) {
  for (const id of COLLECTION_LAYERS) if (map.getLayer(id)) map.moveLayer(id)
}

/** What a click hit: { cluster: {id, lngLat} } | { entryId } | null. */
export function collectionHit(map, point, tol = 4) {
  const live = COLLECTION_LAYERS.filter((id) => map.getLayer(id))
  if (!live.length) return null
  const f = map.queryRenderedFeatures([[point.x - tol, point.y - tol], [point.x + tol, point.y + tol]], { layers: live })
  const cl = f.find((x) => x.properties.cluster)
  if (cl) return { cluster: { id: cl.properties.cluster_id, lngLat: cl.geometry.coordinates } }
  const pin = f.find((x) => x.layer.id === 'ea-col-pins')
  return pin ? { entryId: Number(pin.properties.e) } : null
}

/** Zoom into a cluster far enough that it breaks apart. */
export function expandCluster(map, cluster) {
  map.getSource(SOURCE)?.getClusterExpansionZoom(cluster.id, (err, z) => {
    if (!err) map.easeTo({ center: cluster.lngLat, zoom: Math.min(z + 0.2, 18) })
  })
}

/** Hover-tip text for a collections feature (hosts pass it to installHoverTip). */
export function collectionTipHtml(tree, feature, cls = '') {
  if (feature.properties.cluster) return `<div class="${cls}"><b>${feature.properties.point_count} entries</b><div>Click to zoom in</div></div>`
  const c = tree.byId.get(Number(feature.properties.c))
  return `<div class="${cls}"><b>${escapeHtml(c?.name || '')}</b> · ${escapeHtml(feature.properties.title)}</div>`
}

const fmtDay = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
const fmtTaken = (ymd) => { const [y, m, d] = ymd.split('-').map(Number); return `Photo taken ${new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}` }

// A video on an entry (added by web address): its credit is the link to where the video lives, so the source is on the slide itself
function videoSlide(p) {
  const v = readVideoUrl(p.url)
  if (!v) return null
  const credit = !p.credit || p.credit === v.label ? v.label : `${p.credit} ${v.provider === 'file' ? '·' : 'on'} ${v.label}`
  return { video: true, url: v.url, poster: p.poster, caption: p.caption, credit, creditHref: p.creditHref || v.url }
}

/** The entry's popup card HTML (shared popup frame: src/friends/popupCard.js). permalink = this entry's shareable URL. */
export function entryPopupHtml(tree, entry, permalink) {
  const c = tree.byId.get(entry.collectionId)
  const added = `Added by ${entry.addedBy || 'a former contributor'}, ${fmtDay(entry.addedAt)}`
  const changed = entry.updatedAt && fmtDay(entry.updatedAt) !== fmtDay(entry.addedAt)
    ? ` · updated${entry.updatedBy && entry.updatedBy !== entry.addedBy ? ` by ${entry.updatedBy}` : ''}, ${fmtDay(entry.updatedAt)}` : ''
  return buildPopupCard({
    accent: c?.pin.color,
    layerName: (c?.path || []).join(' › '),
    swatchIcon: c ? markerDataUri(c.pin) : undefined,
    title: entry.title,
    photos: entry.photos.map((p) => (p.kind === 'video' ? videoSlide(p) : { url: p.url, caption: p.caption, credit: p.credit, creditHref: p.creditHref, note: p.takenOn ? fmtTaken(p.takenOn) : '' })).filter(Boolean),
    lead: entry.descriptionMd ? `<div class="fp-md">${renderLightMarkdown(entry.descriptionMd)}</div>` : '',
    fields: entry.details || [],
    detailsOpen: true,
    // The collection's source (with its logo) when it has one; who added the entry stays on the line below
    source: c?.credit ? { credit: c.credit.name, url: c.credit.url } : { credit: `${added}${changed}`, url: permalink },
    friends: c?.credit?.logo === 'friends',
    footNote: c?.credit ? `${escapeHtml(added + changed)}${permalink ? ` · <a href="${escapeHtml(permalink)}">Link to this entry</a>` : ''}` : '',
  })
}

/** Open an entry's popup at its point; returns the popup (closing it calls onClose). onEdit: adds an "Edit entry" button. */
export function openEntryPopup(map, tree, entry, { permalink, onClose, onEdit } = {}) {
  const pin = tree.byId.get(entry.collectionId)?.pin, pinShape = (pin?.shape || 'pin') === 'pin', k = sizeScale(pin?.size)
  // the popup clears the marker at its drawn size
  const offset = pinShape ? { bottom: [0, Math.round(-24 * k)], top: [0, 4], left: [Math.round(10 * k), Math.round(-12 * k)], right: [Math.round(-10 * k), Math.round(-12 * k)] } : Math.round(16 * k)
  const popup = new mapboxgl.Popup({ maxWidth: '360px', offset })
    .setLngLat([entry.lon, entry.lat]).setHTML(entryPopupHtml(tree, entry, permalink)).addTo(map)
  if (onClose) popup.on('close', onClose)
  if (onEdit) {
    const body = popup.getElement().querySelector('.fp-body')
    const b = document.createElement('button')
    b.type = 'button'; b.className = 'fp-btn'; b.textContent = 'Edit entry'; b.style.marginTop = '10px'
    b.addEventListener('click', () => { popup.remove(); onEdit(entry.id) })
    body?.appendChild(b)
  }
  return keepPopupOnMap(popup)
}
