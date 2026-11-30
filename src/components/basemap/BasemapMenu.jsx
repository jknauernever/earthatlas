// The basemap button + menu shared by every EarthAtlas map: basemap styles, and on Satellite /ships' Photos picker
// (Josh 2026-10-18: one choice, and the map shows exactly that). State comes from useMapPhotos.
import { useEffect, useRef, useState } from 'react'
import { BASE_IMAGERY, BEST_BASE, LOCAL_AERIALS, LOCAL_AERIALS_SHOW_FROM, YEAR_NOTES } from '../../lib/localAerials.js'
import s from './BasemapMenu.module.css'

/**
 * basemaps: [{ id, label }]; basemap / onBasemap: the app's basemap state; photos: useMapPhotos(); className: the
 * wrapper's position on this site's map (each site stacks its own controls).
 */
export default function BasemapMenu({ basemaps, basemap, onBasemap, photos, className = '' }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return
    const onDoc = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey) }
  }, [open])

  return (
    <div className={`${s.wrap} ${className}`} ref={ref}>
      <button type="button" className={open ? s.toggleActive : s.toggle} onClick={() => setOpen((o) => !o)}
        aria-label="Choose basemap and photos" title="Basemap and photos">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <polygon points="12 2 2 7 12 12 22 7 12 2" /><polyline points="2 17 12 22 22 17" /><polyline points="2 12 12 17 22 12" />
        </svg>
      </button>
      {open && (
        <div className={s.panel}>
          {basemaps?.length > 1 && <>
            <div className={s.title}>Basemap</div>
            {basemaps.map((b) => (
              <button key={b.id} type="button" className={b.id === basemap ? s.itemActive : s.item}
                onClick={() => { onBasemap(b.id); if (b.id !== 'satellite') setOpen(false) }}>
                <span className={s.itemLabel}>{b.label}</span>
                {b.id === basemap && <span className={s.check}>✓</span>}
              </button>
            ))}
          </>}
          {photos && basemap === 'satellite' && <PhotoChoices photos={photos} />}
        </div>
      )}
    </div>
  )
}

function PhotoChoices({ photos }) {
  const { photo, setPhoto, aerialsHere } = photos
  const item = (id, label, sub) => (
    <button key={id} type="button" className={photo === id ? s.itemActive : s.item} onClick={() => setPhoto(id)}>
      <span className={s.itemLabel}>{label}{sub && <span className={s.sub}>{sub}</span>}</span>
      {photo === id && <span className={s.check}>✓</span>}
    </button>)
  const yearChips = (prefix, years) => (
    <div className={s.yearChips}>
      {years.map((y) => {
        const id = `${prefix}-${y}`
        return <button key={y} type="button" className={photo === id ? s.yearChipOn : s.yearChip} onClick={() => setPhoto(id)}
          title={YEAR_NOTES[id] ? `${y}: ${YEAR_NOTES[id]}` : undefined}>{y}{YEAR_NOTES[id] ? '*' : ''}</button>
      })}
    </div>)
  // Local sources: those in view, plus the picked one wherever the map is.
  const here = new Set(aerialsHere.map((a) => a.key))
  const pickedKey = photo.split('-')[0]
  const locals = LOCAL_AERIALS.filter((a) => here.has(a.key) || (a.key === pickedKey && /^\w+-\d{4}$/.test(photo)))
  const note = YEAR_NOTES[photo]
  return <>
    <div className={s.title}>Photos</div>
    {item('best', 'Best available', `Sentinel-2 2025 zoomed out; from zoom ${LOCAL_AERIALS_SHOW_FROM}, newest local photos where we have them, Mapbox elsewhere`)}
    {locals.map((a) => (
      <div key={a.key} className={s.group}>
        <div className={s.groupName}>{a.name}</div>
        {yearChips(a.key, [...a.years].reverse())}
      </div>
    ))}
    {!locals.length && <div className={s.hint}>Zoom in on the San Juan Islands, Greater Vancouver or Nanaimo to pick local photos by year.</div>}
    {note && <div className={s.hint}>* {photo.split('-')[1]}: {note}</div>}
    {item('mapbox', 'Mapbox satellite')}
    {item('usgs', 'USGS aerial photos', 'US only')}
    <div className={s.group}>
      <div className={s.groupName}>Sentinel-2 cloudless</div>
      {yearChips('s2', BASE_IMAGERY.filter((b) => b.id.startsWith('s2-')).map((b) => b.year))}
    </div>
  </>
}

/** The photos on screen: local sources drawn ({ key, name, year, href }) over the base imagery ({ id, label, href }). */
function photosOnScreen({ base, zoom, aerialsHere }) {
  // 'best' below z11 is Sentinel-2 2025; from z11, Mapbox under any local photos.
  const bestFar = base === 'best' && zoom != null && zoom < LOCAL_AERIALS_SHOW_FROM
  const b = BASE_IMAGERY.find((x) => x.id === (bestFar ? BEST_BASE : base)) || BASE_IMAGERY[0]
  const label = b.id === 'mapbox' ? 'Mapbox satellite (dates vary)' : b.label
  // EOX's Sentinel-2 photos: credited as "EOxCloudless <year>" (Josh 2026-11-30, shorter than the sentence EOX's
  // license gives). creditFull is that sentence: shown on hover, and in every site's sources list (PHOTO_SOURCES).
  const eox = b.id.startsWith('s2-')
  const credit = eox ? `EOxCloudless ${b.year}` : null
  const creditFull = eox ? b.source.attribution.replace(/<[^>]+>/g, '') : null
  return { shown: aerialsHere.filter((a) => a.shown), base: { id: b.id, label, credit, creditFull, href: b.href || (b.source?.attribution.match(/href="([^"]+)"/) || [])[1] } }
}

/** The base map and its photos, for every site's "How this is sourced" list (SourcesFooter adds it). */
export const PHOTO_SOURCES = {
  heading: 'Base map and photos',
  sources: [
    { name: 'EOxCloudless (Sentinel-2 cloudless)', href: 'https://cloudless.eox.at', publisher: 'EOX IT Services GmbH',
      licence: 'CC BY-NC-SA 4.0 (non-commercial)', licenceHref: 'https://creativecommons.org/licenses/by-nc-sa/4.0/',
      method: 'The satellite photos shown when the map is zoomed out, and the yearly photos in the Photos menu (2017 to 2025). The credit on the map names the year shown.',
      citation: BASE_IMAGERY.find((b) => b.id === BEST_BASE)?.source?.attribution.replace(/<[^>]+>/g, '') },
    { name: 'Mapbox base map and satellite photos', href: 'https://www.mapbox.com/about/maps/', publisher: 'Mapbox, OpenStreetMap contributors, Maxar',
      licence: '© Mapbox © OpenStreetMap © Maxar', licenceHref: 'https://www.openstreetmap.org/copyright',
      method: 'Place names, roads and borders on every map, and the satellite photos shown when zoomed in.' },
  ],
}

/** One plain-text line for clips and share cards, e.g. "Photos: San Juan County 2025 over Mapbox satellite · © Mapbox © Maxar". */
export function photoCreditText(photos) {
  if (!photos?.mapReady || !photos.satellite) return '© Mapbox © OpenStreetMap'
  const { shown, base } = photosOnScreen(photos)
  const local = shown.map((a) => `${a.name} ${a.year}`).join(', ')
  return `Photos: ${local ? `${local} over ` : ''}${base.credit || base.label} · © Mapbox${base.id === 'mapbox' || shown.length ? ' © Maxar' : ''}`
}

/**
 * The map's ONE credit line, bottom-right, on every site (Josh 2026-11-30): the photos on screen, each linked to
 * where they come from, then Mapbox's own credits. It replaces Mapbox's gray credit box, which is hidden while this
 * line is on the map: that box also listed every data layer's credit and our own notes, all of which the left
 * panel already carries beside each layer and in its sources list.
 *   - Sentinel-2 photos read "EOxCloudless <year>", linked to EOX. Their license gives a full sentence for the map
 *     (cloudless.eox.at/documentation/license, read 2026-11-30); Josh chose the short form on 2026-11-30. The full
 *     sentence shows on hover and is in every site's sources list (PHOTO_SOURCES → SourcesFooter).
 *   - Small type, one row (Josh 2026-11-30).
 *   - "Powered by Global Fishing Watch" stays in the panel's sources: GFW's API license asks for it on the page and
 *     names no place (our-apis/documentation/docs/license-rate-limits, read 2026-11-30).
 * raise: extra px for a site with its own bar along the bottom. Not needed for the shared time bar: the line
 * finds it and sits above it when the two would overlap.
 */
export function ImageryLine({ photos, mapRef, className = '', raise = 0 }) {
  const [creditsH, setCreditsH] = useState(0)
  const { mapReady, satellite } = photos || {}
  useEffect(() => {
    const box = mapRef?.current?.getContainer()
    if (!box || !mapReady) return undefined
    box.classList.add('ea-one-credit')   // hides Mapbox's own credit box (BasemapMenu.module.css)
    // Anything else a page keeps in Mapbox's bottom-right corner still sits under this line.
    const el = box.querySelector('.mapboxgl-ctrl-bottom-right')
    const ro = el && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => setCreditsH(el.offsetHeight)) : null
    ro?.observe(el)
    return () => { ro?.disconnect(); box.classList.remove('ea-one-credit') }
  }, [mapRef, mapReady])
  // A page's time bar (components/timebar) can reach under this line: then the line sits just above the bar.
  // Checked after every render (the bar may arrive later, and the line's width changes with the photos) and on resize.
  const lineRef = useRef(null)
  const [lift, setLift] = useState(0)
  useEffect(() => {
    const measure = () => {
      const line = lineRef.current
      const bar = document.querySelector('[aria-label="Time controls"]')
      if (!line || !bar || raise) { setLift(0); return }
      const l = line.getBoundingClientRect(), t = bar.getBoundingClientRect()
      const host = (line.offsetParent || document.body).getBoundingClientRect()
      setLift(t.width && t.right > l.left - 6 && t.left < l.right ? Math.max(0, Math.round(host.bottom - t.top + 4)) : 0)
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  })
  if (!photos || !mapReady) return null
  const { shown, base: b } = satellite ? photosOnScreen(photos) : { shown: [], base: null }
  const link = (href, text, title) => <a href={href} target="_blank" rel="noopener noreferrer" title={title || undefined}>{text}</a>
  return (
    <div ref={lineRef} className={`${s.imageryLine} ${className}`} style={{ bottom: lift || creditsH + 4 + raise }} data-map-credits="">
      {b && <>
        Photos:{' '}
        {shown.map((a, i) => <span key={a.key}>{i > 0 && ', '}{link(a.href, `${a.name} ${a.year}`)}</span>)}
        {shown.length > 0 && ' over '}
        {link(b.href, b.credit || b.label, b.creditFull)}
        {' · '}
      </>}
      {link('https://www.mapbox.com/about/maps/', '© Mapbox')}{' '}
      {link('https://www.openstreetmap.org/copyright', '© OpenStreetMap')}
      {b && (b.id === 'mapbox' || shown.length > 0) && <>{' '}{link('https://www.maxar.com/', '© Maxar')}</>}
      {' · '}{link('https://apps.mapbox.com/feedback/', 'Improve this map')}
    </div>
  )
}
