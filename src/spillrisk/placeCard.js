// One card for any spot: a home, a beach, an island or a search result (Josh 2026-12-27: the property popup and "a place you love" were two popups and too many clicks).
// One click opens it, the pin can be dragged, and up close it finds the lot under the pin. Sources sit behind (i) buttons.
import { createElement, lazy, Suspense, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import mapboxgl from 'mapbox-gl'
import { keepPopupOnMap } from '../lib/popupFit.js'
import { after, elapsed } from './elapsed.js'
import { clearOfBars, floatStats, placeStats } from './placePicker.js'
import { effectsFor, inCounty, mayHaveHome, nearestOil, ON_SHORE, priceDrop } from './propertyEffects.js'
import { onWater } from './landEdges.js'
import { LOT_HITS, lotInfo } from './propertyLayers.js'
import c from './placeCard.module.css'
const NearTab = lazy(() => import('./NearTab.jsx'))

const svg = (d, cls = '') => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`
const ICON = {
  leave: '<circle cx="14" cy="4" r="2"/><path d="M4 11l4-3 5 1 2 4 4 1M12 9l-2 6 4 3 1 4M10 15l-2 3H4"/>',
  head: '<circle cx="12" cy="12" r="8"/><path d="M8.5 16c1-1.4 6-1.4 7 0M8 9l2 1.5L8 12M16 9l-2 1.5 2 1.5"/>',
  lungs: '<path d="M12 4v8M12 10c-1.5-2-4-3-5-1-1.5 3-3 7-3 10 0 2 5 1.5 6-.5.5-1 .5-5 2-8.5M12 10c1.5-2 4-3 5-1 1.5 3 3 7 3 10 0 2-5 1.5-6-.5-.5-1-.5-5-2-8.5"/>',
  mind: '<path d="M9 21v-4c-3-1-4-3.5-4-6.5C5 6.5 8 4 12 4s7 2.5 7 6l1.5 3.5H19V17h-4v4"/><path d="M12 7.5v4M12 14v.1"/>',
  price: '<path d="M3 11l9-7 9 7M5 10v10h14V10"/><path d="M12 11v6M9.5 14.5L12 17l2.5-2.5"/>',
  home: '<path d="M3 11l9-7 9 7M5 10v10h14V10M10 20v-6h4v6"/>',
}
const info = (k, label) => `<button type="button" class="${c.i}" data-src="${k}" aria-label="Where this comes from: ${label}">i</button>`
const money = (v) => (v >= 1e6 ? `$${(v / 1e6).toFixed(1).replace(/\.0$/, '')} million` : `$${(Math.round(v / 1000) * 1000).toLocaleString('en-US')}`)
const dist = (m) => (m === ON_SHORE ? 'on this shore' : `within ${m === 0.5 ? 'half a mile' : `${m} miles`}`)
// effectsFor's rows hold the wording and the sources; this finds the row behind each figure
const FIND = { leave: /evacuation/, head: /Headaches/, lungs: /asthma/, mind: /trauma/, price: /prices/ }

/** The figures for homes this close: the same findings effectsFor cites, cut to one number each. */
function figures(miles, value, home, likely, county = false) {
  const near = miles <= 0.7, pct = priceDrop(miles, county)
  return [
    miles <= 0.5 && { k: 'leave', big: `${likely ? 'Likely' : 'Possible'} evacuation zone`, small: 'Toxic fumes in the air' },
    miles <= ON_SHORE && { k: 'head', big: '64%', small: 'of people had headaches' },
    // times normal, men and women together (Josh 2026-12-27); each rate is in effectsFor
    { k: 'lungs', big: near ? '2.5×' : '1.6×', small: 'the normal asthma rate' },
    { k: 'mind', big: near ? 'Over 7×' : 'Nearly 2×', small: `the normal rate of trauma${near ? '. About 1 in 3 people had signs of it.' : ''}` },
    home && { k: 'price', big: `Drops by ${value ? money((value * pct) / 100) : `${pct}%`}`,   // never a minus sign: it read as the home's value (Josh 2026-12-27)
      small: `${value ? `from its ${county ? '2026 ' : ''}assessed value` : 'in home value'}, if prices fall as they did after the BP spill` },
  ].filter(Boolean)
}

/* The front: the evacuation banner, then one big number per tile */
const alarm = (figs) => `${figs.filter((f) => f.k === 'leave').map((f) => `<div class="${c.leave}">${svg(ICON.leave)}<div><b>${f.big}</b><span>${f.small}</span></div>${info(f.k, f.big)}</div>`).join('')}
  <div class="${c.tiles}">${figs.filter((f) => f.k !== 'leave').map((f) => `<div class="${c.tile} ${f.k === 'price' ? c.wide : ''}">${svg(ICON[f.k])}<div><b>${f.big}</b><span>${f.small}</span></div>${info(f.k, f.small)}</div>`).join('')}</div>`

/* The other side: how far inland each harm reached in past spills, and where this spot sits */
const STOPS = [[0, 0], [0.5, 25], [1, 44], [2.6, 74], [5, 100]]
const pos = (m) => { const i = Math.max(1, STOPS.findIndex(([v]) => v >= m)), [a, x] = STOPS[i - 1], [b, y] = STOPS[i]; return x + ((m - a) / (b - a)) * (y - x) }
const SPOT = { [ON_SHORE]: 2.5, 0.5: pos(0.32), 0.7: pos(0.6), 2.6: pos(1.7) }
const NAME = { leave: 'Evacuation', head: 'Headaches', lungs: 'More asthma', mind: 'More trauma', price: 'Lower home value' }
function distance(figs, miles, area) {
  const all = ['leave', 'head', 'lungs', 'mind', 'price'], at = SPOT[miles], reach = { leave: [0.5], head: [ON_SHORE], lungs: [0.7, 2.6], mind: [0.7, 2.6], price: [1, 5] }
  const rows = all.map((k) => { const f = figs.find((x) => x.k === k), [a, b] = reach[k]
    if (k === 'price' && !f) return ''
    return `<div class="${f ? c.row : c.rowOff}"><div class="${c.rowHead}"><b>${NAME[k]}</b>${f && k !== 'leave' ? `<em>${f.big}</em>` : ''}${f ? info(k, NAME[k]) : ''}</div>
      <div class="${c.track}">${b ? `<i class="${c.far}" style="width:${pos(b)}%"></i>` : ''}<i style="width:${Math.max(3, pos(a))}%"></i></div></div>` }).join('')
  return `<div class="${c.dist}"><div class="${c.scale}"><span style="left:0">Oil</span><span style="left:${pos(0.5)}%">½ mi</span><span style="left:${pos(1)}%">1</span><span style="left:${pos(2.6)}%">2.6</span><span style="left:100%">5 mi</span></div>
    ${rows}${area ? '' : `<div class="${c.you}" style="left:calc(${at}% * .92 + 4%)">${svg(ICON.home)}</div>`}</div>`
}

/** The clock at the top: first where we are in the spill, then the countdown to the oil or how long it has been there (Josh 2026-12-27). */
function nowHtml(hit, h, sc, button = true) {
  if (!hit) return ''
  const end = sc.hours.length - 1, at = (v) => `left:${(100 * v) / end}%`, left = hit.best == null ? null : hit.best - h
  const when = `<div class="${c.when}">${h ? after(h) : 'The moment of the spill'}</div>
    <div class="${c.line}" aria-hidden="true"><i style="width:${(100 * h) / end}%"></i>${left == null ? '' : `<s style="${at(hit.best)}"></s>`}<u style="${at(h)}"></u></div>`
  if (left == null) return `${when}<span>Oil might not get here. But it came ${dist(hit.miles)} in</span><b>${hit.hits} of ${sc.members} tests</b>`
  return when + (left > 0 ? `<span>Oil lands ${dist(hit.miles)} in</span><b>${elapsed(left)}</b>${button ? `<button type="button" class="${c.jump}" data-hour="${hit.best}">See it land</button>` : ''}`
    : `<span>Oil ${left ? `has been ${dist(hit.miles)} for` : `lands ${dist(hit.miles)}`}</span><b>${left ? elapsed(-left) : 'now'}</b>`)
}

/** The clock for a spot on open water: floating oil first, then the nearest shore (Josh 2026-12-30). Oil drifts through, so it can also be gone again. */
function floatHtml(fl, hit, h, sc) {
  const end = sc.hours.length - 1, pct = (v) => (100 * v) / end, left = fl.first == null ? null : fl.first - h, n = fl.at[h]
  const line = `<div class="${c.when}">${h ? after(h) : 'The moment of the spill'}</div>
    <div class="${c.line}" aria-hidden="true"><i style="width:${pct(h)}%"></i>${left == null ? '' : `<s style="left:${pct(fl.first)}%"></s>`}<u style="left:${pct(h)}%"></u></div>`
  const oil = left == null ? '<span>Floating oil within half a mile</span><b>None in any test</b>'
    : left > 0 ? `<span>Floating oil could be within half a mile in</span><b>${elapsed(left)}</b><button type="button" class="${c.jump}" data-hour="${fl.first}">See it arrive</button>`
      : n ? `<span>Oil is floating within half a mile in</span><b>${n === sc.members ? `all ${n}` : `at least ${n} of ${sc.members}`} tests</b>`
        : `<span>No oil floating within half a mile right now. It first came</span><b>${elapsed(-left)} ago</b>`
  const land = !hit ? 'No oil landed on shore within 2.6 miles in any test.' : hit.best == null ? `Oil landed on shore ${dist(hit.miles)} in ${hit.hits} of ${sc.members} tests.`
    : hit.best > h ? `Oil lands on shore ${dist(hit.miles)} in ${elapsed(hit.best - h)}.` : `Oil has been on shore ${dist(hit.miles)}${hit.best === h ? '' : ` for ${elapsed(h - hit.best)}`}.`
  return `${line}${oil}${info('float', 'floating oil')}<small class="${c.ashore}">${land}</small>`
}

let last = {}, openApn = null   // the lot whose card is open needs no mouseover
const SHORT = { head: 'had headaches', lungs: 'normal asthma rate', mind: 'normal trauma rate', price: 'drop in home value' }
/** Pointing at a lot: the card in small (Josh 2026-12-27): countdown, evacuation strip, one number per impact. A click opens the card, with the sources. */
export function lotTip(feats, lngLat, sc, h, esc) {
  const p = feats.find((f) => LOT_HITS.includes(f.layer.id))?.properties
  if (!p?.apn || !sc || p.apn === openApn) return null
  const key = `${sc.id} ${lngLat.lng.toFixed(4)} ${lngLat.lat.toFixed(4)}`
  if (last.key !== key) last = { key, hit: nearestOil(sc, lngLat) }
  const { hit } = last, { at, home, value, from } = lotInfo(p), figs = hit ? figures(hit.miles, value, mayHaveHome(p, home), hit.best != null, inCounty(lngLat)) : []
  const leave = figs.find((f) => f.k === 'leave'), rest = figs.filter((f) => f !== leave)
  return `<div class="${c.hover} ${hit ? '' : c.calmHover}"><strong>${at.length ? esc(at[0]) + (at.length > 1 ? ` and ${at.length - 1} more` : '') : 'Lot with no address'}</strong>
    ${hit ? `${nowHtml(hit, h, sc, false)}${leave ? `<div class="${c.hLeave}">${svg(ICON.leave)}${leave.big}</div>` : ''}
      <div class="${c.hBody}"><div class="${c.hFigs}">${rest.map((f) => `<div>${svg(ICON[f.k])}<i>${f.big.replace('Drops by ', '').replace(' million', 'M').replace(/,\d{3}$/, 'K')}</i><small>${SHORT[f.k]}</small></div>`).join('')}</div><em>From past spills. Click for more.</em></div>` : '<span>No oil landed within 2.6 miles in any test.</span>'}</div>`
}

// water: nobody lives on open water, so it gets the habitat only, no health or home figures (Josh 2026-12-30)
function build({ place, lot, sc, esc, gallons, flip, tab, water }) {
  const { p, at = [], home = false, from } = lot || {}
  const name = at.length && !p?.bc ? at[0] + (at.length > 1 ? ` and ${at.length - 1} more` : '') : p?.bc && place.name === SPOT_NAME ? at[0] : place.name
  const head = (b, calm) => `<div class="${c.card} ${calm ? c.calm : ''}"><div class="${c.name}">${esc(name)}</div>${b}</div>`
  if (!sc) return { html: head(`<p class="${c.plain}">Loading the spill…</p>`) }
  const area = place.miles > 0.5, hit = area ? (() => { const s = placeStats(sc, place); return s.hits ? { miles: 0.5, ...s } : null })() : nearestOil(sc, place)
  if (!placeStats(sc, { ...place, miles: 0 }).covered) return { html: head(`<p class="${c.plain}">Our tests do not cover this place. Try somewhere on the Salish Sea.</p>`, true) }
  const open = water && !area && !(p && mayHaveHome(p, home)), float = open ? floatStats(sc, place) : null   // a houseboat or pier lot still counts as a home
  if (open && !hit && float.first == null) return { html: head(`<p class="${c.plain}">No oil floated within half a mile of here, or landed on shore within 2.6 miles, in any of our ${sc.members} tests of this spill.</p>`, true) }
  if (open) {
    const how = (k) => (k !== 'float' ? '' : `<button type="button" class="${c.back}" data-src="">‹ Back</button><h4>How we know</h4><p>We ran this spill ${sc.members} times with real wind and currents, changed a little each time. ${float.first == null ? 'None put floating oil here.' : `The earliest oil floats here ${after(float.first)}.`}</p><p>We count how many tests have floating oil in the same spot, about 1,800 feet wide, at the same hour. Oil drifts, so it can come and go.</p>`)
    return { hit, float, src: how, html: head(`<div class="${c.now}" data-now></div><div data-near></div><div class="${c.foot}">Our best estimate, not a prediction for this place.</div><div class="${c.panel}" data-panel hidden></div>`) }
  }
  if (!hit) return { html: head(`<p class="${c.plain}">No oil landed within ${area ? place.miles : 2.6} miles of here in any of our ${sc.members} tests of this spill.</p>`, true) }
  const shown = area ? { ...hit, miles: place.miles } : hit
  const lived = p ? mayHaveHome(p, home) : true
  const args = [hit.miles, lot?.value, lived, hit.best != null]
  const county = inCounty(place), rows = effectsFor(...args, county), figs = figures(...args, county)
  const oil = hit.top?.hi > 0 ? `<div class="${c.oil}">${hit.top.b >= 1 ? `About <b>${gallons(hit.top.b)} gallons</b>` : `Up to <b>${gallons(hit.top.hi)} gallons</b>`} at the worst spot${info('oil', 'the oil')}</div>` : ''
  const about = !p ? '' : !lived ? (p.bc ? 'Public land. ' : 'No home listed on this lot. ') : p.bc ? (p.units > 1 ? '' : 'The lot map does not say if there is a home here. ') : ''
  const source = ([url, who]) => `<small>Source: <a href="${url.replace(/&/g, '&amp;')}" target="_blank" rel="noopener noreferrer">${who}</a></small>`
  const src = (k) => {
    const back = (t, b) => `<button type="button" class="${c.back}" data-src="">‹ Back</button><h4>${t}</h4>${b}`
    if (k === 'oil') return back('How we know', `<p>These are our best estimates, the middle of ${sc.members} tests of this spill with real wind and currents.</p><p>Oil came this close in ${hit.hits} of ${sc.members} tests, as early as ${after(hit.soonest)}.</p>${hit.top && hit.top.lo !== hit.top.hi ? `<p>The worst spot nearby, about 1,800 feet wide, could get ${gallons(hit.top.lo)} to ${gallons(hit.top.hi)} gallons.</p>` : ''}`)
    const r = rows.find(([h]) => FIND[k].test(h))
    return r ? back(r[0], `<em>${r[1]}</em>${[[r[2], r[3]], ...(r[4] || [])].map(([t, s]) => `<p>${t}</p>${source(s)}`).join('')}`) : ''
  }
  const body = flip ? distance(figs, hit.miles, area) : alarm(figs)
  const tabs = `<div class="${c.tabs}" role="tablist">${[['home', 'Health and home'], ['near', 'Shore and water']].map(([k, t]) => `<button type="button" role="tab" aria-selected="${tab === k}" data-tab="${k}">${t}</button>`).join('')}</div>`
  if (tab === 'near') return { hit: shown, src, html: head(`<div class="${c.now}" data-now></div>${oil}${tabs}<div data-near></div><div class="${c.foot}">Our best estimate, not a prediction for this ${p ? 'property' : 'place'}.</div><div class="${c.panel}" data-panel hidden></div>`) }
  return { hit: shown, src, html: head(`<div class="${c.now}" data-now></div>${oil}${tabs}
    <div class="${c.lead}"><span>${flip ? 'How far inland harm reached' : area ? 'For homes near the oiled shore' : 'What happened to people this close to past spills'}</span><button type="button" class="${c.flip}" data-flip>${flip ? 'Show impacts' : 'Show distances'}</button></div>${body}
    <div class="${c.foot}">${about}Not a prediction for this ${p ? 'property' : 'place'}.</div>
    <div class="${c.panel}" data-panel hidden></div>`) }
}
export const SPOT_NAME = 'The spot you picked'

/** The pin, its circle and its card. */
export function usePlaceCard({ mapRef, mapReady, place, setPlace, sc, h, onSeek, esc, gallons }) {
  const ref = useRef(null), act = useRef(null), has = !!place
  act.current = { setPlace, onSeek, place }
  const draw = () => {
    const r = ref.current
    if (!r || !act.current.place) return
    openApn = r.lot?.p.apn ?? null
    r.view = build({ place: act.current.place, lot: r.lot, sc: r.sc, esc, gallons, flip: r.flip, tab: r.tab, water: r.water })
    unmount(r)
    r.popup.setHTML(r.view.html); tick()
    const el = r.popup.getElement()?.querySelector('[data-near]')
    if (el) { r.root = createRoot(el); showNear() }
  }
  const unmount = (r) => { const root = r.root; r.root = null; if (root) setTimeout(() => root.unmount()) }   // not while React is still working
  const showNear = () => { const r = ref.current; r?.root?.render(createElement(Suspense, { fallback: null }, createElement(NearTab, { place: act.current.place, sc: r.sc, h: r.h, lot: r.lot }))) }
  const tick = () => {
    const r = ref.current, el = r?.popup.getElement()?.querySelector('[data-now]')
    if (!el || !(r.view?.hit || r.view?.float)) return
    el.innerHTML = r.view.float ? floatHtml(r.view.float, r.view.hit, r.h, r.sc) : nowHtml(r.view.hit, r.h, r.sc)
  }
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady || !has) return
    const marker = new mapboxgl.Marker({ color: '#e01235', draggable: true }).setLngLat([place.lng, place.lat]).addTo(map)
    marker.getElement().setAttribute('aria-label', 'Your place. Drag to move it.')
    marker.on('dragend', () => { const l = marker.getLngLat(); act.current.setPlace({ lat: l.lat, lng: l.lng, miles: 0.5, name: SPOT_NAME }) })
    const popup = new mapboxgl.Popup({ maxWidth: '344px', className: c.popup, offset: { top: [0, 10], bottom: [0, -42], left: [16, -20], right: [-16, -20], 'top-left': [0, 10], 'top-right': [0, 10], 'bottom-left': [0, -42], 'bottom-right': [0, -42] }, closeOnClick: false, focusAfterOpen: false })
      .setLngLat([place.lng, place.lat]).setHTML('<div></div>').addTo(map)
    let gone = false
    popup.on('close', () => { if (!gone) act.current.setPlace(null) })
    popup.getElement().addEventListener('click', (e) => {
      const b = e.target.closest('button'), d = b?.dataset
      if (!d) return
      if (d.hour) act.current.onSeek(+d.hour)
      if (d.flip != null) { ref.current.flip = !ref.current.flip; draw(); popup.getElement().querySelector('[data-flip]')?.focus() }
      if (d.tab) { ref.current.tab = d.tab; draw(); popup.getElement().querySelector(`[data-tab="${d.tab}"]`)?.focus() }
      if (d.src != null) { const box = popup.getElement().querySelector('[data-panel]'), t = d.src && ref.current.view.src(d.src); box.innerHTML = t || ''; box.hidden = !t }
    })
    // up close, the lot under the pin adds its address and value (its tiles may still be on their way)
    const find = () => {
      const r = ref.current, pl = act.current.place
      if (!r || !pl || pl.miles > 0.5) return
      const layers = LOT_HITS.filter((id) => map.getLayer(id))
      const f = layers.length ? map.queryRenderedFeatures(map.project([pl.lng, pl.lat]), { layers })[0] : null, p = f?.properties.apn ? f.properties : null
      if (!p || p.apn === r.lot?.p.apn) return
      r.lot = { p, ...lotInfo(p) }; draw()
    }
    map.on('idle', find)
    ref.current = { marker, popup, find, lot: null, flip: false, tab: 'home', sc, h }
    keepPopupOnMap(popup, { bottomReserve: () => clearOfBars(map), get topReserve() { const q = document.querySelector('section[aria-label^="Would oil reach"]'); return q ? q.getBoundingClientRect().bottom - map.getContainer().getBoundingClientRect().top + 4 : 60 } })
    return () => { gone = true; openApn = null; map.off('idle', find); if (ref.current) unmount(ref.current); popup.remove(); marker.remove(); ref.current = null }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady, has])
  useEffect(() => {
    const r = ref.current
    if (!r || !place) return
    r.marker.setLngLat([place.lng, place.lat]); r.popup.setLngLat([place.lng, place.lat])
    if (r.at !== place) { r.at = place; r.flip = false }   // each new spot opens on the impacts
    r.lot = null; r.sc = sc
    const show = (water) => { if (ref.current === r && r.at === place) { r.water = water; draw(); r.find() } }
    if (r.wet?.place === place) show(r.wet.water)
    else onWater(place).catch(() => false).then((water) => { if (r.at === place) r.wet = { place, water }; show(water) })   // wait for the answer, so health figures never flash up over water
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [place, sc, mapReady])
  useEffect(() => { if (ref.current) { ref.current.h = h; tick(); showNear() } })
}
