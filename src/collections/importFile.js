/**
 * Read a map-data file in the browser for the collection importer (src/collections/ImportSheet.jsx).
 * Nothing is uploaded: the page reads the file, the person matches columns, and only the finished rows go to the
 * server (importEntries in lib/content/collections.js).
 *
 *   GeoJSON                          read directly
 *   zip (shapefile / geodatabase /   GDAL (gdal3.js, WebAssembly in a Web Worker), loaded the first time it's needed
 *   KML / GeoPackage / CSV inside),  (~10 MB compressed, cached by the browser after). Everything comes out as
 *   KML, KMZ, GeoPackage, CSV        longitude/latitude (EPSG:4326), whatever projection the file used.
 */
import initGdalJs from 'gdal3.js'
import gdalJsUrl from 'gdal3.js/dist/package/gdal3.js?url'
import gdalWasmUrl from 'gdal3.js/dist/package/gdal3WebAssembly.wasm?url'
import gdalDataUrl from 'gdal3.js/dist/package/gdal3WebAssembly.data?url'

export const ACCEPT = '.zip,.geojson,.json,.kml,.kmz,.gpkg,.csv'
const DATASET_IN_ZIP = /\.(gdb|shp|kml|gpkg|geojson|json|csv)$/i

let gdalPromise = null
const gdal = () => (gdalPromise ||= initGdalJs({ paths: { js: gdalJsUrl, wasm: gdalWasmUrl, data: gdalDataUrl } }).catch((e) => { gdalPromise = null; throw e }))

/** The paths inside a zip, from its central directory (no unzip library needed). */
export async function zipEntries(file) {
  const tail = new DataView(await file.slice(Math.max(0, file.size - 65557)).arrayBuffer())
  let eocd = -1
  for (let i = tail.byteLength - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { eocd = i; break }
  if (eocd < 0) throw new Error('That zip file looks damaged (no table of contents).')
  const count = tail.getUint16(eocd + 10, true), size = tail.getUint32(eocd + 12, true), offset = tail.getUint32(eocd + 16, true)
  const dir = new DataView(await file.slice(offset, offset + size).arrayBuffer())
  const names = [], dec = new TextDecoder()
  for (let p = 0, n = 0; n < count && p + 46 <= dir.byteLength; n++) {
    if (dir.getUint32(p, true) !== 0x02014b50) break
    const nameLen = dir.getUint16(p + 28, true), extra = dir.getUint16(p + 30, true), comment = dir.getUint16(p + 32, true)
    names.push(dec.decode(new Uint8Array(dir.buffer, dir.byteOffset + p + 46, nameLen)))
    p += 46 + nameLen + extra + comment
  }
  return names
}

/** Datasets worth opening inside a zip: each .gdb folder once, and loose shapefiles / KML / etc. (not inside a .gdb). */
function datasetsInZip(names) {
  const out = new Set()
  for (const n of names) {
    if (/(^|\/)__MACOSX\//.test(n) || /(^|\/)\._/.test(n)) continue
    const gdb = n.match(/^(.*?\.gdb)\//i)
    if (gdb) { out.add(gdb[1]); continue }
    if (DATASET_IN_ZIP.test(n) && !n.endsWith('/')) out.add(n)
  }
  return [...out]
}

const geomKind = (t = '') => /point/i.test(t) ? 'points' : /line/i.test(t) ? 'lines' : /polygon|surface/i.test(t) ? 'areas' : t ? 'shapes' : null

/**
 * Open a file. Returns { layers: [{ id, name, count, kind }], read(layerId) → features } where kind is
 * 'points' | 'lines' | 'areas' | null (no locations). onStatus(text) reports slow steps.
 */
export async function openFile(file, onStatus = () => {}) {
  const lower = file.name.toLowerCase()
  if (lower.endsWith('.geojson') || lower.endsWith('.json')) {
    const gj = JSON.parse(await file.text())
    const features = gj.type === 'FeatureCollection' ? gj.features : gj.type === 'Feature' ? [gj] : []
    if (!features.length) throw new Error('No map features in that file.')
    return { layers: [{ id: 'geojson', name: file.name.replace(/\.(geo)?json$/i, ''), count: features.length, kind: geomKind(features[0]?.geometry?.type) }], read: async () => features }
  }
  onStatus('Loading the map-file reader (the first time takes a little while)…')
  const Gdal = await gdal()
  onStatus('Reading the file…')
  let datasets = []
  if (lower.endsWith('.zip')) {
    const inner = datasetsInZip(await zipEntries(file))
    if (!inner.length) throw new Error('No map data found in that zip (looked for a geodatabase, shapefile, KML, GeoPackage, GeoJSON or CSV).')
    await Gdal.open(file, [], ['vsizip']).catch(() => {})   // mounts the zip at /input/<name>; the zip itself isn't a dataset
    for (const path of inner) {
      const r = await Gdal.open(`/input/${file.name}/${path}`, csvOptions(path), ['vsizip']).catch(() => null)
      if (r?.datasets?.length) datasets.push(...r.datasets.map((d) => ({ d, label: path.split('/').pop() })))
    }
  } else {
    const r = await Gdal.open(file, csvOptions(lower), lower.endsWith('.kmz') ? ['vsizip'] : []).catch(() => null)
    datasets = (r?.datasets || []).map((d) => ({ d, label: file.name }))
  }
  if (!datasets.length) throw new Error('Couldn’t read that file. Try exporting it as GeoJSON or a zipped shapefile.')
  const layers = []
  for (const { d, label } of datasets) {
    const info = d.info?.layers ? d.info : await Gdal.ogrinfo(d, ['-so', '-json']).catch(() => ({ layers: [] }))
    for (const l of info.layers || []) {
      layers.push({ id: `${layers.length}`, name: datasets.length > 1 ? `${l.name} (${label})` : l.name, layer: l.name, d, count: l.featureCount ?? 0,
        kind: geomKind(l.geometryFields?.[0]?.type || l.geometryType) })
    }
  }
  return {
    layers: layers.map(({ d, layer, ...x }) => x),
    async read(id) {
      const l = layers.find((x) => x.id === id)
      onStatus('Reading the layer…')
      const out = await Gdal.ogr2ogr(l.d, ['-f', 'GeoJSON', '-t_srs', 'EPSG:4326', '-dim', '2', l.layer])
      const bytes = await Gdal.getFileBytes(out)
      onStatus('')
      return JSON.parse(new TextDecoder().decode(bytes)).features || []
    },
  }
}
const csvOptions = (name) => /\.csv$/i.test(name)
  ? ['X_POSSIBLE_NAMES=lon,lng,long,longitude,x,*_lon,*_lng', 'Y_POSSIBLE_NAMES=lat,latitude,y,*_lat', 'KEEP_GEOM_COLUMNS=NO', 'AUTODETECT_TYPE=YES'] : []

/** One point per feature: the point itself, or the middle of a line/area's extent (said so in the importer). */
export function pointOf(geom) {
  if (!geom) return null
  if (geom.type === 'Point') return geom.coordinates
  if (geom.type === 'MultiPoint') return geom.coordinates[0]
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  const walk = (c) => { if (typeof c[0] === 'number') { minX = Math.min(minX, c[0]); maxX = Math.max(maxX, c[0]); minY = Math.min(minY, c[1]); maxY = Math.max(maxY, c[1]) } else c.forEach(walk) }
  if (geom.coordinates) walk(geom.coordinates)
  return Number.isFinite(minX) ? [(minX + maxX) / 2, (minY + maxY) / 2] : null
}

// ---------- column matching ----------

const SKIP = /^(objectid|fid|ogc_fid|globalid|shape_(length|area|leng)|shape|gdb_(geomattr_data|archive_oid)|created_(user|date)|last_edited_(user|date))$/i
/** "HABITAT_TYPE_2" → "Habitat type 2" */
export const prettyLabel = (k) => { const s = String(k).replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim().toLowerCase(); return s.charAt(0).toUpperCase() + s.slice(1) }
/** Trim and squeeze spaces; empty → '' */
export const tidy = (v) => (v == null ? '' : String(v)).replace(/\s+/g, ' ').trim()
/** "Tidal Marsh Restoration" → "Tidal marsh restoration" (only when every word is capitalized, so names like "San Juan" in mixed text survive) */
export const sentenceCase = (s) => /^([A-Z][a-z'’-]*)(\s+[A-Z][a-z'’-]*)+$/.test(s) ? s.charAt(0) + s.slice(1).toLowerCase() : s

/**
 * The columns of a layer with a first value and a starting guess of where each goes:
 * { key, sample, empty, to: 'title' | 'description' | 'group' | 'detail' | 'skip', label }
 */
export function guessColumns(features) {
  const keys = [...new Set(features.flatMap((f) => Object.keys(f.properties || {})))]
  const cols = keys.map((key) => {
    const vals = features.map((f) => tidy(f.properties?.[key]))
    const sample = vals.find(Boolean) || ''
    return { key, sample, empty: !sample, to: 'detail', label: prettyLabel(key) }
  })
  const pick = (re) => cols.find((c) => !c.empty && c.to === 'detail' && re.test(c.key))
  const title = pick(/^(name|title|site_?name|project_?name|label)$/i) || pick(/name|title/i)
  if (title) { title.to = 'title'; title.auto = true }
  const desc = pick(/^(description|desc|notes?|comments?|summary|details?)$/i) || pick(/descr|notes?|comment|summary/i)
  if (desc) { desc.to = 'description'; desc.auto = true }
  for (const c of cols) if (c.to === 'detail' && (c.empty || SKIP.test(c.key))) c.to = 'skip'
  return cols
}

/**
 * Turn features + column choices into import rows: { title, lon, lat, descriptionMd, details, group }.
 * Columns sharing a detail label are joined with ", ". Rows without a title or a location come back in `skipped`.
 */
export function buildRows(features, cols, { tidyText = true } = {}) {
  const t = (v) => tidyText ? tidy(v) : (v == null ? '' : String(v))
  // A description keeps its line breaks (a bulleted list of links survives the tidy-up); spaces within a line are squeezed
  const para = (v) => tidyText ? (v == null ? '' : String(v)).split(/\r?\n/).map(tidy).join('\n').replace(/\n{3,}/g, '\n\n').trim() : (v == null ? '' : String(v))
  const rows = [], skipped = []
  features.forEach((f, i) => {
    const p = f.properties || {}, pt = pointOf(f.geometry)
    const get = (to) => cols.filter((c) => c.to === to).map((c) => t(p[c.key])).filter(Boolean)
    const title = get('title').join(' · ')
    // A row with a location but no title is kept (title ''): the importer's check step asks for one (Josh 2026-11-17)
    if (!pt || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) { skipped.push({ row: i + 1, why: 'no location' }); return }
    const details = []
    for (const c of cols.filter((x) => x.to === 'detail')) {
      const v = t(p[c.key]); if (!v) continue
      const label = tidy(c.label) || prettyLabel(c.key), have = details.find((d) => d.label === label)
      if (have) have.value += `, ${v}`; else details.push({ label, value: v })
    }
    let group = get('group').join(' · ') || null
    if (group && tidyText) group = sentenceCase(group)
    rows.push({ row: i + 1, title: title.slice(0, 120), lon: +pt[0].toFixed(6), lat: +pt[1].toFixed(6), descriptionMd: cols.filter((c) => c.to === 'description').map((c) => para(p[c.key])).filter(Boolean).join('\n\n') || null,
      details: details.slice(0, 20).map((d) => ({ label: d.label.slice(0, 60), value: d.value.slice(0, 500) })), group: group && group.slice(0, 120) })
  })
  return { rows, skipped }
}

/** Same-title rows (likely two places, or one place twice). */
export function sameNames(rows) {
  const by = new Map()
  for (const r of rows) { const k = r.title.toLowerCase(); by.set(k, [...(by.get(k) || []), r]) }
  return [...by.values()].filter((g) => g.length > 1)
}
/** Meters between two rows' points. */
export function meters(a, b) {
  const R = 6371000, toR = Math.PI / 180, dLat = (b.lat - a.lat) * toR, dLon = (b.lon - a.lon) * toR
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}
