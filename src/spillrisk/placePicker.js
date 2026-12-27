// "Pick a place you love" (Josh 2026-12-26): when oil could land near one spot, in how many of the ten tests, and how much.
// Only shore counts (oil ashore, ~140 m squares); floating oil offshore does not. Everything comes from the scenario files.
import { useEffect, useRef } from 'react'
import mapboxgl from 'mapbox-gl'
import { barrelsNear } from './scenarioData.js'
import { keepPopupOnMap } from '../lib/popupFit.js'
import styles from './SpillriskApp.module.css'

export const RADII = [[0.5, '½ mile'], [2, '2 miles'], [5, '5 miles']]
const MI_LAT = 69.05
// the water the tests cover (the coastline file, scripts/spillrisk/run_spill.py --land)
const COVERS = (p) => p.lat > 47 && p.lat < 49.6 && p.lng > -126.2 && p.lng < -122.05

/** Per-run arrival at any shore within p.miles, and the barrels at its hardest-hit ~550 m spot by the last hour. */
export function placeStats(sc, p) {
  const { dlat, dlon, cells, first, runs } = sc.coast, kx = MI_LAT * Math.cos((p.lat * Math.PI) / 180), last = sc.hours.length - 1
  const arrive = Array(sc.members).fill(Infinity)
  let top = null
  for (let n = 0; n < first.length; n++) {
    const dy = ((cells[2 * n] + 0.5) * dlat - p.lat) * MI_LAT, dx = ((cells[2 * n + 1] + 0.5) * dlon - p.lng) * kx
    if (dx * dx + dy * dy > p.miles * p.miles) continue
    first[n].forEach((h, i) => { const r = +runs[n][i]; if (h < arrive[r]) arrive[r] = h })
    const b = barrelsNear(sc, n, last)
    if (b && (!top || b.b > top.b || (b.b === top.b && b.hi > top.hi))) top = b
  }
  arrive.sort((a, b) => a - b)
  const hits = arrive.filter(Number.isFinite).length, m = sc.members / 2
  const mid = (arrive[m - 1] + arrive[m]) / 2   // the middle of the ten, as everywhere else on the page
  return { arrive, hits, soonest: hits ? arrive[0] : null, best: Number.isFinite(mid) ? Math.round(mid) : null, top, covered: COVERS(p) }
}
/** A searched place: half its size decides how far around it we look. */
export function placeFrom(r) {
  let miles = 0.5
  if (r.bbox?.length === 4) {
    const [w, s, e, n] = r.bbox, half = Math.max((n - s) * MI_LAT, (e - w) * MI_LAT * Math.cos((r.lat * Math.PI) / 180)) / 2
    miles = half > 3 ? 5 : half > 0.8 ? 2 : 0.5
  }
  return { lat: r.lat, lng: r.lng, name: r.name, miles }
}
const EMPTY = { type: 'FeatureCollection', features: [] }
export function circle(p) {
  if (!p) return EMPTY
  const ky = p.miles / MI_LAT, kx = ky / Math.cos((p.lat * Math.PI) / 180)
  return { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: Array.from({ length: 73 }, (_, i) => { const a = (i / 72) * 2 * Math.PI; return [p.lng + kx * Math.sin(a), p.lat + ky * Math.cos(a)] }) } }
}

/** Height of the bars along the bottom, for popups to stay above. */
export function clearOfBars(map) {
  const m = map.getContainer().getBoundingClientRect()
  const tops = [...document.querySelectorAll(`.${styles.timebarPos}, [data-bottom-strip]`)].map((el) => el.getBoundingClientRect()).filter((r) => r.height).map((r) => r.top)
  return tops.length ? m.bottom - Math.min(...tops) : 0
}
function cardHtml({ place, sc, esc, barrels, alsoDays }) {
  const wrap = (body) => `<div class="${styles.place}"><b class="${styles.placeName}">${esc(place.name)}</b>${body}</div>`
  if (!sc) return wrap('<p>Loading the spill…</p>')
  const x = placeStats(sc, place), T = sc.members, last = sc.hours.length - 1
  const near = RADII.find(([m]) => m === place.miles)[1]
  const jump = (hr) => `<button type="button" data-hour="${hr}">Show hour ${hr} on the map</button>`
  const pick = `<div class="${styles.placeR}">Look within ${RADII.map(([m, l]) => `<button type="button" data-miles="${m}" aria-pressed="${m === place.miles}">${l}</button>`).join('')}</div>`
  if (!x.covered) return wrap('<p>Our tests do not cover this place. Try a shore on the Salish Sea.</p>')
  if (!x.hits) return wrap(`<p>Oil did not land on a shore within ${near} of here in any of our ${T} tests of this spill, by hour ${last}.</p>${pick}`)
  const range = x.top?.hi > 0 ? `<p><b>${x.top.b >= 1 ? `About ${barrels(x.top.b)} barrels` : `Up to ${barrels(x.top.hi)} barrels`}</b> at the hardest-hit spot${x.top.b >= 1 && x.top.lo !== x.top.hi ? `. Could be ${barrels(x.top.lo)} to ${barrels(x.top.hi)}` : ''}</p>` : ''
  return wrap(`<div class="${styles.placeBig}">${x.best != null ? `Hour ${x.best}` : 'It might not'}</div>
    <p>${x.best != null ? `our best estimate of when oil lands here${alsoDays(x.best)}` : 'Our best estimate is that oil does not land here. But it could.'}</p>
    <p><b>As early as hour ${x.soonest}</b>${alsoDays(x.soonest)}</p>
    <p><b>Landed here in ${x.hits} of our ${T} tests</b></p>
    ${range}${jump(x.best ?? x.soonest)}${pick}`)
}

/** The pin (drag it to move the place), its circle and its card. */
export function usePlaceCard({ mapRef, mapReady, place, setPlace, sc, onSeek, esc, barrels, alsoDays }) {
  const ref = useRef(null), html = place ? cardHtml({ place, sc, esc, barrels, alsoDays }) : ''
  const act = useRef(null)
  act.current = { setPlace, onSeek }
  const has = !!place
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady || !has) return
    const marker = new mapboxgl.Marker({ color: '#38bdf8', draggable: true }).setLngLat([place.lng, place.lat]).addTo(map)
    marker.getElement().setAttribute('aria-label', 'Your place. Drag to move it.')
    marker.on('dragend', () => { const c = marker.getLngLat(); act.current.setPlace((p) => ({ ...p, lat: c.lat, lng: c.lng, name: 'The spot you picked' })) })
    const popup = new mapboxgl.Popup({ maxWidth: '290px', offset: { top: [0, 10], bottom: [0, -42], left: [16, -20], right: [-16, -20], 'top-left': [0, 10], 'top-right': [0, 10], 'bottom-left': [0, -42], 'bottom-right': [0, -42] }, closeOnClick: false, focusAfterOpen: false })
      .setLngLat([place.lng, place.lat]).setHTML(html).addTo(map)
    let gone = false
    popup.on('close', () => { if (!gone) act.current.setPlace(null) })
    const onClick = (e) => {
      const b = e.target.closest('button')
      if (b?.dataset.miles) act.current.setPlace((p) => ({ ...p, miles: +b.dataset.miles }))
      if (b?.dataset.hour) act.current.onSeek(+b.dataset.hour)
    }
    popup.getElement().addEventListener('click', onClick)
    // the bars along the bottom (the drawing, the time bar) stay clear
    keepPopupOnMap(popup, { bottomReserve: () => clearOfBars(map) })
    ref.current = { marker, popup }
    return () => { gone = true; popup.remove(); marker.remove(); ref.current = null }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady, has])
  useEffect(() => {
    if (!ref.current || !place) return
    ref.current.marker.setLngLat([place.lng, place.lat]); ref.current.popup.setLngLat([place.lng, place.lat])
  }, [place])
  useEffect(() => { if (html) ref.current?.popup.setHTML(html) }, [html])
}
