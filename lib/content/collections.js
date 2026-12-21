/**
 * Collections of map entries (docs/COLLECTIONS_PLAN.md). Tables: lib/accounts/sql/006_collections.sql.
 *
 * Who may do what — always decided on the collection's HOME subsite (lib/accounts/siteRoles.js requireSite):
 *   Subsite Admin / Admin  create, edit, nest, hide, remove, restore collections; show them on other subsites they
 *                          also run; give and take Editor grants; everything an Editor can do
 *   Editor                 add / edit / remove / restore entries and their photos, in collections they hold a grant
 *                          on (a grant covers collections nested inside; collection_id null = the whole subsite)
 *
 * Nothing is hard-deleted: removed rows keep removed_at/removed_by and a trash_batch; Restore takes a batch back.
 * Every change to an entry first saves its previous state to content.entry_revision (append-only).
 * Every write lands in auth.audit_log as collections.<action>.
 */
import { put } from '@vercel/blob'
import { randomUUID } from 'node:crypto'
import { usersPool, SCHEMA } from '../accounts/auth.js'
import { audit, requestIp } from '../accounts/audit.js'
import { isSubsite, requireSite, siteStanding, grantRole, revokeRole, membersOf, RoleError, SUBSITES } from '../accounts/siteRoles.js'
import { inviteUser } from '../accounts/invite.js'
import { FROM, esc } from '../accounts/email.js'
import { adminStanding } from '../accounts/admin.js'
import { fetchPublicPhoto, WebPhotoError } from './webPhoto.js'
import { lookupVideo, VideoUrlError } from './webVideo.js'

const q = (sql, params = []) => usersPool().query(sql, params).then((r) => r.rows)
const IS_PROD = process.env.VERCEL_ENV === 'production'
const BLOB_PREFIX = IS_PROD ? 'collections' : 'dev/collections'

export const LIMITS = { title: 120, name: 120, description: 2000, caption: 300, credit: 200, creditHref: 500, photos: 12, depth: 3, photoBytes: 4 * 1024 * 1024,
  details: 20, detailLabel: 60, detailValue: 500, importRows: 1000, importGroups: 30 }
/** Partner logos a collection's source may show (keys only; the images live in src/collections/sourceLogos.js). */
const SOURCE_LOGOS = ['friends']

export class CollectionError extends Error {
  constructor(status, message, code = 'INVALID') { super(message); this.status = status; this.code = code }
}
export { RoleError }
const bad = (msg, code) => new CollectionError(400, msg, code)
// Marker shapes (src/lib/markers.js SHAPES)
const MARKER_SHAPES = ['pin', 'circle', 'square', 'diamond', 'hexagon', 'none']

// ---------- validation ----------

function line(v, max, label, required = false) {
  const s = v == null ? '' : String(v).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (required && !s) throw bad(`${label} is required.`)
  if (s.length > max) throw bad(`${label} is too long (${max} characters max).`)
  return s || null
}
/** Light-formatting text (a small Markdown subset, rendered by our own whitelist renderer — never as HTML). */
function markdown(v, max, label) {
  if (v == null) return null
  const s = String(v).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim()
  if (s.length > max) throw bad(`${label} is too long (${max} characters max).`)
  return s || null
}
function coord(v, lim, label) {
  const n = Number(v)
  if (v === '' || v == null || !Number.isFinite(n) || Math.abs(n) > lim) throw bad(`${label} must be a number between -${lim} and ${lim}.`)
  return Math.round(n * 1e6) / 1e6
}
function style(v) {
  const out = {}
  for (const [k, x] of Object.entries(v || {})) {
    if (x == null || x === '') continue
    if (k === 'pinColor') { if (!/^#[0-9a-fA-F]{6}$/.test(x)) throw bad('Colors must look like #1a2b3c.'); out[k] = x.toLowerCase() }
    else if (k === 'glyph') { if (!/^[a-z][a-z0-9-]{0,39}$/.test(x)) throw bad('Unknown icon.'); out[k] = x }
    else if (k === 'shape') { if (!MARKER_SHAPES.includes(x)) throw bad('Unknown marker shape.'); out[k] = x }
    // Marker size on the map (src/lib/markers.js SIZES); left out = as the collection it's inside, else medium
    else if (k === 'size') { if (!['s', 'm', 'l'].includes(x)) throw bad('Unknown marker size.'); out[k] = x }
    // Entries here show to visitors without a photo (true) or only with one (false); left out = as the collection it's inside
    else if (k === 'photoFree') out[k] = x === true || x === 'true'
    // The map zoom its entries show from (same rule as a panel dataset's zoom, lib/content/siteContent.js); left out =
    // as the collection it's inside, else every zoom
    else if (k === 'minZoom') {
      const n = typeof x === 'number' || (typeof x === 'string' && x.trim() !== '') ? Number(x) : NaN
      if (!Number.isFinite(n) || n < 0 || n > 22) throw bad('Zoom must be between 0 and 22.')
      out[k] = Math.round(n * 10) / 10
    }
    else throw bad(`Unknown style setting "${k}".`)
  }
  return out
}
/** Where a collection's data comes from: { name, url, logo } or null (= use the parent's). */
function source(v) {
  if (v == null || v === '') return null
  if (typeof v !== 'object') throw bad('Unknown source.')
  const name = line(v.name, LIMITS.name, 'The source name')
  let url = line(v.url, 300, 'The source link')
  if (url && !/^https?:\/\/[^\s]+$/i.test(url)) throw bad('The source link must start with https://')
  const logo = v.logo ? String(v.logo) : null
  if (logo && !SOURCE_LOGOS.includes(logo)) throw bad('Unknown logo.')
  if (!name && !url && !logo) return null
  if (!name) throw bad('Give the source a name (who the data comes from).')
  return { name, ...(url ? { url } : {}), ...(logo ? { logo } : {}) }
}
/** An entry's labeled detail lines: [{ label, value }], empty lines dropped. */
function details(v) {
  if (v == null) return []
  if (!Array.isArray(v)) throw bad('Details must be a list.')
  const out = []
  for (const d of v) {
    const label = line(d?.label, LIMITS.detailLabel, 'A detail label'), value = line(d?.value, LIMITS.detailValue, 'A detail value')
    if (!label && !value) continue
    if (!label) throw bad(`Give the detail “${value.slice(0, 30)}” a label.`)
    if (value) out.push({ label, value })
  }
  if (out.length > LIMITS.details) throw bad(`An entry holds at most ${LIMITS.details} detail lines.`)
  return out
}
/** A photo or video credit's source link: a full http(s) address, or null (same rule as lib/content/siteContent.js httpsUrl). */
function creditLink(v) {
  if (v == null || String(v).trim() === '') return null
  let u
  try { u = new URL(String(v).trim()) } catch { throw bad('The credit link must be a full web address, like https://example.org/page.') }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw bad('The credit link must be a web address (https://…).')
  if (u.href.length > LIMITS.creditHref) throw bad(`The credit link is too long (${LIMITS.creditHref} characters max).`)
  return u.href
}
/** The day a photo was taken, 'YYYY-MM-DD' (from the photo's camera data, or typed by an editor); null = unknown. */
function photoDay(v) {
  if (v == null || v === '') return null
  const s = String(v).trim()
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  const d = m && new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))
  if (!d || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) throw bad('The photo date must look like 2026-11-03.')
  if (+m[1] < 1900 || d.getTime() > Date.now() + 36 * 3600_000) throw bad("The photo date can't be in the future.")
  return s
}
const id = (v, label = 'item') => { const n = Number(v); if (!Number.isSafeInteger(n) || n <= 0) throw bad(`Unknown ${label}.`); return n }
const site = (v) => { if (!isSubsite(v)) throw bad('Unknown subsite.', 'BAD_SITE'); return v }
const slugify = (name) => (String(name).toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').replace(/[\s_-]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'collection')

/**
 * The page re-encodes every photo in the browser (src/collections/photoPrep.js), which drops EXIF/GPS: WebP, or JPEG where
 * the browser can't make WebP (Safari). Refuse anything else, and any file that still carries camera/location data.
 * Returns [extension, content type].
 */
const STILL_HAS_DATA = 'That photo still carries location/camera data. Please add it again from the page.'
function checkPhoto(buf) {
  if (buf.length > 20 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    for (let o = 12; o + 8 <= buf.length;) {
      const tag = buf.toString('ascii', o, o + 4), size = buf.readUInt32LE(o + 4)
      if (tag === 'EXIF' || tag === 'XMP ') throw bad(STILL_HAS_DATA)
      o += 8 + size + (size % 2)
    }
    return ['webp', 'image/webp']
  }
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    // Segments up to the image data: APP1 (EXIF/XMP) and APP13 (IPTC) are refused
    for (let o = 2; o + 4 <= buf.length;) {
      if (buf[o] !== 0xff) break
      const m = buf[o + 1]
      if (m === 0xda || m === 0xd9) break
      if (m === 0xe1 || m === 0xed) throw bad(STILL_HAS_DATA)
      o += 2 + buf.readUInt16BE(o + 2)
    }
    return ['jpg', 'image/jpeg']
  }
  throw bad('Photos must be added from the page, which converts them for you.')
}

// ---------- tree + permission helpers ----------

/** The collection and its ancestors, nearest first: [self, parent, …, top]. */
async function chainOf(collectionId, db = { query: (s, p) => usersPool().query(s, p) }) {
  const { rows } = await db.query(`WITH RECURSIVE a AS (
      SELECT c.*, 0 AS depth FROM content.collection c WHERE c.id = $1
      UNION ALL SELECT c.*, a.depth + 1 FROM content.collection c JOIN a ON c.id = a.parent_id WHERE a.depth < 10)
    SELECT * FROM a ORDER BY depth`, [collectionId])
  if (!rows.length) throw new CollectionError(404, 'No such collection.', 'NOT_FOUND')
  return rows
}
/** Every collection under this one (not including it). */
async function descendantsOf(collectionId) {
  return q(`WITH RECURSIVE d AS (
      SELECT c.id, c.parent_id, c.removed_at, 1 AS depth FROM content.collection c WHERE c.parent_id = $1
      UNION ALL SELECT c.id, c.parent_id, c.removed_at, d.depth + 1 FROM content.collection c JOIN d ON c.parent_id = d.id WHERE d.depth < 10)
    SELECT * FROM d`, [collectionId])
}

const manages = (st) => st.state === 'ok' && (st.level === 'admin' || st.level === 'site_admin')

/** Collection ids (on one subsite) this caller holds Editor grants for; 'all' for a whole-subsite grant. */
async function grantsOf(userId, homeSite) {
  const rows = await q(`SELECT collection_id FROM content.collection_grant WHERE user_id = $1 AND site = $2 AND revoked_at IS NULL`, [userId, homeSite])
  return rows.some((r) => r.collection_id == null) ? 'all' : new Set(rows.map((r) => Number(r.collection_id)))
}

/** Throw unless the caller may manage collections on this subsite (Subsite Admin there, or Admin). */
async function requireManage(headers, siteKey) { return requireSite(headers, site(siteKey), 'site_admin') }

/**
 * Throw unless the caller may add/edit entries in this collection. The collection (and its ancestors) must be live.
 * Returns { st, chain }.
 */
async function requireEntryEdit(headers, collectionId) {
  const chain = await chainOf(collectionId)
  if (chain.some((c) => c.removed_at)) throw bad("That collection is in the Trash. Restore it first.", 'IN_TRASH')
  const home = chain[chain.length - 1].home_site
  const st = await requireSite(headers, home, 'editor')
  if (st.level === 'editor') {
    const g = await grantsOf(st.user.id, home)
    if (g !== 'all' && !chain.some((c) => g.has(Number(c.id)))) throw new CollectionError(403, "You can't edit entries in that collection.", 'NO_PERMISSION')
  }
  return { st, chain }
}

const log = (st, headers, action, target, details) =>
  audit({ actorId: st.user.id, action: `collections.${action}`, targetId: target, ip: requestIp(headers), details })

/** Whether a collection shows entries that have no photo: its own setting, else the nearest one above it, else no. */
async function photoFreeOf(collectionId) {
  const [r] = await q(`WITH RECURSIVE up AS (
      SELECT id, parent_id, style, 0 AS d FROM content.collection WHERE id = $1
      UNION ALL SELECT c.id, c.parent_id, c.style, up.d + 1 FROM content.collection c JOIN up ON c.id = up.parent_id)
    SELECT (style->>'photoFree')::boolean AS v FROM up WHERE style ? 'photoFree' ORDER BY d LIMIT 1`, [collectionId])
  return !!r?.v
}

async function tx(fn) {
  const client = await usersPool().connect()
  try {
    await client.query('BEGIN')
    const out = await fn(client)
    await client.query('COMMIT')
    return out
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e } finally { client.release() }
}

// ---------- entry history ----------

async function snapshot(db, entryId) {
  const { rows: [e] } = await db.query(`SELECT * FROM content.entry WHERE id = $1 FOR UPDATE`, [entryId])
  if (!e) throw new CollectionError(404, 'No such entry.', 'NOT_FOUND')
  const { rows: photos } = await db.query(`SELECT id, caption, credit, credit_href AS "creditHref", to_char(taken_on, 'YYYY-MM-DD') AS "takenOn", position FROM content.entry_photo WHERE entry_id = $1 AND removed_at IS NULL ORDER BY position, id`, [entryId])
  return { row: e, snap: { title: e.title, lon: e.lon, lat: e.lat, descriptionMd: e.description_md, details: e.details || [], collectionId: Number(e.collection_id), photos: photos.map((p) => ({ ...p, id: Number(p.id) })) } }
}

/** Save the entry's current state as a revision and bump its version. Call inside tx() before changing it. */
async function saveRevision(db, entryId, userId, expectVersion) {
  const { row, snap } = await snapshot(db, entryId)
  if (row.removed_at) throw bad('That entry is in the Trash. Restore it first.', 'IN_TRASH')
  if (expectVersion != null && Number(expectVersion) !== row.version) throw new CollectionError(409, 'Someone else changed this entry since you opened it. Reload to see their changes.', 'STALE')
  await db.query(`INSERT INTO content.entry_revision (entry_id, version, snapshot, saved_by) VALUES ($1, $2, $3, $4)`, [entryId, row.version, JSON.stringify(snap), userId])
  await db.query(`UPDATE content.entry SET version = version + 1, updated_at = now(), updated_by = $2 WHERE id = $1`, [entryId, userId])
  return { row, snap, version: row.version + 1 }
}

// ---------- reads ----------

// kind 'video': url is the video's page or file address (./videoUrl.js) and poster its still image (sql/009_entry_video.sql)
const PHOTO_COLS = `p.id, p.entry_id AS "entryId", p.kind, p.poster, p.url, p.width, p.height, p.caption, p.credit, p.credit_href AS "creditHref", to_char(p.taken_on, 'YYYY-MM-DD') AS "takenOn", p.position`
const ENTRY_COLS = `e.id, e.collection_id AS "collectionId", e.title, e.lon, e.lat, e.description_md AS "descriptionMd", e.details, e.version,
  e.created_at AS "addedAt", ua.name AS "addedBy", e.updated_at AS "updatedAt", uu.name AS "updatedBy"`
const ENTRY_JOINS = `LEFT JOIN ${SCHEMA}."user" ua ON ua.id = e.created_by LEFT JOIN ${SCHEMA}."user" uu ON uu.id = e.updated_by`
// A top-level collection's place among the panel's datasets on a subsite ($1): stored beside the datasets' own
// order as the nav node `col-<id>` (lib/content/siteContent.js 'order'). Null = after the datasets.
const PANEL_POS = `(SELECT n.position FROM content.nav_node n WHERE n.site = $1 AND n.node_id = 'col-' || c.id) AS "panelPosition"`
const COLL_COLS = `c.id, c.home_site AS "homeSite", c.parent_id AS "parentId", c.slug, c.name, c.description_md AS "descriptionMd", c.style, c.source, c.position, c.hidden`

function attachPhotos(entries, photos) {
  const by = new Map(entries.map((e) => [Number(e.id), Object.assign(e, { id: Number(e.id), collectionId: Number(e.collectionId), photos: [] })]))
  for (const p of photos) by.get(Number(p.entryId))?.photos.push({ ...p, id: Number(p.id), entryId: Number(p.entryId) })
  return entries
}
const numIds = (rows) => rows.map((c) => ({ ...c, id: Number(c.id), parentId: c.parentId == null ? null : Number(c.parentId) }))

/**
 * Public: the published collections that show on this subsite (its own + ones attached to it) and their entries.
 * A hidden or removed collection hides everything inside it. Entries with no photo yet are left out.
 */
export async function collectionsForSite(siteKey) {
  site(siteKey)
  const colls = numIds(await q(`WITH RECURSIVE t AS (
      SELECT c.* FROM content.collection c
      WHERE c.parent_id IS NULL AND c.removed_at IS NULL AND NOT c.hidden
        AND (c.home_site = $1 OR EXISTS (SELECT 1 FROM content.collection_site s WHERE s.collection_id = c.id AND s.site = $1))
      UNION ALL
      SELECT c.* FROM content.collection c JOIN t ON c.parent_id = t.id WHERE c.removed_at IS NULL AND NOT c.hidden)
    SELECT ${COLL_COLS}, ${PANEL_POS} FROM t c ORDER BY c.parent_id NULLS FIRST, c.position, c.id`, [siteKey]))
  const ids = colls.map((c) => c.id)
  if (!ids.length) return { site: siteKey, collections: [], entries: [] }
  // Visitors see an entry once it has a photo, unless its collection (or one it is inside) shows entries without one
  const byId = new Map(colls.map((c) => [c.id, c]))
  const photoFree = (c) => { for (let x = c; x; x = x.parentId != null ? byId.get(x.parentId) : null) if (typeof x.style?.photoFree === 'boolean') return x.style.photoFree; return false }
  const free = colls.filter(photoFree).map((c) => c.id)
  const entries = await q(`SELECT ${ENTRY_COLS} FROM content.entry e ${ENTRY_JOINS}
    WHERE e.collection_id = ANY($1) AND e.removed_at IS NULL
      AND (e.collection_id = ANY($2) OR EXISTS (SELECT 1 FROM content.entry_photo p WHERE p.entry_id = e.id AND p.removed_at IS NULL))
    ORDER BY e.created_at`, [ids, free])
  const photos = entries.length ? await q(`SELECT ${PHOTO_COLS} FROM content.entry_photo p WHERE p.entry_id = ANY($1) AND p.removed_at IS NULL ORDER BY p.position, p.id`, [entries.map((e) => e.id)]) : []
  attachPhotos(entries, photos)
  return { site: siteKey, collections: colls, entries: entries.map(({ version, ...e }) => e) }
}

/**
 * For people who edit this subsite: its collections (hidden ones too) with what the caller may do on each,
 * every live entry (including ones still missing a photo), the Trash they may see, and — for Subsite Admins —
 * who holds roles and Editor grants here.
 */
export async function manageCollections(headers, siteKey) {
  site(siteKey)
  const st = await requireSite(headers, siteKey, 'editor')
  const admin = manages(st)
  const all = numIds(await q(`SELECT ${COLL_COLS}, ${PANEL_POS}, c.removed_at AS "removedAt" FROM content.collection c WHERE c.home_site = $1 ORDER BY c.parent_id NULLS FIRST, c.position, c.id`, [siteKey]))
  const live = all.filter((c) => !c.removedAt)
  const byId = new Map(all.map((c) => [c.id, c]))
  const g = admin ? 'all' : await grantsOf(st.user.id, siteKey)
  const editable = (c) => { for (let x = c; x; x = x.parentId ? byId.get(x.parentId) : null) if (g === 'all' || g.has(x.id)) return true; return false }
  const keep = new Set()
  for (const c of live) if (editable(c)) for (let x = c; x; x = x.parentId ? byId.get(x.parentId) : null) keep.add(x.id)
  const sitesOf = await q(`SELECT collection_id AS id, site FROM content.collection_site WHERE collection_id = ANY($1)`, [live.map((c) => c.id)])
  const collections = live.filter((c) => keep.has(c.id)).map((c) => ({
    ...c, alsoOn: sitesOf.filter((r) => Number(r.id) === c.id).map((r) => r.site), canManage: admin, canEditEntries: editable(c),
  }))
  const editIds = collections.filter((c) => c.canEditEntries).map((c) => c.id)
  const entries = editIds.length ? await q(`SELECT ${ENTRY_COLS} FROM content.entry e ${ENTRY_JOINS} WHERE e.collection_id = ANY($1) AND e.removed_at IS NULL ORDER BY e.created_at`, [editIds]) : []
  const photos = entries.length ? await q(`SELECT ${PHOTO_COLS} FROM content.entry_photo p WHERE p.entry_id = ANY($1) AND p.removed_at IS NULL ORDER BY p.position, p.id`, [entries.map((e) => e.id)]) : []
  attachPhotos(entries, photos)

  // Attached here from another subsite: listed (read-only) so this subsite's admins see what shows on their map.
  const attached = numIds(await q(`SELECT ${COLL_COLS}, ${PANEL_POS} FROM content.collection c JOIN content.collection_site s ON s.collection_id = c.id
    WHERE s.site = $1 AND c.home_site <> $1 AND c.removed_at IS NULL`, [siteKey]))

  // Trash: collections (by batch), entries (by batch), single photos — only what the caller could restore.
  const trashColls = admin ? await q(`SELECT c.trash_batch AS batch, min(c.removed_at) AS "removedAt", min(u.name) AS "removedBy",
      (array_agg(c.name ORDER BY c.parent_id NULLS FIRST, c.id))[1] AS label, count(*)::int AS collections,
      (SELECT count(*)::int FROM content.entry e WHERE e.trash_batch = c.trash_batch) AS entries
    FROM content.collection c LEFT JOIN ${SCHEMA}."user" u ON u.id = c.removed_by
    WHERE c.home_site = $1 AND c.removed_at IS NOT NULL GROUP BY c.trash_batch ORDER BY min(c.removed_at) DESC`, [siteKey]) : []
  const visibleIds = admin ? all.map((c) => c.id) : all.filter(editable).map((c) => c.id)
  const collBatches = new Set(trashColls.map((t) => t.batch))
  const trashEntries = (await q(`SELECT e.trash_batch AS batch, e.removed_at AS "removedAt", u.name AS "removedBy", e.title AS label, e.id AS "entryId", e.collection_id AS "collectionId"
    FROM content.entry e LEFT JOIN ${SCHEMA}."user" u ON u.id = e.removed_by
    WHERE e.collection_id = ANY($1) AND e.removed_at IS NOT NULL ORDER BY e.removed_at DESC LIMIT 500`, [visibleIds])).filter((t) => !collBatches.has(t.batch))
  const trashPhotos = await q(`SELECT p.id AS "photoId", p.kind, p.poster, p.url, p.caption, p.removed_at AS "removedAt", u.name AS "removedBy", e.id AS "entryId", e.title AS "entryTitle"
    FROM content.entry_photo p JOIN content.entry e ON e.id = p.entry_id LEFT JOIN ${SCHEMA}."user" u ON u.id = p.removed_by
    WHERE e.collection_id = ANY($1) AND e.removed_at IS NULL AND p.removed_at IS NOT NULL ORDER BY p.removed_at DESC LIMIT 500`, [visibleIds])

  const people = admin ? {
    members: await membersOf(siteKey),
    grants: (await q(`SELECT g.user_id AS "userId", u.email, u.name, g.collection_id AS "collectionId", g.granted_at AS "grantedAt"
      FROM content.collection_grant g JOIN ${SCHEMA}."user" u ON u.id = g.user_id WHERE g.site = $1 AND g.revoked_at IS NULL ORDER BY lower(u.email)`, [siteKey]))
      .map((r) => ({ ...r, collectionId: r.collectionId == null ? null : Number(r.collectionId) })),
  } : null

  return {
    site: siteKey, me: { level: st.level, state: st.state }, collections, attached, entries,
    trash: { collections: trashColls, entries: trashEntries.map((t) => ({ ...t, entryId: Number(t.entryId), collectionId: Number(t.collectionId) })), photos: trashPhotos.map((t) => ({ ...t, photoId: Number(t.photoId), entryId: Number(t.entryId) })) },
    people,
  }
}

/** An entry's earlier versions, newest first (for "restore the version from Tuesday"). */
export async function entryHistory(headers, entryId) {
  const [e] = await q(`SELECT id, collection_id, version FROM content.entry WHERE id = $1`, [id(entryId, 'entry')])
  if (!e) throw new CollectionError(404, 'No such entry.', 'NOT_FOUND')
  await requireEntryEdit(headers, e.collection_id)
  const revisions = await q(`SELECT r.version, r.saved_at AS "savedAt", u.name AS "savedBy", r.snapshot FROM content.entry_revision r
    LEFT JOIN ${SCHEMA}."user" u ON u.id = r.saved_by WHERE r.entry_id = $1 ORDER BY r.version DESC`, [e.id])
  return { entryId: Number(e.id), version: e.version, revisions }
}

// ---------- writes ----------

async function liveCollection(collectionId) {
  const [c] = await q(`SELECT * FROM content.collection WHERE id = $1`, [id(collectionId, 'collection')])
  if (!c) throw new CollectionError(404, 'No such collection.', 'NOT_FOUND')
  if (c.removed_at) throw bad('That collection is in the Trash. Restore it first.', 'IN_TRASH')
  return c
}
async function liveEntry(entryId) {
  const [e] = await q(`SELECT * FROM content.entry WHERE id = $1`, [id(entryId, 'entry')])
  if (!e) throw new CollectionError(404, 'No such entry.', 'NOT_FOUND')
  if (e.removed_at) throw bad('That entry is in the Trash. Restore it first.', 'IN_TRASH')
  return e
}
async function subtreeHeight(collectionId) {
  const d = (await descendantsOf(collectionId)).filter((x) => !x.removed_at)
  return d.reduce((m, x) => Math.max(m, x.depth), 0)
}
async function nextPosition(db, homeSite, parentId) {
  const { rows: [r] } = await db.query(`SELECT coalesce(max(position) + 1, 0) AS n FROM content.collection WHERE home_site = $1 AND parent_id IS NOT DISTINCT FROM $2 AND removed_at IS NULL`, [homeSite, parentId])
  return r.n
}
async function userByIdOrEmail(body) {
  const rows = body.userId
    ? await q(`SELECT id, email, banned FROM ${SCHEMA}."user" WHERE id = $1`, [String(body.userId)])
    : await q(`SELECT id, email, banned FROM ${SCHEMA}."user" WHERE lower(email) = $1`, [String(body.email || '').trim().toLowerCase()])
  if (!rows[0]) throw new CollectionError(404, 'No EarthAtlas account uses that email yet.', 'NO_ACCOUNT')
  if (rows[0].banned) throw bad('That account is banned.', 'BANNED')
  return rows[0]
}

const INVITES_PER_DAY = 20
async function inviteEditor(st, headers, home, body, origin) {
  const email = String(body.email || '').trim().toLowerCase()
  if (st.level !== 'admin') {
    const [{ n }] = await q(`SELECT count(*)::int AS n FROM ${SCHEMA}.audit_log WHERE actor_id = $1 AND action = 'collections.inviteEditor' AND at > now() - interval '1 day'`, [st.user.id])
    if (n >= INVITES_PER_DAY) throw bad(`You can invite up to ${INVITES_PER_DAY} people a day. Ask the EarthAtlas admin if you need more.`, 'TOO_MANY')
  }
  let res
  try { res = await inviteUser({ email, name: line(body.name, 80, 'The name'), role: 'user', origin }) } catch (e) { throw bad(e.message, 'INVITE') }
  await log(st, headers, 'inviteEditor', res.user.id, { site: home, email })
  await tellAdmin(`EarthAtlas: ${st.user.email} invited ${email} as an Editor on /${home}`,
    [`${st.user.name || st.user.email} (${st.user.email}) invited ${email} to EarthAtlas as an Editor on /${home}.`,
      'Nothing to do unless that looks wrong: the account is under /admin/users, and every change is listed under Subsites → Activity.'])
  return { id: res.user.id, email: res.user.email, banned: false }
}

/** A short note to the EarthAtlas admin (CONTACT_TO). Off production it is printed instead. */
async function tellAdmin(subject, lines) {
  const to = process.env.CONTACT_TO
  if (!IS_PROD || !to || !process.env.RESEND_API_KEY) { console.log(`\n[collections → admin note, not sent off production] ${subject}\n${lines.join('\n')}\n`); return }
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: FROM, to: [to], subject, text: lines.join('\n\n'),
        html: `<div style="font:15px/1.5 -apple-system,Segoe UI,sans-serif;color:#1d2a24">${lines.map((l) => `<p>${esc(l)}</p>`).join('')}</div>` }),
    })
    if (!r.ok) console.error(`[collections] admin note failed: ${r.status}`)
  } catch (e) { console.error(`[collections] admin note failed: ${e.message}`) }
}

/**
 * The Admin's view across every subsite (/admin/users → Subsites): who holds roles and Editor grants, each subsite's
 * collections with entry counts, everything in any Trash, and collections activity (filter by subsite / person).
 * Admin only, with the admin tools unlocked. Restoring from there uses collectionAction('restore').
 */
export async function collectionsOverview(headers, { site: only = '', actor = '', page = 1 } = {}) {
  const s = await adminStanding(headers)
  if (s.state !== 'unlocked') throw new CollectionError(s.state === 'signed-out' ? 401 : 403, 'Admin tools are locked.', 'LOCKED')
  const members = await q(`SELECT r.site, r.user_id AS "userId", u.email, u.name, r.role, r.granted_at AS "grantedAt"
    FROM content.site_role r JOIN ${SCHEMA}."user" u ON u.id = r.user_id WHERE r.revoked_at IS NULL ORDER BY r.site, r.role, lower(u.email)`)
  const grants = (await q(`SELECT g.site, g.user_id AS "userId", g.collection_id AS "collectionId" FROM content.collection_grant g WHERE g.revoked_at IS NULL`))
    .map((g) => ({ ...g, collectionId: g.collectionId == null ? null : Number(g.collectionId) }))
  const collections = numIds(await q(`SELECT c.id, c.home_site AS "homeSite", c.parent_id AS "parentId", c.name, c.hidden, c.position,
      (SELECT count(*)::int FROM content.entry e WHERE e.collection_id = c.id AND e.removed_at IS NULL) AS entries,
      (SELECT count(*)::int FROM content.entry e WHERE e.collection_id = c.id AND e.removed_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM content.entry_photo p WHERE p.entry_id = e.id AND p.removed_at IS NULL)) AS "noPhoto",
      (SELECT array_agg(site ORDER BY site) FROM content.collection_site cs WHERE cs.collection_id = c.id) AS "alsoOn"
    FROM content.collection c WHERE c.removed_at IS NULL ORDER BY c.home_site, c.parent_id NULLS FIRST, c.position, c.id`))
  const trash = [
    ...(await q(`SELECT 'collection' AS kind, c.home_site AS site, c.trash_batch AS batch, min(c.removed_at) AS "removedAt", min(u.email) AS "removedBy",
        (array_agg(c.name ORDER BY c.parent_id NULLS FIRST, c.id))[1] AS label, count(*)::int AS collections,
        (SELECT count(*)::int FROM content.entry e WHERE e.trash_batch = c.trash_batch) AS entries
      FROM content.collection c LEFT JOIN ${SCHEMA}."user" u ON u.id = c.removed_by WHERE c.removed_at IS NOT NULL
      GROUP BY c.home_site, c.trash_batch ORDER BY min(c.removed_at) DESC LIMIT 300`)),
    ...(await q(`SELECT 'entry' AS kind, c.home_site AS site, e.trash_batch AS batch, e.removed_at AS "removedAt", u.email AS "removedBy",
        e.title AS label, c.name AS "inCollection"
      FROM content.entry e JOIN content.collection c ON c.id = e.collection_id LEFT JOIN ${SCHEMA}."user" u ON u.id = e.removed_by
      WHERE e.removed_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM content.collection x WHERE x.trash_batch = e.trash_batch)
      ORDER BY e.removed_at DESC LIMIT 300`)),
  ].sort((a, b) => new Date(b.removedAt) - new Date(a.removedAt))
  const size = 100, pg = Math.max(1, Number(page) || 1)
  const where = [`(l.action LIKE 'collections.%' OR l.action LIKE 'admin.site_role_%')`], params = []
  if (only) { params.push(String(only)); where.push(`l.details->>'site' = $${params.length}`) }
  if (actor) { params.push(String(actor)); where.push(`l.actor_id = $${params.length}`) }
  const activity = await q(`SELECT l.id, l.at, l.action, l.details, l.target_id AS "targetId", l.actor_id AS "actorId", a.email AS "actorEmail", t.email AS "targetEmail"
    FROM ${SCHEMA}.audit_log l LEFT JOIN ${SCHEMA}."user" a ON a.id = l.actor_id LEFT JOIN ${SCHEMA}."user" t ON t.id = l.target_id
    WHERE ${where.join(' AND ')} ORDER BY l.at DESC LIMIT ${size} OFFSET ${(pg - 1) * size}`, params)
  return { subsites: SUBSITES, members, grants, collections, trash, activity, page: pg, pageSize: size }
}

/** Run one collections action. Returns a small result; the page re-reads manageCollections after. */
export async function collectionAction(headers, action, body = {}, origin = 'https://earthatlas.org') {
  switch (action) {
    // ----- collections (Subsite Admin) -----
    case 'createCollection': {
      const home = site(body.site)
      const st = await requireManage(headers, home)
      const name = line(body.name, LIMITS.name, 'The name', true)
      let parentId = null
      if (body.parentId != null && body.parentId !== '') {
        const chain = await chainOf(id(body.parentId, 'collection'))
        if (chain.some((c) => c.removed_at)) throw bad('That collection is in the Trash. Restore it first.', 'IN_TRASH')
        if (chain[0].home_site !== home) throw bad('Collections can only be nested inside collections of the same subsite.')
        if (chain.length + 1 > LIMITS.depth) throw bad(`Collections nest at most ${LIMITS.depth} levels deep.`, 'TOO_DEEP')
        parentId = Number(chain[0].id)
      }
      const base = slugify(name)
      const taken = new Set((await q(`SELECT slug FROM content.collection WHERE home_site = $1 AND (slug = $2 OR slug LIKE $2 || '-%')`, [home, base])).map((r) => r.slug))
      let slug = base
      for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`
      const row = await tx(async (db) => {
        const position = await nextPosition(db, home, parentId)
        const src = source(body.source)
        const { rows: [r] } = await db.query(`INSERT INTO content.collection (home_site, parent_id, slug, name, description_md, style, source, position, created_by, updated_by)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9) RETURNING id, slug`,
        [home, parentId, slug, name, markdown(body.descriptionMd, LIMITS.description, 'The description'), JSON.stringify(style(body.style)), src && JSON.stringify(src), position, st.user.id])
        return r
      })
      await log(st, headers, 'createCollection', `collection:${row.id}`, { site: home, name, parentId, slug })
      return { id: Number(row.id), slug: row.slug }
    }
    case 'updateCollection': {
      const c = await liveCollection(body.id)
      const st = await requireManage(headers, c.home_site)
      const sets = [], params = [], changed = {}
      const set = (col, v, key) => { params.push(v); sets.push(`${col} = $${params.length}`); changed[key] = true }
      if (body.name !== undefined) set('name', line(body.name, LIMITS.name, 'The name', true), 'name')
      if (body.descriptionMd !== undefined) set('description_md', markdown(body.descriptionMd, LIMITS.description, 'The description'), 'description')
      if (body.style !== undefined) set('style', JSON.stringify(style(body.style)), 'style')
      if (body.source !== undefined) { const src = source(body.source); set('source', src && JSON.stringify(src), 'source') }
      if (body.hidden !== undefined) { set('hidden', !!body.hidden, 'hidden'); changed.hidden = !!body.hidden }
      if (!sets.length) return { ok: true }
      params.push(st.user.id, c.id)
      await q(`UPDATE content.collection SET ${sets.join(', ')}, updated_at = now(), updated_by = $${params.length - 1} WHERE id = $${params.length}`, params)
      await log(st, headers, 'updateCollection', `collection:${c.id}`, { site: c.home_site, name: c.name, ...changed })
      return { ok: true }
    }
    case 'moveCollection': {
      // Nest inside another collection of the same subsite (parentId), or back to the top level (parentId null).
      const c = await liveCollection(body.id)
      const st = await requireManage(headers, c.home_site)
      let parentId = null
      if (body.parentId != null && body.parentId !== '') {
        const chain = await chainOf(id(body.parentId, 'collection'))
        if (chain.some((x) => x.removed_at)) throw bad('That collection is in the Trash. Restore it first.', 'IN_TRASH')
        if (chain[0].home_site !== c.home_site) throw bad('Collections can only be nested inside collections of the same subsite.')
        if (chain.some((x) => Number(x.id) === Number(c.id))) throw bad("A collection can't go inside itself or one of its own sub-collections.", 'LOOP')
        if (chain.length + 1 + (await subtreeHeight(c.id)) > LIMITS.depth) throw bad(`Collections nest at most ${LIMITS.depth} levels deep.`, 'TOO_DEEP')
        const [{ n }] = await q(`SELECT count(*)::int AS n FROM content.collection_site WHERE collection_id = $1`, [c.id])
        if (n) throw bad('This collection also shows on other subsites. Take it off those first; a nested collection shows wherever the one it is in shows.', 'HAS_SITES')
        parentId = Number(chain[0].id)
      }
      if ((c.parent_id == null ? null : Number(c.parent_id)) === parentId) return { ok: true }
      await tx(async (db) => {
        const position = await nextPosition(db, c.home_site, parentId)
        await db.query(`UPDATE content.collection SET parent_id = $1, position = $2, updated_at = now(), updated_by = $3 WHERE id = $4`, [parentId, position, st.user.id, c.id])
      })
      await log(st, headers, 'moveCollection', `collection:${c.id}`, { site: c.home_site, name: c.name, from: c.parent_id == null ? null : Number(c.parent_id), to: parentId })
      return { ok: true }
    }
    case 'resetSubCollections': {
      // "Apply to all sub-collections": every collection inside this one drops its own marker and source, so it
      // shows this collection's (and keeps following it) until someone customizes it again.
      const c = await liveCollection(body.id)
      const st = await requireManage(headers, c.home_site)
      const r = await usersPool().query(`WITH RECURSIVE t AS (
          SELECT id FROM content.collection WHERE parent_id = $1 AND removed_at IS NULL
          UNION ALL SELECT k.id FROM content.collection k JOIN t ON k.parent_id = t.id WHERE k.removed_at IS NULL)
        UPDATE content.collection SET style = '{}'::jsonb, source = NULL, updated_at = now(), updated_by = $2
        WHERE id IN (SELECT id FROM t) AND (style <> '{}'::jsonb OR source IS NOT NULL)`, [c.id, st.user.id])
      await log(st, headers, 'resetSubCollections', `collection:${c.id}`, { site: c.home_site, name: c.name, changed: r.rowCount })
      return { ok: true, changed: r.rowCount }
    }
    case 'reorderCollections': {
      // ids = every live collection directly under parentId (null = top level), in the new order.
      const home = site(body.site)
      const st = await requireManage(headers, home)
      const parentId = body.parentId == null || body.parentId === '' ? null : id(body.parentId, 'collection')
      const ids = (Array.isArray(body.ids) ? body.ids : []).map((x) => id(x, 'collection'))
      const sibs = (await q(`SELECT id FROM content.collection WHERE home_site = $1 AND parent_id IS NOT DISTINCT FROM $2 AND removed_at IS NULL`, [home, parentId])).map((r) => Number(r.id))
      if (ids.length !== sibs.length || new Set(ids).size !== ids.length || !ids.every((x) => sibs.includes(x))) throw bad('The list of collections changed. Reload and try again.', 'STALE')
      await tx(async (db) => {
        for (let i = 0; i < ids.length; i++) await db.query(`UPDATE content.collection SET position = $1 WHERE id = $2`, [i, ids[i]])
        if (parentId != null) return
        // Top level: collections that hold a place among the panel's datasets keep those places, in the new order
        // (once any has a place they all get one, so this order and the panel never disagree).
        const { rows: held } = await db.query(`SELECT position FROM content.nav_node WHERE site = $1 AND node_id = ANY($2) AND position IS NOT NULL ORDER BY position`, [home, ids.map((x) => `col-${x}`)])
        if (!held.length) return
        const { rows: [{ top }] } = await db.query(`SELECT coalesce(max(position), -1) AS top FROM content.nav_node WHERE site = $1 AND node_id NOT LIKE '%/%'`, [home])
        const slots = held.map((r) => r.position)
        while (slots.length < ids.length) slots.push(Number(top) + 1 + slots.length)
        for (let i = 0; i < ids.length; i++) {
          await db.query(`INSERT INTO content.nav_node (site, node_id, position, updated_by) VALUES ($1, $2, $3, $4)
                          ON CONFLICT (site, node_id) DO UPDATE SET position = $3, updated_at = now(), updated_by = $4`, [home, `col-${ids[i]}`, slots[i], st.user.id])
        }
      })
      await log(st, headers, 'reorderCollections', null, { site: home, parentId, ids })
      return { ok: true }
    }
    case 'removeCollection': {
      // The collection, everything nested inside it, and their entries go to the Trash together (one batch).
      const c = await liveCollection(body.id)
      const st = await requireManage(headers, c.home_site)
      const batch = randomUUID()
      const ids = [Number(c.id), ...(await descendantsOf(c.id)).filter((d) => !d.removed_at).map((d) => Number(d.id))]
      const counts = await tx(async (db) => {
        const a = await db.query(`UPDATE content.collection SET removed_at = now(), removed_by = $1, trash_batch = $2 WHERE id = ANY($3) AND removed_at IS NULL`, [st.user.id, batch, ids])
        const b = await db.query(`UPDATE content.entry SET removed_at = now(), removed_by = $1, trash_batch = $2 WHERE collection_id = ANY($3) AND removed_at IS NULL`, [st.user.id, batch, ids])
        return { collections: a.rowCount, entries: b.rowCount }
      })
      await log(st, headers, 'removeCollection', `collection:${c.id}`, { site: c.home_site, name: c.name, batch, ...counts })
      return { ok: true, batch, ...counts }
    }
    case 'attachSite': {
      // Also show a top-level collection on another subsite. The caller must run both subsites.
      const c = await liveCollection(body.id)
      const target = site(body.site)
      if (c.parent_id != null) throw bad('Only top-level collections can be shown on other subsites; nested ones show wherever their parent shows.', 'NESTED')
      if (target === c.home_site) return { ok: true }
      const st = await requireManage(headers, c.home_site)
      await requireManage(headers, target).catch((e) => { if (e instanceof RoleError && e.code === 'NO_PERMISSION') throw new CollectionError(403, `You can only show it on subsites you are a Subsite Admin of; /${target} isn't one.`, 'NO_PERMISSION'); throw e })
      const r = await usersPool().query(`INSERT INTO content.collection_site (collection_id, site, added_by) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [c.id, target, st.user.id])
      if (r.rowCount) await log(st, headers, 'attachSite', `collection:${c.id}`, { site: c.home_site, also: target })
      return { ok: true }
    }
    case 'detachSite': {
      // Either side may take it off: the home subsite's admins, or the admins of the subsite it shows on.
      const c = await liveCollection(body.id)
      const target = site(body.site)
      const home = await siteStanding(headers, c.home_site)
      const st = manages(home) ? home : await requireManage(headers, target)
      const r = await usersPool().query(`DELETE FROM content.collection_site WHERE collection_id = $1 AND site = $2`, [c.id, target])
      if (r.rowCount) await log(st, headers, 'detachSite', `collection:${c.id}`, { site: c.home_site, also: target })
      return { ok: true }
    }

    // ----- Editor grants (Subsite Admin) -----
    case 'grantEditor':
    case 'revokeEditor': {
      const home = site(body.site)
      const st = await requireManage(headers, home)
      let u
      try { u = await userByIdOrEmail(body) } catch (e) {
        // No account yet: a Subsite Admin may invite them (sign-ups stay invite-only); the Admin hears about each one.
        if (e.code !== 'NO_ACCOUNT' || action !== 'grantEditor' || body.invite !== true) throw e
        u = await inviteEditor(st, headers, home, body, origin)
      }
      let collectionId = null
      if (body.collectionId != null && body.collectionId !== '') {
        const c = await liveCollection(body.collectionId)
        if (c.home_site !== home) throw bad('That collection belongs to another subsite.', 'OTHER_SITE')
        collectionId = Number(c.id)
      }
      if (action === 'grantEditor') {
        await grantRole({ userId: u.id, site: home, role: 'editor', by: st.user.id })
        const r = await usersPool().query(`INSERT INTO content.collection_grant (site, collection_id, user_id, granted_by) VALUES ($1, $2, $3, $4)
          ON CONFLICT (user_id, site, coalesce(collection_id, 0)) WHERE revoked_at IS NULL DO NOTHING`, [home, collectionId, u.id, st.user.id])
        if (r.rowCount) await log(st, headers, 'grantEditor', u.id, { site: home, collectionId, email: u.email })
        return { ok: true, changed: r.rowCount > 0 }
      }
      const r = await usersPool().query(`UPDATE content.collection_grant SET revoked_at = now(), revoked_by = $4
        WHERE user_id = $1 AND site = $2 AND collection_id IS NOT DISTINCT FROM $3 AND revoked_at IS NULL`, [u.id, home, collectionId, st.user.id])
      const [{ n }] = await q(`SELECT count(*)::int AS n FROM content.collection_grant WHERE user_id = $1 AND site = $2 AND revoked_at IS NULL`, [u.id, home])
      if (!n) await revokeRole({ userId: u.id, site: home, role: 'editor', by: st.user.id })
      if (r.rowCount) await log(st, headers, 'revokeEditor', u.id, { site: home, collectionId, email: u.email, editorRoleEnded: !n })
      return { ok: true, changed: r.rowCount > 0 }
    }

    // ----- entries (Editor) -----
    case 'createEntry': {
      const { st, chain } = await requireEntryEdit(headers, id(body.collectionId, 'collection'))
      const vals = [chain[0].id, line(body.title, LIMITS.title, 'The title', true), coord(body.lon, 180, 'Longitude'), coord(body.lat, 90, 'Latitude'),
        markdown(body.descriptionMd, LIMITS.description, 'The description'), st.user.id, JSON.stringify(details(body.details))]
      const [e] = await q(`INSERT INTO content.entry (collection_id, title, lon, lat, description_md, created_by, updated_by, details)
        VALUES ($1, $2, $3, $4, $5, $6, $6, $7) RETURNING id, version`, vals)
      await log(st, headers, 'createEntry', `entry:${e.id}`, { site: chain[chain.length - 1].home_site, collectionId: Number(chain[0].id), title: vals[1] })
      return { id: Number(e.id), version: e.version }
    }
    case 'updateEntry': {
      const e = await liveEntry(body.id)
      const { st, chain } = await requireEntryEdit(headers, e.collection_id)
      let collectionId = Number(e.collection_id)
      if (body.collectionId != null && Number(body.collectionId) !== collectionId) {
        const to = await requireEntryEdit(headers, id(body.collectionId, 'collection'))
        if (to.chain[to.chain.length - 1].home_site !== chain[chain.length - 1].home_site) throw bad('Entries can only move between collections of the same subsite.', 'OTHER_SITE')
        collectionId = Number(to.chain[0].id)
      }
      const next = {
        title: body.title !== undefined ? line(body.title, LIMITS.title, 'The title', true) : e.title,
        lon: body.lon !== undefined ? coord(body.lon, 180, 'Longitude') : e.lon,
        lat: body.lat !== undefined ? coord(body.lat, 90, 'Latitude') : e.lat,
        descriptionMd: body.descriptionMd !== undefined ? markdown(body.descriptionMd, LIMITS.description, 'The description') : e.description_md,
        details: body.details !== undefined ? details(body.details) : (e.details || []),
      }
      const version = await tx(async (db) => {
        const r = await saveRevision(db, e.id, st.user.id, body.version)
        await db.query(`UPDATE content.entry SET collection_id = $1, title = $2, lon = $3, lat = $4, description_md = $5, details = $7 WHERE id = $6`,
          [collectionId, next.title, next.lon, next.lat, next.descriptionMd, e.id, JSON.stringify(next.details)])
        return r.version
      })
      await log(st, headers, 'updateEntry', `entry:${e.id}`, { site: chain[chain.length - 1].home_site, title: next.title, version, moved: collectionId !== Number(e.collection_id) || undefined })
      return { ok: true, version }
    }
    case 'removeEntry': {
      const e = await liveEntry(body.id)
      const { st, chain } = await requireEntryEdit(headers, e.collection_id)
      const batch = randomUUID()
      await q(`UPDATE content.entry SET removed_at = now(), removed_by = $1, trash_batch = $2 WHERE id = $3 AND removed_at IS NULL`, [st.user.id, batch, e.id])
      await log(st, headers, 'removeEntry', `entry:${e.id}`, { site: chain[chain.length - 1].home_site, title: e.title, batch })
      return { ok: true, batch }
    }

    // ----- photos (Editor; uploads go through uploadPhoto) -----
    case 'updatePhoto':
    case 'removePhoto': {
      const [p] = await q(`SELECT * FROM content.entry_photo WHERE id = $1 AND removed_at IS NULL`, [id(body.id, 'photo')])
      if (!p) throw new CollectionError(404, 'No such photo.', 'NOT_FOUND')
      const e = await liveEntry(p.entry_id)
      const { st, chain } = await requireEntryEdit(headers, e.collection_id)
      const version = await tx(async (db) => {
        const r = await saveRevision(db, e.id, st.user.id, body.version)
        if (action === 'removePhoto') {
          if (r.snap.photos.length <= 1 && !(await photoFreeOf(e.collection_id))) throw bad('Every entry needs at least one photo or video. Add another before removing this one.', 'LAST_PHOTO')
          await db.query(`UPDATE content.entry_photo SET removed_at = now(), removed_by = $1 WHERE id = $2`, [st.user.id, p.id])
        } else {
          // takenOn left out = unchanged; '' or null = unknown
          // creditHref left out = unchanged; '' or null = no link
          await db.query(`UPDATE content.entry_photo SET caption = $1, credit = $2, taken_on = CASE WHEN $5 THEN $3::date ELSE taken_on END, credit_href = $6 WHERE id = $4`,
            [body.caption !== undefined ? line(body.caption, LIMITS.caption, 'The caption') : p.caption,
              body.credit !== undefined ? line(body.credit, LIMITS.credit, 'The credit', true) : p.credit,
              body.takenOn !== undefined ? photoDay(body.takenOn) : null, p.id, body.takenOn !== undefined,
              body.creditHref !== undefined ? creditLink(body.creditHref) : p.credit_href])
        }
        return r.version
      })
      await log(st, headers, action, `entry:${e.id}`, { site: chain[chain.length - 1].home_site, title: e.title, photoId: Number(p.id), version })
      return { ok: true, version }
    }
    // A video by web address: sits in the entry's photo list (kind 'video'), so order / remove / Trash / history are the photo ones
    case 'checkVideo': {
      await requireEntryEdit(headers, id(body.collectionId, 'collection'))
      return { ok: true, video: await videoFrom(body.url) }
    }
    case 'addVideo': {
      const e = await liveEntry(body.entryId)
      const { st, chain } = await requireEntryEdit(headers, e.collection_id)
      const v = await videoFrom(body.url)
      const caption = line(body.caption, LIMITS.caption, 'The caption')
      const credit = line(body.credit, LIMITS.credit, 'The credit') || line(v.author, LIMITS.credit, 'The credit') || v.label
      const creditHref = creditLink(body.creditHref)
      const out = await tx(async (db) => {
        const r = await saveRevision(db, e.id, st.user.id, body.version)
        if (r.snap.photos.length >= LIMITS.photos) throw bad(`An entry holds at most ${LIMITS.photos} photos and videos.`, 'TOO_MANY')
        const { rows: [p] } = await db.query(`INSERT INTO content.entry_photo (entry_id, kind, url, poster, caption, credit, credit_href, position, created_by)
          VALUES ($1, 'video', $2, $3, $4, $5, $6, $7, $8) RETURNING id`, [e.id, v.url, v.poster, caption, credit, creditHref, r.snap.photos.length, st.user.id])
        return { photoId: Number(p.id), version: r.version }
      })
      await log(st, headers, 'addVideo', `entry:${e.id}`, { site: chain[chain.length - 1].home_site, title: e.title, photoId: out.photoId, url: v.url, version: out.version })
      return { ok: true, ...out, url: v.url }
    }
    case 'reorderPhotos': {
      const e = await liveEntry(body.entryId)
      const { st, chain } = await requireEntryEdit(headers, e.collection_id)
      const ids = (Array.isArray(body.ids) ? body.ids : []).map((x) => id(x, 'photo'))
      const version = await tx(async (db) => {
        const r = await saveRevision(db, e.id, st.user.id, body.version)
        const live = r.snap.photos.map((x) => x.id)
        if (ids.length !== live.length || new Set(ids).size !== ids.length || !ids.every((x) => live.includes(x))) throw bad('The photos changed. Reload and try again.', 'STALE')
        for (let i = 0; i < ids.length; i++) await db.query(`UPDATE content.entry_photo SET position = $1 WHERE id = $2`, [i, ids[i]])
        return r.version
      })
      await log(st, headers, 'reorderPhotos', `entry:${e.id}`, { site: chain[chain.length - 1].home_site, title: e.title, ids, version })
      return { ok: true, version }
    }

    // ----- Trash + history -----
    case 'restore': {
      if (body.photoId != null) {
        const [p] = await q(`SELECT * FROM content.entry_photo WHERE id = $1 AND removed_at IS NOT NULL`, [id(body.photoId, 'photo')])
        if (!p) throw new CollectionError(404, 'That photo is not in the Trash.', 'NOT_FOUND')
        const e = await liveEntry(p.entry_id)
        const { st, chain } = await requireEntryEdit(headers, e.collection_id)
        const version = await tx(async (db) => {
          const r = await saveRevision(db, e.id, st.user.id)
          if (r.snap.photos.length >= LIMITS.photos) throw bad(`An entry holds at most ${LIMITS.photos} photos.`, 'TOO_MANY')
          await db.query(`UPDATE content.entry_photo SET removed_at = NULL, removed_by = NULL, position = $1 WHERE id = $2`, [r.snap.photos.length, p.id])
          return r.version
        })
        await log(st, headers, 'restorePhoto', `entry:${e.id}`, { site: chain[chain.length - 1].home_site, title: e.title, photoId: Number(p.id), version })
        return { ok: true }
      }
      const batch = String(body.batch || '')
      if (!/^[0-9a-f-]{36}$/.test(batch)) throw bad('Unknown Trash item.')
      const colls = await q(`SELECT * FROM content.collection WHERE trash_batch = $1 AND removed_at IS NOT NULL`, [batch])
      const ents = await q(`SELECT * FROM content.entry WHERE trash_batch = $1 AND removed_at IS NOT NULL`, [batch])
      if (!colls.length && !ents.length) throw new CollectionError(404, 'That is not in the Trash (maybe someone already restored it).', 'NOT_FOUND')
      let st, home
      if (colls.length) {
        // The top of the batch must go back under a live parent.
        const inBatch = new Set(colls.map((c) => Number(c.id)))
        const top = colls.filter((c) => c.parent_id == null || !inBatch.has(Number(c.parent_id)))
        for (const t of top) if (t.parent_id != null) { const [par] = await q(`SELECT removed_at FROM content.collection WHERE id = $1`, [t.parent_id]); if (par?.removed_at) throw bad('The collection this was inside is in the Trash too. Restore that one first.', 'PARENT_IN_TRASH') }
        home = colls[0].home_site
        st = await requireManage(headers, home)
      } else {
        const r = await requireEntryEdit(headers, ents[0].collection_id).catch((e) => {
          if (e.code === 'IN_TRASH') throw bad('The collection this entry was in is in the Trash. Restore that collection first.', 'PARENT_IN_TRASH')
          throw e
        })
        st = r.st; home = r.chain[r.chain.length - 1].home_site
      }
      const counts = await tx(async (db) => {
        const a = await db.query(`UPDATE content.collection SET removed_at = NULL, removed_by = NULL, trash_batch = NULL WHERE trash_batch = $1`, [batch])
        const b = await db.query(`UPDATE content.entry SET removed_at = NULL, removed_by = NULL, trash_batch = NULL WHERE trash_batch = $1`, [batch])
        return { collections: a.rowCount, entries: b.rowCount }
      })
      await log(st, headers, 'restore', null, { site: home, batch, ...counts })
      return { ok: true, ...counts }
    }
    // ----- file import (Subsite Admin): the page reads the file (src/collections/importFile.js) and sends plain rows -----
    case 'importEntries': {
      const target = await liveCollection(body.collectionId)
      const st = await requireManage(headers, target.home_site)
      const chain = await chainOf(target.id)
      if (chain.some((c) => c.removed_at)) throw bad('That collection is in the Trash. Restore it first.', 'IN_TRASH')
      const rows = Array.isArray(body.rows) ? body.rows : []
      if (!rows.length) throw bad('Nothing to import.')
      if (rows.length > LIMITS.importRows) throw bad(`At most ${LIMITS.importRows} entries per import. Split the file.`, 'TOO_MANY')
      // Check every row before writing anything: one bad row stops the whole import, with its row number.
      const clean = rows.map((r, i) => {
        try {
          return { title: line(r.title, LIMITS.title, 'The title', true), lon: coord(r.lon, 180, 'Longitude'), lat: coord(r.lat, 90, 'Latitude'),
            descriptionMd: markdown(r.descriptionMd, LIMITS.description, 'The description'), details: details(r.details), group: line(r.group, LIMITS.name, 'The sub-collection name'), into: line(r.into, LIMITS.name, 'The collection name') }
        } catch (e) { if (e instanceof CollectionError) throw bad(`Row ${i + 1}: ${e.message}`, 'BAD_ROW'); throw e }
      })
      // Where each row lands under the target: nothing (the target itself), a sub-collection (`group`), or, when a
      // file's layers each become a collection, that collection (`into`) and optionally a sub-collection inside it.
      const levels = (r) => [r.into, r.group].filter(Boolean)
      const paths = new Map(clean.filter((r) => levels(r).length).map((r) => [levels(r).map((x) => x.toLowerCase()).join('\u0000'), levels(r)]))
      const names = new Set([...paths.values()].flatMap((l) => l.map((x, i) => l.slice(0, i + 1).join('\u0000').toLowerCase())))
      if (names.size > LIMITS.importGroups) throw bad(`That would make ${names.size} sub-collections (${LIMITS.importGroups} max). Pick a column with fewer different values.`, 'TOO_MANY_GROUPS')
      const deepest = Math.max(0, ...[...paths.values()].map((l) => l.length))
      if (deepest && chain.length + deepest > LIMITS.depth) throw bad(`Collections nest at most ${LIMITS.depth} levels deep, so this one can't hold ${deepest > 1 ? 'that many levels of ' : ''}sub-collections.`, 'TOO_DEEP')
      const batch = randomUUID(), fileName = line(body.fileName, 200, 'The file name')
      const out = await tx(async (db) => {
        const have = new Map(), made = []
        // Reuse a live sub-collection with the same name; otherwise make one (hidden, like every new collection).
        const ensure = async (parentId, name, label) => {
          const key = `${parentId}/${name.toLowerCase()}`
          if (have.has(key)) return have.get(key)
          const { rows: [old] } = await db.query(`SELECT id FROM content.collection WHERE parent_id = $1 AND removed_at IS NULL AND lower(name) = lower($2)`, [parentId, name])
          if (old) { have.set(key, Number(old.id)); return Number(old.id) }
          const base = slugify(name)
          const { rows: taken } = await db.query(`SELECT slug FROM content.collection WHERE home_site = $1 AND (slug = $2 OR slug LIKE $2 || '-%')`, [target.home_site, base])
          const t = new Set(taken.map((r) => r.slug)); let slug = base
          for (let n = 2; t.has(slug); n++) slug = `${base}-${n}`
          const position = await nextPosition(db, target.home_site, parentId)
          const { rows: [c] } = await db.query(`INSERT INTO content.collection (home_site, parent_id, slug, name, style, position, created_by, updated_by, import_batch)
            VALUES ($1, $2, $3, $4, '{}', $5, $6, $6, $7) RETURNING id`, [target.home_site, parentId, slug, name, position, st.user.id, batch])
          have.set(key, Number(c.id)); made.push(label)
          return Number(c.id)
        }
        for (const r of clean) {
          let into = Number(target.id)
          const l = levels(r)
          for (let i = 0; i < l.length; i++) into = await ensure(into, l[i], l.slice(0, i + 1).join(' › '))
          await db.query(`INSERT INTO content.entry (collection_id, title, lon, lat, description_md, details, created_by, updated_by, import_batch)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $7, $8)`, [into, r.title, r.lon, r.lat, r.descriptionMd, JSON.stringify(r.details), st.user.id, batch])
        }
        return { entries: clean.length, newCollections: made }
      })
      await log(st, headers, 'importEntries', `collection:${target.id}`, { site: target.home_site, name: target.name, file: fileName, batch, entries: out.entries, newCollections: out.newCollections })
      return { ok: true, batch, ...out }
    }
    case 'undoImport': {
      // Moves everything one import made (entries, and the sub-collections it created) to the Trash as one batch.
      const batch = String(body.batch || '')
      if (!/^[0-9a-f-]{36}$/.test(batch)) throw bad('Unknown import.')
      const [one] = await q(`SELECT c.home_site FROM content.entry e JOIN content.collection c ON c.id = e.collection_id WHERE e.import_batch = $1 LIMIT 1`, [batch])
      if (!one) throw new CollectionError(404, 'No such import.', 'NOT_FOUND')
      const st = await requireManage(headers, one.home_site)
      const counts = await tx(async (db) => {
        const a = await db.query(`UPDATE content.entry SET removed_at = now(), removed_by = $1, trash_batch = $2 WHERE import_batch = $2 AND removed_at IS NULL`, [st.user.id, batch])
        const b = await db.query(`UPDATE content.collection SET removed_at = now(), removed_by = $1, trash_batch = $2 WHERE import_batch = $2 AND removed_at IS NULL`, [st.user.id, batch])
        return { entries: a.rowCount, collections: b.rowCount }
      })
      await log(st, headers, 'undoImport', null, { site: one.home_site, batch, ...counts })
      return { ok: true, ...counts }
    }
    case 'restoreRevision': {
      const e = await liveEntry(body.entryId)
      const { st, chain } = await requireEntryEdit(headers, e.collection_id)
      const want = Number(body.version)
      const [rev] = await q(`SELECT snapshot FROM content.entry_revision WHERE entry_id = $1 AND version = $2`, [e.id, want])
      if (!rev) throw new CollectionError(404, 'No such version.', 'NOT_FOUND')
      const old = rev.snapshot
      // Its old collection, if it still exists and the caller may edit there; otherwise it stays where it is now.
      let collectionId = Number(e.collection_id)
      if (old.collectionId !== collectionId) {
        try {
          const to = await requireEntryEdit(headers, old.collectionId)
          if (to.chain[to.chain.length - 1].home_site === chain[chain.length - 1].home_site) collectionId = old.collectionId
        } catch { /* keep the current collection */ }
      }
      const version = await tx(async (db) => {
        const r = await saveRevision(db, e.id, st.user.id, body.currentVersion)
        await db.query(`UPDATE content.entry SET collection_id = $1, title = $2, lon = $3, lat = $4, description_md = $5,
          details = CASE WHEN $7::jsonb IS NULL THEN details ELSE $7::jsonb END WHERE id = $6`,
          [collectionId, old.title, old.lon, old.lat, old.descriptionMd, e.id, old.details ? JSON.stringify(old.details) : null])
        if (old.photos?.length) {
          const keep = new Map(old.photos.map((p) => [p.id, p]))
          const { rows: all } = await db.query(`SELECT id, removed_at FROM content.entry_photo WHERE entry_id = $1`, [e.id])
          for (const p of all) {
            const k = keep.get(Number(p.id))
            if (k) await db.query(`UPDATE content.entry_photo SET removed_at = NULL, removed_by = NULL, caption = $1, credit = $2, position = $3,
              taken_on = CASE WHEN $5 THEN $6::date ELSE taken_on END, credit_href = CASE WHEN $7 THEN $8 ELSE credit_href END WHERE id = $4`,
              [k.caption, k.credit, k.position, p.id, 'takenOn' in k, k.takenOn ?? null, 'creditHref' in k, k.creditHref ?? null])
            else if (!p.removed_at) await db.query(`UPDATE content.entry_photo SET removed_at = now(), removed_by = $1 WHERE id = $2`, [st.user.id, p.id])
          }
        }
        return r.version
      })
      await log(st, headers, 'restoreRevision', `entry:${e.id}`, { site: chain[chain.length - 1].home_site, title: old.title, from: want, version })
      return { ok: true, version }
    }
    default:
      throw bad('Unknown action.', 'UNKNOWN_ACTION')
  }
}

/** A pasted video link, checked (./webVideo.js) → { provider, url, label, poster, author, title }. */
async function videoFrom(url) {
  try { return await lookupVideo(url) } catch (e) {
    if (e instanceof VideoUrlError) throw bad(e.message, 'VIDEO_URL')
    throw e
  }
}

/**
 * A photo from a public web address, for the entry editor (body: { collectionId, url }). Editors of that collection
 * only. Returns { buf, type, host }: the page prepares it like a chosen file and uploads it through uploadPhoto.
 */
export async function fetchWebPhoto(headers, body) {
  await requireEntryEdit(headers, body?.collectionId)
  try { return await fetchPublicPhoto(body?.url) } catch (e) {
    if (e instanceof WebPhotoError) throw bad(e.message, 'WEB_PHOTO')
    throw e
  }
}

/**
 * Add a photo to an entry. The body is the photo (≤ 4 MB, WebP or JPEG, resized and re-encoded in the browser, which
 * strips EXIF/GPS); the rest comes in the query: entry, caption (optional), credit (defaults to the uploader's name), creditHref (the credit's source link; optional),
 * takenOn (YYYY-MM-DD, read by the page from the original's camera data before re-encoding; optional),
 * width, height, version (optional, the entry version the page has).
 */
export async function uploadPhoto(headers, params, buf) {
  const e = await liveEntry(params.get('entry'))
  const { st, chain } = await requireEntryEdit(headers, e.collection_id)
  if (!buf?.length) throw bad('No photo arrived. Please try again.')
  if (buf.length > LIMITS.photoBytes) throw bad('Photos must be under 4 MB.')
  const [ext, contentType] = checkPhoto(buf)
  const caption = line(params.get('caption'), LIMITS.caption, 'The caption')
  const credit = line(params.get('credit'), LIMITS.credit, 'The credit') || line(st.user.name, LIMITS.credit, 'The credit') || 'EarthAtlas contributor'
  const creditHref = creditLink(params.get('creditHref'))
  const takenOn = photoDay(params.get('takenOn'))
  const dim = (k) => { const n = Number(params.get(k)); return Number.isInteger(n) && n > 0 && n < 20000 ? n : null }
  const [{ n }] = await q(`SELECT count(*)::int AS n FROM content.entry_photo WHERE entry_id = $1 AND removed_at IS NULL`, [e.id])
  if (n >= LIMITS.photos) throw bad(`An entry holds at most ${LIMITS.photos} photos.`, 'TOO_MANY')
  // Catch a stale page before the upload, so a refused save doesn't leave a stray file on Blob.
  if (params.get('version') && Number(params.get('version')) !== e.version) throw new CollectionError(409, 'Someone else changed this entry since you opened it. Reload to see their changes.', 'STALE')
  const blob = await put(`${BLOB_PREFIX}/${e.collection_id}/${e.id}/${randomUUID()}.${ext}`, buf,
    { access: 'public', addRandomSuffix: false, contentType, cacheControlMaxAge: 31536000 })
  const out = await tx(async (db) => {
    const r = await saveRevision(db, e.id, st.user.id, params.get('version') || null)
    if (r.snap.photos.length >= LIMITS.photos) throw bad(`An entry holds at most ${LIMITS.photos} photos.`, 'TOO_MANY')
    const { rows: [p] } = await db.query(`INSERT INTO content.entry_photo (entry_id, url, width, height, caption, credit, credit_href, taken_on, position, created_by)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`, [e.id, blob.url, dim('width'), dim('height'), caption, credit, creditHref, takenOn, r.snap.photos.length, st.user.id])
    return { photoId: Number(p.id), version: r.version }
  })
  await log(st, headers, 'addPhoto', `entry:${e.id}`, { site: chain[chain.length - 1].home_site, title: e.title, photoId: out.photoId, url: blob.url, version: out.version })
  return { ok: true, ...out, url: blob.url }
}
