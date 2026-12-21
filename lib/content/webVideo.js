/**
 * Check a video link an editor pasted (lib/content/collections.js checkVideo / addVideo → src/collections/EntryEditor.jsx).
 * The link itself is read by ./videoUrl.js (allowlist of hosts). For YouTube and Vimeo this then asks the host's own
 * public lookup (oEmbed) whether the video exists and may be shown on other sites, and takes its still image and the
 * name of whoever posted it. Only those two fixed addresses are ever called; a video file's address is not fetched.
 *
 * → { provider, url, label, poster, author, title }
 * Throws VideoUrlError with a message for the editor.
 */
import { parseVideoUrl, VideoUrlError } from './videoUrl.js'

export { VideoUrlError }
const TIMEOUT_MS = 8000
const text = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '')

/** A still image is kept only from the host's own image servers. */
function posterFrom(provider, id, thumb) {
  if (provider === 'youtube') return `https://i.ytimg.com/vi/${id}/hqdefault.jpg`
  try {
    const u = new URL(thumb)
    if (u.protocol === 'https:' && u.hostname === 'i.vimeocdn.com' && !u.username && !u.port) return u.href
  } catch { /* no still image */ }
  return null
}

export async function lookupVideo(raw) {
  const v = parseVideoUrl(raw)
  const out = { provider: v.provider, url: v.url, label: v.label, poster: null, author: '', title: '' }
  if (v.provider === 'file') return out
  const api = v.provider === 'youtube'
    ? `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(v.url)}`
    : `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(v.url)}`
  let r
  try { r = await fetch(api, { signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'error', headers: { accept: 'application/json' } }) } catch {
    // The host didn't answer: the link itself is well-formed, so keep it (YouTube's still image needs no lookup)
    out.poster = posterFrom(v.provider, v.id, null)
    return out
  }
  if (r.status === 404 || r.status === 400) throw new VideoUrlError(`No video at that address (${v.label} says it’s not there).`)
  if (r.status === 401 || r.status === 403) throw new VideoUrlError(`${v.label} won’t let that video play on other websites (it is private, or its owner turned embedding off).`)
  const j = r.ok ? await r.json().catch(() => null) : null
  out.poster = posterFrom(v.provider, v.id, j?.thumbnail_url)
  out.author = text(j?.author_name, 120)
  out.title = text(j?.title, 300)
  return out
}
