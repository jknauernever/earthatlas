/**
 * 360° films in the Immersive Shoreline View.
 *
 * A film site is any collection entry (docs/COLLECTIONS_PLAN.md) whose description or detail lines link to a YouTube
 * video: no special collection, no list in code. Editors add a film by adding its link to an entry, and a new site by
 * adding an entry. In the view each site is a glass dome floating on the water where the film was shot; a click dives
 * under and plays it (FilmDive.jsx). First data: Friends of the San Juans' underwater 360° films
 * (docs/shoreline/friends-360-film-sites.geojson).
 */
import { collectionShowing } from '../../collections/collections.js'
import { loadManifest, loadTours, toursIn, toLocal, tileUrl } from './earthviews.js'

export const FILM_REACH = 1500   // meters: how far off a film site's dome shows, and how far a photo may be to arrive at

const YT = /(?:youtube\.com\/(?:watch\?(?:[^\s)]*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/
const LINK = /\[([^\]\n]{1,200})\]\((https?:\/\/[^\s)]{1,500})\)|(https?:\/\/[^\s<)\]]+)/g

/** The films an entry links to, in the order written: [{ id, title, url }]. A bare link takes the entry's title. */
export function filmsOf(entry) {
  const out = [], seen = new Set()
  const scan = (text, fallback) => {
    for (const m of String(text || '').matchAll(LINK)) {
      const url = m[2] || m[3], id = url.match(YT)?.[1]
      if (!id || seen.has(id)) continue
      seen.add(id)
      out.push({ id, title: (m[1] || fallback || entry.title).trim(), url: `https://www.youtube.com/watch?v=${id}` })
    }
  }
  scan(entry.descriptionMd)
  for (const d of entry.details || []) scan(d.value, d.label)
  return out
}

/** Every showing entry with at least one film: [{ id, title, lng, lat, color, films, credit, friends }]. */
export function filmSites(tree, off = new Set()) {
  const out = []
  for (const c of tree?.byId?.values() || []) {
    if (!collectionShowing(tree, c.id, off)) continue
    for (const e of c.entries) {
      const films = filmsOf(e)
      if (films.length) out.push({ id: e.id, title: e.title, lng: e.lon, lat: e.lat, color: c.pin?.color || '#a855f7', films, collection: c.name, credit: c.credit || null, friends: c.credit?.logo === 'friends' })
    }
  }
  return out
}

// enablejsapi: the page may ask the player where it is looking and turn it (FilmDive.jsx's look buttons)
/**
 * The shoreline photo to arrive at for a film site: one standing back about 70 m (the dome sits in the middle distance),
 * of the newest survey year, with a measured heading when there is one. null when no photo is within FILM_REACH.
 * Returns { scene, bearing } where bearing is the compass direction from the photo to the site.
 */
export async function sceneNear(site) {
  const m = await loadManifest()
  const dy = FILM_REACH / 110574, dx = FILM_REACH / (111320 * Math.cos(site.lat * Math.PI / 180))
  const scenes = await loadTours(toursIn(m, [site.lng - dx, site.lat - dy, site.lng + dx, site.lat + dy], 6).map((t) => t.no))
  const near = scenes.map((s) => ({ s, d: Math.hypot(...toLocal(s, site.lng, site.lat)) })).filter((c) => c.d <= FILM_REACH)
  if (!near.length) return null
  const newest = near.reduce((y, c) => Math.max(y, c.s.year), 0)
  const cost = (c) => Math.abs(c.d - 70) + (c.s.sunHeading == null ? 60 : 0) + (newest - c.s.year) * 25
  const best = near.reduce((a, b) => (cost(b) < cost(a) ? b : a))
  const [e, n] = toLocal(best.s, site.lng, site.lat)
  return { scene: best.s, bearing: ((Math.atan2(e, n) * 180 / Math.PI) + 360) % 360 }
}
/** Start loading a photo's first-level tiles (the four side faces), so it is there when the view opens. */
export function preloadScene(scene) {
  for (const face of ['f', 'r', 'b', 'l']) for (let row = 1; row <= 2; row++) for (let col = 1; col <= 2; col++) { const im = new Image(); im.src = tileUrl(scene, face, 'l2', row, col) }
}

export const EMBED_ORIGIN = 'https://www.youtube-nocookie.com'
export const embedUrl = (id) => `${EMBED_ORIGIN}/embed/${id}?autoplay=1&rel=0&playsinline=1&enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}`
