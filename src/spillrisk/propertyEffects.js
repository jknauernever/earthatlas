// What past spills did to homes this close to oiled shore (Josh 2026-12-27: property popups with cited effects).
// Every figure was read in the source it links to; notes in docs/SPILLRISK_LAND_IMPACTS.md. These are other spills, never a forecast for one home:
// say "in a past spill", keep the comparison group beside each number, and show nothing where no study fits.
import mapboxgl from 'mapbox-gl'
import { keepPopupOnMap } from '../lib/popupFit.js'
import { clearOfBars, placeStats } from './placePicker.js'
import { lotName } from './propertyLayers.js'

const KOREA = ['https://pmc.ncbi.nlm.nih.gov/articles/PMC3780322/', 'Study of the 2007 tanker spill in South Korea', 'South Korea spill, 2007']
const KARACHI = ['https://pmc.ncbi.nlm.nih.gov/articles/PMC1484477/', 'Study of the 2003 tanker spill in Karachi, Pakistan', 'Karachi spill, 2003']
const KALAMAZOO = ['https://www.epa.gov/system/files/documents/2025-04/enbridge-fosc-report-20160407-241pp.pdf#page=154', 'U.S. EPA report on the 2010 Kalamazoo River spill', 'Michigan spill, 2010']
const GULF = ['https://cclapp.github.io/ChrisClapp.org/Files/Manuscripts/Cano-Urbina,%20Clapp%20&%20Willardsen%20-%20The%20Effects%20of%20the%20BP%20Deepwater%20Horizon%20Oil%20Spill%20on%20Housing%20Markets.pdf', 'Study of home prices after the 2010 BP spill', 'BP spill, 2010']
export const ON_SHORE = 0.1   // miles; the Karachi study compared homes on the oiled shore with homes 2 km (1.2 miles) away
const money = (v) => (v >= 1e6 ? `$${(v / 1e6).toFixed(1).replace(/\.0$/, '')} million` : `$${(Math.round(v / 1000) * 1000).toLocaleString('en-US')}`)

/** The effects that fit a home whose nearest oiled shore is this close: [name, full text, source, short text for the mouseover].
 * value = assessed land + building, dollars. */
export function effectsFor(miles, value, home = true) {
  const out = []
  if (miles <= ON_SHORE) out.push(['Feeling sick within weeks', '<b>64%</b> of people in homes on the oiled shore had headaches, and <b>52%</b> had sore throats. In homes 1.2 miles away, 22% had each.', KARACHI, '64% had headaches, 22% farther away'])
  if (miles <= 0.7) {
    out.push(['Asthma', 'Within 0.7 miles of the oiled shore, <b>22%</b> of men and <b>20%</b> of women had it. More than 14 miles away, 9% and 8% did.', KOREA, '22% of men had it, 9% far away'])
    out.push(['Trauma and depression', 'About <b>1 in 3</b> people within 0.7 miles had signs of post-traumatic stress. More than 14 miles away, fewer than 1 in 20 did. Depression was also more common.', KOREA, 'about 1 in 3 people, fewer than 1 in 20 far away'])
    out.push(['Being told to leave', 'After a pipeline spilled Canadian heavy oil in Michigan, about <b>61 homes</b> near the river were advised to leave for about three weeks because of benzene in the air. The report sets no distance.', KALAMAZOO, 'about 61 homes, for three weeks'])
  } else {
    out.push(['Asthma', 'From 0.7 to 2.6 miles away, <b>15%</b> of men and <b>12%</b> of women had it. More than 14 miles away, 9% and 8% did.', KOREA, '15% of men had it, 9% far away'])
    out.push(['Trauma', 'About <b>7%</b> of people from 0.7 to 2.6 miles away had signs of post-traumatic stress. More than 14 miles away, 3% to 5% did.', KOREA, 'about 7% of people, 3% to 5% far away'])
  }
  if (!home) return out   // the price study is of homes sold
  const [pct, zone] = miles <= 0.7 ? [7.5, '1 mile'] : [5.2, '5 miles']
  out.push(['Home value', `Home prices in ZIP codes within ${zone} of the coast were about <b>${pct}%</b> lower than expected, and stayed lower for about five years.${value ? ` The same drop here would be about <b>${money((value * pct) / 100)}</b>, based on the county’s value of ${money(value)}.` : ''}`, GULF, `${pct}% lower for about five years`])
  return out
}

/** The closest band with oil on a shore: by our best estimate, or else in any test. The card and the mouseover both use it. */
export function nearestOil(sc, { lat, lng }) {
  const near = [ON_SHORE, 0.7, 2.6].map((miles) => ({ miles, ...placeStats(sc, { lat, lng, miles }) }))
  return near.find((n) => n.best != null) || near.find((n) => n.hits) || null
}
/** The same effects in one line each, for the mouseover. Its links cannot be clicked, so it names the spill studied. */
export const effectsPreview = (miles, styles, home) => `<ul class="${styles.lotPreview}">${effectsFor(miles, 0, home).map(([h, , [, , spill], brief]) => `<li><b>${h}:</b> ${brief} <span>(${spill})</span></li>`).join('')}</ul>`

/** A home is listed here, or (B.C. private lots) there may be one. Elsewhere only the findings about people nearby are shown. */
export const mayHaveHome = (p, home) => !!home || !!(p.bc && !p.public)

export function lotCard({ p, at, home, value, from, lngLat, sc, esc, styles, alsoDays }) {
  const hit = nearestOil(sc, lngLat)
  const name = at.length ? esc(at[0]) + (at.length > 1 ? ` and ${at.length - 1} more` : '') : 'Lot with no address'
  const foot = `<p class="${styles.lotFoot}">${p.acres ? `${Math.round(p.acres * 100) / 100} acres. ` : ''}${esc(lotName(p))}, <a href="${from.href}" target="_blank" rel="noopener noreferrer">${from.who}</a>${from.link ? `. <a href="${esc(from.link)}" target="_blank" rel="noopener noreferrer">See this property’s county page</a>` : ''}</p>`
  const wrap = (b) => `<div class="${styles.place} ${styles.lot}"><b class="${styles.placeName}">${name}</b>${b}${foot}</div>`
  if (!hit) return wrap(`<p>No oil landed within 2.6 miles of here in any of our ${sc.members} tests of this spill.</p>`)
  const when = hit.miles === ON_SHORE ? 'on this shore' : `on a shore within ${hit.miles} miles`
  const lead = hit.best != null
    ? `<p><b class="${styles.lotHour}">Hour ${hit.best}</b>${alsoDays(hit.best)} oil lands ${when}. That is our best estimate.</p>`
    : `<p>Oil might not get close. But it landed ${when} in <b>${hit.hits} of our ${sc.members} tests</b>.</p>`
  const lived = mayHaveHome(p, home)
  const rows = effectsFor(hit.miles, value, lived).map(([h, t, [url, src]]) => `<li><b>${h}</b><span>${t}</span><a href="${url.replace(/&/g, '&amp;')}" target="_blank" rel="noopener noreferrer">${src}</a></li>`).join('')
  // the province's open lot map does not say what is on a lot
  const about = !lived ? `<p>${p.bc ? 'This is public land.' : 'The county does not list a home on this lot.'} These studies are about people living this close.</p>` : !p.bc ? '' : `<p>${p.units > 1 ? `This lot is split into ${p.units} units, such as condos, shops or offices.` : 'The province’s lot map does not say if there is a home here.'} If people live here, this is what the studies found.</p>`
  return wrap(`${lead}${about}<b class="${styles.lotHead}">${lived ? 'What past spills did to homes this close' : 'What past spills did to people living this close'}</b><ul>${rows}</ul>
    <p class="${styles.lotFoot}">These were other spills, in other places. They do not tell us what will happen here. In South Korea, the people living closest also did the most cleanup work, so distance may not be the only cause.</p>`)
}

let open = null
export function closeLot() { open?.remove(); open = null }
export function openLot(map, args) {
  closeLot()
  open = new mapboxgl.Popup({ maxWidth: '330px', focusAfterOpen: false }).setLngLat(args.lngLat).setHTML(lotCard(args)).addTo(map)
  keepPopupOnMap(open, { bottomReserve: () => clearOfBars(map) })
}
