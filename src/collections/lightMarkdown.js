/**
 * "Light formatting" for collection descriptions (docs/COLLECTIONS_PLAN.md §3): a tiny Markdown subset rendered by
 * our own whitelist — everything is HTML-escaped first, so nothing typed can become markup beyond what's below.
 *
 *   **bold**   *italic* or _italic_   [link text](https://…)   bare https://… links
 *   lines starting "- " or "* " → a bulleted list      a blank line → a new paragraph
 *
 * Links: http(s) only, open in a new tab, rel="nofollow noopener noreferrer". Returns an HTML string.
 */
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
const A = (href, text) => `<a href="${href}" target="_blank" rel="nofollow noopener noreferrer">${text}</a>`

function inline(text) {
  // Escape, then pull links out first so their URLs aren't touched by the emphasis rules.
  const links = []
  const keep = (html) => `\u0000${links.push(html) - 1}\u0000`
  let s = esc(text)
  s = s.replace(/\[([^\]\n]{1,200})\]\((https?:\/\/[^\s)]{1,500})\)/g, (_, t, u) => keep(A(u, t)))
  s = s.replace(/(^|[\s(])(https?:\/\/[^\s<]+[^\s<.,;:!?)\]])/g, (_, pre, u) => pre + keep(A(u, u)))
  s = s.replace(/\*\*(?=\S)([^*\n]+?)\*\*/g, '<strong>$1</strong>')
  s = s.replace(/(^|[^*\w])\*(?=\S)([^*\n]+?)\*(?!\w)/g, '$1<em>$2</em>')
  s = s.replace(/(^|[^_\w])_(?=\S)([^_\n]+?)_(?!\w)/g, '$1<em>$2</em>')
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => links[+i])
}

export function renderLightMarkdown(md) {
  if (!md) return ''
  const out = []
  for (const block of String(md).replace(/\r\n?/g, '\n').trim().split(/\n{2,}/)) {
    const lines = block.split('\n')
    if (lines.every((l) => /^\s*[-*]\s+/.test(l))) {
      out.push(`<ul>${lines.map((l) => `<li>${inline(l.replace(/^\s*[-*]\s+/, ''))}</li>`).join('')}</ul>`)
    } else {
      out.push(`<p>${lines.map(inline).join('<br>')}</p>`)
    }
  }
  return out.join('')
}

/** The same text with formatting dropped (hover tips, link previews). */
export const plainText = (md) => String(md || '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_]{1,2}([^*_]+)[*_]{1,2}/g, '$1').replace(/^\s*[-*]\s+/gm, '• ')
