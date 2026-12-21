/**
 * The popup card for Friends of the San Juans layers (/shoreline, /permits), in EarthAtlas's own popup frame (the white
 * card in src/index.css, Mapbox's own ×). It replaces Salish Sea Explorer's cream `.ssx` frame (Josh 2026-11-02,
 * docs/SHORELINE_PORT_PLAN.md decision 4) and keeps every one of its slots, so the content is SSE's unchanged:
 *
 *   photo album (‹ › when more than one; a slide may be a video, played in place: see "videos" below) · layer eyebrow (swatch in the layer's map color) · title · subtitle · chips ·
 *   key numbers · lead (custom HTML) · "why it matters" (Friends' words, cited) · "what you can do" (with its button) ·
 *   body (related Friends articles) · all-details table · footer: source credit, Friends logo, buttons
 *
 * Styles: ./popupCard.css (global, because popup HTML is a string). Markup only; installPopupCardHandlers() wires the
 * album, the details toggle and image fallbacks through one document-level listener.
 */
import './popupCard.css'

import { FRIENDS_LOGO, FRIENDS_LOGO_ATTRS } from './logo.js'
import { readVideoUrl } from '../../lib/content/videoUrl.js'
export const FRIENDS_LOGO_SRC = FRIENDS_LOGO   // the one Friends credit logo (./logo.js)
export const FRIENDS_SITE = 'https://sanjuans.org/our-work/shoreline-science-and-mapping/'

export function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}
// Escape text, then turn bare URLs into links that open in a new tab
export function linkifyText(value) {
  return escapeHtml(value).replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)\]])/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>')
}

/** A small swatch: 'line' | 'fill' | 'point' (a dot), in the layer's color; or `icon` (an image URL) for a pin layer. */
export function swatchHtml(kind, accent, fill, icon) {
  if (icon) return `<img class="fp-sw-icon" src="${escapeHtml(icon)}" alt="">`
  if (kind === 'fill') return `<span class="fp-sw fp-sw-fill" style="background:${escapeHtml(fill ?? accent)};box-shadow:inset 0 0 0 1.5px ${escapeHtml(accent)}"></span>`
  if (kind === 'point') return `<span class="fp-sw fp-sw-pt" style="background:${escapeHtml(accent)}"></span>`
  return `<span class="fp-sw fp-sw-line" style="background:${escapeHtml(accent)}"></span>`
}

// ---------- credit tag ----------
// Who a photo or video is credited to, as a small dark tag on the picture: "Photo: Name" / "Video: Name" (the wording
// of the /ships photo credits), a link that opens the source in a new tab when the credit has an http(s) address.
// One tag for every card and for the large viewer; nothing is drawn when there is no credit. Text only, escaped.
const webHref = (v) => (/^https?:\/\/\S+$/i.test(String(v ?? '').trim()) ? String(v).trim() : '')
export function creditTagHtml(p) {
  const name = String(p?.credit ?? '').trim()
  if (!name) return ''
  const label = `${p.video ? 'Video' : 'Photo'}: ${name}`, href = webHref(p.creditHref)
  return href
    ? `<a class="fp-credit" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(`Open the source of this ${p.video ? 'video' : 'photo'}`)}">${escapeHtml(label)} &#8599;</a>`
    : `<span class="fp-credit">${escapeHtml(label)}</span>`
}

function photoHtml(photos) {
  const slides = photos.map((p, i) => {
    // note: an extra quiet line, e.g. "Photo taken Nov 3, 2026" (collections)
    const tag = creditTagHtml(p)
    const cap = p.caption || tag || p.note
      ? `<div class="fp-cap">${p.caption ? `<span class="fp-cap-text">${escapeHtml(p.caption)}</span>` : ''}${tag}${p.note ? `<span class="fp-cap-note">${escapeHtml(p.note)}</span>` : ''}</div>` : ''
    if (p.video) return `<div class="fp-slide fp-vslide"${i === 0 ? '' : ' hidden'}>${videoTileHtml(p)}${cap}</div>`
    return `<div class="fp-slide"${i === 0 ? '' : ' hidden'}><img src="${escapeHtml(p.url)}" alt=""${i < 2 ? '' : ' loading="lazy"'} data-fp-view tabindex="0" role="button" aria-label="${escapeHtml(`View ${p.caption ? `“${p.caption}”` : 'this photo'} larger`)}" title="View larger" data-fp-onerror="${i === 0 ? 'hide-photo' : 'remove-slide'}">${cap}</div>`
  }).join('')
  const album = photos.length > 1
    ? `<button type="button" class="fp-arrow fp-prev" data-fp-album="prev" aria-label="Previous photo">&#8249;</button>
       <button type="button" class="fp-arrow fp-next" data-fp-album="next" aria-label="Next photo">&#8250;</button>
       <span class="fp-count"><b>1</b> / ${photos.length}</span>` : ''
  return `<div class="fp-photo" data-popup-photo>${slides}${album}</div>`
}

// ---------- videos ----------
// A photo entry with `video: true` is a video by web address (collections; lib/content/videoUrl.js reads the address
// and allows YouTube, Vimeo, and .mp4 / .webm files only). The card draws a still image (or a plain dark tile) with
// a play button, and nothing else: the player is only made when the visitor presses play, in the same frame, built
// here as DOM elements from the checked address (never from pasted HTML). The caption and source link then sit on a
// line under the frame (with the album's ‹ › beside them), clear of the player's own controls. Stepping to another slide, or opening the large viewer,
// stops it. The large viewer shows videos the same way.
function videoTileHtml(p) {
  const what = p.caption ? `“${p.caption}”` : 'video'
  return `<button type="button" class="fp-vplay" data-fp-video="${escapeHtml(p.url)}" aria-label="${escapeHtml(`Play ${what}`)}" title="Play video">${
    p.poster ? `<img class="fp-vposter" src="${escapeHtml(p.poster)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-fp-onerror="remove">` : ''}<span class="fp-vbtn" aria-hidden="true"></span></button>`
}
/** Swap a play tile for its player. The address is read again here, so only an allowlisted player can be made. */
function playVideo(btn) {
  const v = readVideoUrl(btn.getAttribute('data-fp-video'))
  if (!v) return
  const slide = btn.parentElement
  let el
  if (v.provider === 'file') {
    el = document.createElement('video')
    el.controls = true; el.autoplay = true; el.playsInline = true; el.preload = 'auto'
    el.addEventListener('error', () => {
      const note = document.createElement('div')
      note.className = 'fp-vfail'
      note.append('This video couldn’t be played here. ')
      const a = document.createElement('a')
      a.href = v.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = `Open it at ${v.label} ↗`
      note.append(a)
      el.replaceWith(note)
    })
    el.src = v.embed
  } else {
    el = document.createElement('iframe')
    el.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen'
    el.allowFullscreen = true
    el.referrerPolicy = 'strict-origin-when-cross-origin'
    el.title = btn.getAttribute('aria-label')?.replace(/^Play /, '') || 'Video'
    el.src = v.embed
  }
  el.classList.add('fp-vframe')
  btn.hidden = true
  slide.insertBefore(el, btn)
  slide.classList.add('fp-playing')
  // In a card, the caption (with the source link) moves under the frame while the video plays
  const photo = slide.closest('.fp-photo'), cap = slide.querySelector('.fp-cap')
  if (photo) {
    photo.classList.add('fp-has-playing')
    const under = document.createElement('div')
    under.className = 'fp-vcap'
    under.innerHTML = `<div class="fp-vcap-text">${cap ? cap.innerHTML : ''}</div>`   // already-escaped caption markup from the card
    // the album's arrows would sit on the player's controls: while it plays they are on this line instead
    const count = photo.querySelector('.fp-count')
    if (count) {
      under.insertAdjacentHTML('beforeend', `<span class="fp-vnav"><button type="button" data-fp-album="prev" aria-label="Previous photo">&#8249;</button><span>${count.innerHTML}</span><button type="button" data-fp-album="next" aria-label="Next photo">&#8250;</button></span>`)
    }
    photo.after(under)
  }
  el.focus?.({ preventScroll: true })
}
/** Stop any video playing inside `root` (a card's album, or the large viewer) and put its play tile back. */
function stopVideos(root) {
  if (!root) return
  root.querySelectorAll('.fp-playing').forEach((slide) => {
    slide.querySelectorAll('.fp-vframe, .fp-vfail').forEach((x) => x.remove())
    slide.classList.remove('fp-playing')
    const btn = slide.querySelector('.fp-vplay'); if (btn) btn.hidden = false
  })
  if (root.classList?.contains('fp-photo')) {
    root.classList.remove('fp-has-playing')
    if (root.nextElementSibling?.classList.contains('fp-vcap')) root.nextElementSibling.remove()
  }
}

function blockHtml(cls, b) {
  const btn = b.button ? `<a class="fp-btn" href="${escapeHtml(b.button.href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(b.button.label)}</a>` : ''
  const cite = b.source ? `<div class="fp-cite">&mdash; <a href="${escapeHtml(b.source.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(b.source.credit)}</a></div>` : ''
  return `<div class="fp-block ${cls}"><div class="fp-k">${escapeHtml(b.kicker)}</div><div class="fp-text">${b.html}</div>${cite}${btn}</div>`
}

/**
 * o: { accent, layerName, swatch ('line'|'fill'|'point'), swatchColor, swatchIcon, title, subtitle,
 *      photos [{url, caption, credit, creditHref (the credit shows as a tag on the picture: creditTagHtml), note, video (true: url is a video address), poster}], stats [{value, unit, label}], chips [{label, tone: 'warn'|'teal'|'on'}], lead (trusted),
 *      story / action {kicker, html (trusted), button {label, href}, source {credit, url}}, body (trusted),
 *      fields [{label, value}], detailsOpen, detailsExpanded (keep the "All details" toggle but start it open), source {credit, url}, friends (bool: show the Friends logo), footNote (trusted HTML, small line under the source), footerButtons }
 */
export function buildPopupCard(o) {
  const photos = o.photos?.filter((p) => !!p?.url) ?? []
  const stats = o.stats?.filter((s) => s.value) ?? []
  const chips = o.chips ?? []
  const fields = o.fields ?? []
  const toggle = !o.detailsOpen && fields.length > 6
  const expanded = toggle && !!o.detailsExpanded
  const statsHtml = stats.length
    ? `<div class="fp-stats">${stats.map((s) => `<div class="fp-stat"><div class="fp-v${s.value.length > 7 ? ' fp-v-text' : ''}">${escapeHtml(s.value)}${s.unit ? `<small>${escapeHtml(s.unit)}</small>` : ''}</div><div class="fp-l">${escapeHtml(s.label)}</div></div>`).join('')}</div>` : ''
  const chipsHtml = chips.length
    ? `<div class="fp-chips">${chips.map((c) => `<span class="fp-chip${c.tone && c.tone !== 'default' ? ` fp-chip-${c.tone}` : ''}">${escapeHtml(c.label)}</span>`).join('')}</div>` : ''
  const table = fields.length
    ? `<table class="fp-table"${toggle && !expanded ? ' hidden' : ''}>${fields.map((f) => `<tr><td>${escapeHtml(f.label)}</td><td>${linkifyText(f.value)}</td></tr>`).join('')}</table>` : ''
  const details = fields.length
    ? `<div class="fp-details">${toggle ? `<button type="button" class="fp-tg${expanded ? ' open' : ''}" data-fp-details aria-expanded="${expanded}"><span>All details</span><span>${fields.length} fields <i class="fp-caret"></i></span></button>` : '<div class="fp-k">Details</div>'}${table}</div>` : ''
  const src = o.source?.credit || o.source?.url
    ? `<div class="fp-src">Source: ${o.source.url ? `<a href="${escapeHtml(o.source.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(o.source.credit || 'View the dataset')} &#8599;</a>` : escapeHtml(o.source.credit)}</div>` : '<div class="fp-src"></div>'
  // Friends data always carries the Friends logo
  const logo = o.friends ? `<a class="fp-friends" href="${FRIENDS_SITE}" target="_blank" rel="noopener noreferrer"><img ${FRIENDS_LOGO_ATTRS} alt="Friends of the San Juans"></a>` : ''
  const btns = o.footerButtons?.length
    ? `<div class="fp-foot-btns">${o.footerButtons.map((b) => `<a class="fp-btn fp-btn-quiet" href="${escapeHtml(b.href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(b.label)}</a>`).join('')}</div>` : ''
  return `<div class="fp" style="--accent:${escapeHtml(o.accent || '#0e7490')}">
    ${photos.length ? photoHtml(photos) : ''}
    <div class="fp-body">
      <div class="fp-layer">${swatchHtml(o.swatch, o.accent, o.swatchColor, o.swatchIcon)}<span>${escapeHtml(o.layerName)}</span></div>
      <div class="fp-title">${escapeHtml(o.title)}</div>
      ${o.subtitle ? `<div class="fp-sub">${escapeHtml(o.subtitle)}</div>` : ''}
      ${chipsHtml}${statsHtml}
      ${o.lead ? `<div class="fp-lead">${o.lead}</div>` : ''}
      ${o.story ? blockHtml('fp-story', o.story) : ''}
      ${o.action ? blockHtml('fp-act', o.action) : ''}
      ${o.body ?? ''}
      ${details}
      <div class="fp-foot">${src}${logo}</div>
      ${o.footNote ? `<div class="fp-footnote">${o.footNote}</div>` : ''}
      ${btns}
    </div>
  </div>`
}

/**
 * "What's here": several things under one click. rows: [{ swatch (trusted HTML), layerName, title, titleHtml? }];
 * each row is a button with data-fp-pick="<index>" (the host opens rows[index]).
 */
export function buildChooserCard(rows) {
  const body = `<div class="fp-picks">${rows.map((r, i) => `
    <button type="button" class="fp-pick" data-fp-pick="${i}">
      <span class="fp-pick-sw">${r.swatch}</span>
      <span class="fp-pick-body"><span class="fp-pick-layer">${escapeHtml(r.layerName)}</span><span class="fp-pick-title">${r.titleHtml ?? escapeHtml(r.title)}</span></span>
      <span class="fp-pick-go">&#8250;</span>
    </button>`).join('')}</div>`
  return `<div class="fp fp-chooser"><div class="fp-body">
    <div class="fp-layer"><span>What’s here</span></div>
    <div class="fp-title">${rows.length} things at this spot</div>
    <div class="fp-sub">Choose one to open</div>
    ${body}
  </div></div>`
}

// ---------- large photo viewer ----------
// Clicking a card's photo (or Enter / Space on it) opens the card's photos large, over the page: arrows and ← → step
// through them, swiping works on touch screens, and ✕, Esc or a click outside the photo closes it. Closing leaves
// the card's own album on the photo last viewed and hands the keyboard back to it. One viewer at a time.
let viewer = null
function openPhotoViewer(photo, startImg) {
  closePhotoViewer()
  stopVideos(photo)
  const slides = Array.from(photo.querySelectorAll('.fp-slide')).filter((s) => s.querySelector('img[data-fp-view], .fp-vplay'))
  if (!slides.length) return
  const items = slides.map((s) => {
    const im = s.querySelector('img[data-fp-view]'), vid = s.querySelector('.fp-vplay')
    // A photo's credit tag sits on the large photo itself; a video's stays in the line under its frame, clear of the player
    const capEl = s.querySelector('.fp-cap')?.cloneNode(true), tagEl = im ? capEl?.querySelector('.fp-credit') : null
    tagEl?.remove()
    return { slide: s, url: im ? im.currentSrc || im.src : '', video: vid ? vid.outerHTML : '', cap: capEl?.innerHTML || '', tag: tagEl?.outerHTML || '' }
  })
  let at = Math.max(0, slides.indexOf(startImg.closest('.fp-slide')))
  const many = items.length > 1
  const el = document.createElement('div')
  el.className = 'fp-viewer'
  el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', many ? `Photos and videos (${items.length})` : 'Photo')
  el.innerHTML = `<button type="button" class="fp-viewer-x" data-fp-viewer="close" aria-label="Close photos" title="Close (Esc)">&#10005;</button>
    ${many ? `<button type="button" class="fp-viewer-arrow fp-viewer-prev" data-fp-viewer="prev" aria-label="Previous photo">&#8249;</button>
    <button type="button" class="fp-viewer-arrow fp-viewer-next" data-fp-viewer="next" aria-label="Next photo">&#8250;</button>` : ''}
    <figure class="fp-viewer-fig"><div class="fp-viewer-media"><img class="fp-viewer-img" alt=""><div class="fp-viewer-tag" hidden></div></div><div class="fp-viewer-video" hidden></div><figcaption class="fp-viewer-cap"></figcaption></figure>
    ${many ? '<div class="fp-viewer-count" aria-live="polite"></div>' : ''}`
  const img = el.querySelector('.fp-viewer-img'), vid = el.querySelector('.fp-viewer-video'), cap = el.querySelector('.fp-viewer-cap'), media = el.querySelector('.fp-viewer-media'), tag = el.querySelector('.fp-viewer-tag'), count = el.querySelector('.fp-viewer-count')
  const show = (i) => {
    at = (i + items.length) % items.length
    // a video slide shows its play tile (a copy of the card's own, already-escaped markup); leaving it stops it
    vid.innerHTML = items[at].video
    vid.hidden = !items[at].video
    media.hidden = !!items[at].video
    tag.innerHTML = items[at].tag   // already-escaped credit tag from the card; follows the photo shown
    tag.hidden = !items[at].tag
    if (items[at].video) img.removeAttribute('src'); else img.src = items[at].url
    cap.innerHTML = items[at].cap   // already-escaped caption markup from the card
    cap.hidden = !items[at].cap
    if (count) count.textContent = `${at + 1} / ${items.length}`
  }
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePhotoViewer() }
    else if (many && e.key === 'ArrowRight') { e.preventDefault(); show(at + 1) }
    else if (many && e.key === 'ArrowLeft') { e.preventDefault(); show(at - 1) }
    else if (e.key === 'Tab') {   // keep the keyboard inside the viewer
      if (document.activeElement?.classList.contains('fp-vframe')) return   // inside a playing video: its own controls
      const f = Array.from(el.querySelectorAll('button:not([hidden]), a[href]')).filter((x) => x.offsetParent), i = f.indexOf(document.activeElement)
      e.preventDefault(); f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length]?.focus()
    }
  }
  el.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-fp-viewer]')
    if (b?.dataset.fpViewer === 'prev') show(at - 1)
    else if (b?.dataset.fpViewer === 'next') show(at + 1)
    else if (b || !e.target.closest('.fp-viewer-media, .fp-viewer-video, .fp-viewer-cap')) closePhotoViewer()
  })
  let sw = null
  el.addEventListener('touchstart', (e) => { sw = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null }, { passive: true })
  el.addEventListener('touchend', (e) => {
    if (!sw || !many) return
    const t = e.changedTouches[0], dx = t.clientX - sw.x, dy = t.clientY - sw.y
    if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy) * 1.5) show(at + (dx < 0 ? 1 : -1))
    sw = null
  }, { passive: true })
  document.addEventListener('keydown', onKey, true)
  const scroll = document.documentElement.style.overflow
  document.documentElement.style.overflow = 'hidden'
  viewer = { el, onKey, scroll, back: startImg, done: () => {
    // leave the card on the photo last viewed
    if (photo.isConnected) {
      slides.forEach((s, i) => { s.hidden = i !== at })
      const n = photo.querySelector('.fp-count b'); if (n) n.textContent = String(at + 1)
    }
    return items[at].slide.querySelector('img[data-fp-view], .fp-vplay')
  } }
  show(at)
  document.body.appendChild(el)
  el.querySelector('.fp-viewer-x').focus()
}
function closePhotoViewer() {
  if (!viewer) return
  const v = viewer; viewer = null
  document.removeEventListener('keydown', v.onKey, true)
  document.documentElement.style.overflow = v.scroll
  const back = v.done()
  v.el.remove()
  if (back?.isConnected) back.focus({ preventScroll: true })
}

let installed = false
/** One delegated listener for every card on the page: album arrows (and swiping the photo on touch screens), video play, the large photo viewer, the details toggle, image fallbacks. Idempotent. */
export function installPopupCardHandlers() {
  if (installed || typeof document === 'undefined') return
  installed = true
  document.addEventListener('click', (e) => {
    const t = e.target
    if (!t?.closest) return
    const arrow = t.closest('[data-fp-album]')
    if (arrow) {
      e.preventDefault(); e.stopPropagation()
      const photo = arrow.closest('.fp-photo') || arrow.closest('.fp-vcap')?.previousElementSibling
      const slides = Array.from(photo?.querySelectorAll('.fp-slide') || [])
      if (!slides.length) return
      stopVideos(photo)
      const cur = slides.findIndex((s) => !s.hidden), next = (cur + (arrow.dataset.fpAlbum === 'next' ? 1 : -1) + slides.length) % slides.length
      slides.forEach((s, i) => { s.hidden = i !== next })
      const n = photo.querySelector('.fp-count b')
      if (n) n.textContent = String(next + 1)
      return
    }
    const play = t.closest('[data-fp-video]')
    if (play) { e.preventDefault(); e.stopPropagation(); playVideo(play); return }
    const big = t.closest('[data-fp-view]')
    if (big) { e.preventDefault(); openPhotoViewer(big.closest('.fp-photo'), big); return }
    const tg = t.closest('[data-fp-details]')
    if (tg) {
      e.preventDefault()
      const table = tg.parentElement?.querySelector('.fp-table')
      if (!table) return
      table.hidden = !table.hidden
      tg.setAttribute('aria-expanded', String(!table.hidden))
      tg.classList.toggle('open', !table.hidden)
    }
  })
  // Enter / Space on a card photo opens the large viewer, as a click does
  document.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target?.matches?.('[data-fp-view]')) { e.preventDefault(); openPhotoViewer(e.target.closest('.fp-photo'), e.target) }
  })
  // Swipe the album on touch screens: a mostly-sideways drag of 40 px or more presses the matching arrow
  let swipe = null
  document.addEventListener('touchstart', (e) => {
    const photo = e.target?.closest?.('.fp-photo')
    swipe = photo && e.touches.length === 1 && photo.querySelector('.fp-next') ? { photo, x: e.touches[0].clientX, y: e.touches[0].clientY } : null
  }, { passive: true })
  document.addEventListener('touchend', (e) => {
    if (!swipe) return
    const t = e.changedTouches[0], dx = t.clientX - swipe.x, dy = t.clientY - swipe.y
    if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy) * 1.5) swipe.photo.querySelector(dx < 0 ? '.fp-next' : '.fp-prev')?.click()
    swipe = null
  }, { passive: true })
  // `error` doesn't bubble: capture phase
  document.addEventListener('error', (e) => {
    const img = e.target
    if (!(img instanceof HTMLImageElement)) return
    const mode = img.getAttribute('data-fp-onerror')
    if (mode === 'hide-photo') img.closest('.fp-photo')?.setAttribute('hidden', '')
    else if (mode === 'remove-slide') img.closest('.fp-slide')?.remove()
    else if (mode === 'remove') img.remove()
  }, true)
}
