/**
 * Read a pasted video link (collections: a video on an entry, added by web address).
 * Used on the server to check and store it (lib/content/collections.js addVideo) and in the browser to refuse a bad
 * link at once (src/collections/EntryEditor.jsx) and to draw the player (src/friends/popupCard.js).
 * Pure: no network, no DOM, no Node modules.
 *
 * Accepted, and nothing else:
 *   YouTube   youtube.com/watch?v=…, youtu.be/…, /shorts/…, /live/…, /embed/…
 *   Vimeo     vimeo.com/<number>[/<hash>], player.vimeo.com/video/<number>
 *   A file    any https address whose path ends in .mp4 or .webm
 *
 * The stored form is the canonical page address (`url`). The player address (`embed`) is always built here from the
 * host's name and the checked id, never taken from what was pasted.
 */

export class VideoUrlError extends Error {}
const no = (msg) => new VideoUrlError(msg)

export const VIDEO_HELP = 'Paste a YouTube or Vimeo link, or the address of a video file ending in .mp4 or .webm.'

const YT_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com', 'www.youtube-nocookie.com'])
const VIMEO_HOSTS = new Set(['vimeo.com', 'www.vimeo.com', 'player.vimeo.com'])
const YT_ID = /^[A-Za-z0-9_-]{11}$/

/** "90", "90s", "1m30s", "1h2m3s" → seconds (0 when unreadable). */
function seconds(v) {
  if (!v) return 0
  if (/^\d+$/.test(v)) return Math.min(+v, 86400)
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(v)
  return m && (m[1] || m[2] || m[3]) ? Math.min((+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0), 86400) : 0
}

/**
 * → { provider: 'youtube' | 'vimeo' | 'file', id, url, embed, host, label, start }
 *   url    canonical address to store and to link to as the source
 *   embed  what the player loads once the visitor presses play (an iframe address; for a file, the file itself)
 *   label  where it is hosted, for the source link ("YouTube", "Vimeo", or the file's website)
 * Throws VideoUrlError with a message for the editor.
 */
export function parseVideoUrl(raw) {
  const s = String(raw ?? '').trim()
  if (!s) throw no(VIDEO_HELP)
  if (s.length > 2000) throw no('That web address is too long.')
  let u
  try { u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`) } catch { throw no(`That doesn’t look like a web address. ${VIDEO_HELP}`) }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw no('The address should start with https://')
  if (u.username || u.password || u.port) throw no('That kind of web address can’t be used here.')
  const host = u.hostname.toLowerCase()
  const parts = u.pathname.split('/').filter(Boolean)

  if (host === 'youtu.be' || YT_HOSTS.has(host)) {
    let id = null
    if (host === 'youtu.be') id = parts[0]
    else if (parts[0] === 'watch') id = u.searchParams.get('v')
    else if (['shorts', 'embed', 'live', 'v'].includes(parts[0])) id = parts[1]
    if (!id || !YT_ID.test(id)) throw no('That YouTube link doesn’t point to one video. Open the video, then copy its link (Share → Copy link).')
    const start = seconds(u.searchParams.get('t') || u.searchParams.get('start'))
    return {
      provider: 'youtube', id, host: 'youtube.com', label: 'YouTube', start,
      url: `https://www.youtube.com/watch?v=${id}${start ? `&t=${start}s` : ''}`,
      embed: `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&playsinline=1${start ? `&start=${start}` : ''}`,
    }
  }

  if (VIMEO_HOSTS.has(host)) {
    // vimeo.com/123, vimeo.com/123/abcdef (unlisted), vimeo.com/channels/x/123, vimeo.com/groups/x/videos/123, player.vimeo.com/video/123?h=abcdef
    const at = parts.findIndex((p) => /^\d{5,12}$/.test(p))
    const lead = parts.slice(0, at).join('/')
    const okLead = at === 0 || (host === 'player.vimeo.com' ? lead === 'video' : /^(channels\/[\w-]+|groups\/[\w-]+\/videos|album\/\d+\/video|showcase\/\d+\/video)$/.test(lead))
    if (at < 0 || !okLead) throw no('That Vimeo link doesn’t point to one video. Open the video, then copy its link.')
    const id = parts[at]
    const h = [parts[at + 1], u.searchParams.get('h')].find((x) => x && /^[0-9a-f]{6,16}$/i.test(x)) || ''
    return {
      provider: 'vimeo', id: h ? `${id}/${h}` : id, host: 'vimeo.com', label: 'Vimeo', start: 0,
      url: `https://vimeo.com/${id}${h ? `/${h}` : ''}`,
      embed: `https://player.vimeo.com/video/${id}?autoplay=1&dnt=1${h ? `&h=${h}` : ''}`,
    }
  }

  const ext = /\.(mp4|webm)$/i.exec(u.pathname)?.[1].toLowerCase()
  if (ext) {
    if (u.protocol !== 'https:') throw no('A video file’s address must start with https://')
    if (!host.includes('.') || /^[\d.]+$/.test(host) || host.startsWith('[')) throw no('That address isn’t on the public web.')
    u.hash = ''
    return { provider: 'file', id: ext, host, label: host.replace(/^www\./, ''), start: 0, url: u.href, embed: u.href }
  }

  throw no(`Videos can’t be added from “${host.replace(/^www\./, '')}”. ${VIDEO_HELP}`)
}

/** As parseVideoUrl, or null. For reading a stored address at draw time. */
export function readVideoUrl(raw) {
  try { return parseVideoUrl(raw) } catch { return null }
}
