// What past spills did to homes this close to oiled shore (Josh 2026-12-27: property popups with cited effects).
// Every figure was read in the source it links to; notes in docs/SPILLRISK_LAND_IMPACTS.md. These are other spills, never a forecast for one home:
// say "in a past spill", keep the comparison group beside each number, and show nothing where no study fits.
import { placeStats } from './placePicker.js'

const KOREA = ['https://pmc.ncbi.nlm.nih.gov/articles/PMC3780322/', 'study of the 2007 tanker spill in South Korea', 'South Korea spill, 2007']
const KARACHI = ['https://pmc.ncbi.nlm.nih.gov/articles/PMC1484477/', 'study of the 2003 tanker spill in Karachi, Pakistan', 'Karachi spill, 2003']
const KALAMAZOO = ['https://www.epa.gov/system/files/documents/2025-04/enbridge-fosc-report-20160407-241pp.pdf#page=154', 'U.S. EPA report on the 2010 Kalamazoo River spill in Michigan', 'Michigan spill, 2010']
const GULF = ['https://cclapp.github.io/ChrisClapp.org/Files/Manuscripts/Cano-Urbina,%20Clapp%20&%20Willardsen%20-%20The%20Effects%20of%20the%20BP%20Deepwater%20Horizon%20Oil%20Spill%20on%20Housing%20Markets.pdf', 'study of home prices after the 2010 BP spill', 'BP spill, 2010']
const KIDS = ['https://doi.org/10.1016/j.envpol.2019.02.034', 'study of children after the 2007 South Korea spill']
const VALDEZ = ['https://doi.org/10.1176/ajp.150.10.1517', 'study of 13 Alaska towns after the Exxon Valdez spill']
const CONDOS = ['https://ideas.repec.org/a/uwp/landec/v89y2013iv1p614-631.html', 'study of Alabama beach condos after the 2010 BP spill']
const MARYLAND = ['https://www.mpamag.com/us/mortgage-industry/market-updates/how-long-are-home-prices-impacted-by-spills/97922', 'report on an Appraisal Journal study of a 2000 Maryland spill']
const DOT = ['https://cameochemicals.noaa.gov/chemical/11018', 'U.S. DOT Emergency Response Guidebook, 2024, crude oil']
const COUNTY = (page) => [`https://www.sjcmrc.org/media/fukkvpda/spill-conseq-assmnt-and-ertv-cost-eval-w-factsheet-sjc-final.pdf#page=${page}`, 'San Juan County oil spill study']
export const ON_SHORE = 0.1   // miles; the Karachi study compared homes on the oiled shore with homes 2 km (1.2 miles) away
const money = (v) => (v >= 1e6 ? `$${(v / 1e6).toFixed(1).replace(/\.0$/, '')} million` : `$${(Math.round(v / 1000) * 1000).toLocaleString('en-US')}`)

const LEFT = 0.5       // miles: how far the Michigan evacuation zone reached from the oiled water (docs/SPILLRISK_LAND_IMPACTS.md)

// San Juan County's outline, simplified: every county lot falls inside and no other home does (checked 2026-12-27)
const COUNTY_LINE = [[-123.248, 48.285], [-122.859, 48.371], [-122.771, 48.37], [-122.749, 48.381], [-122.734, 48.417], [-122.756, 48.48], [-122.74, 48.514], [-122.764, 48.601], [-122.748, 48.622], [-122.709, 48.65], [-122.703, 48.664], [-122.749, 48.723], [-122.81, 48.771], [-123.008, 48.831], [-123.008, 48.767], [-123.268, 48.694], [-123.219, 48.549], [-123.16, 48.454], [-123.115, 48.423]]
/** By place, not by lot: a spot picked while zoomed out has no lot yet, and must not show another figure than it does up close. */
export function inCounty({ lat, lng }) {
  let inside = false
  COUNTY_LINE.forEach(([x, y], i) => { const [a, b] = COUNTY_LINE.at(i - 1); if ((y > lat) !== (b > lat) && lng < ((a - x) * (lat - y)) / (b - y) + x) inside = !inside })
  return inside
}

/** The BP study's average drop, percent. It measured whole ZIP codes: 8.3 on the coast, 7.5 within 1 mile, 5.2 within 5 miles.
 * Every San Juan County ZIP code is on the coast, so its homes share one figure (Josh 2026-12-27). */
export const priceDrop = (miles, county) => (county ? 8.3 : miles <= 0.7 ? 7.5 : 5.2)

const NORMAL = '“Normal” is people in the same study who lived more than 14 miles from the oil.'

/** A row's fifth part is official guidance on the same thing: [one line, source]. The county study covers San Juan County lots only.
 * Never say the government sets half a mile for any spill: the guide's half mile is for a tank on fire. */
/** What could happen where the nearest oiled shore is this close: [what, how far from the oil, one short line, source].
 * Only what could happen, then the source (Josh 2026-12-27): no methods, no story of the old spill. value = assessed land + building, dollars. */
export function effectsFor(miles, value, home = true, likely = true, county = false) {   // likely = by our best estimate oil lands this close, not only in some tests
  const out = []
  if (miles <= LEFT) out.push([`${likely ? 'Likely' : 'Possible'} evacuation zone`, 'Within about half a mile', 'Benzene and other toxic fumes in the air. Based on a previous spill.', KALAMAZOO, [
    ['Federal guide: consider evacuating 1,000 feet downwind of a large spill, or half a mile if a tank is on fire.', DOT],
    ...(county ? [['County study: beachfront residents could be evacuated if oil fumes foul the air.', COUNTY(22)]] : []),
  ]])
  if (miles <= ON_SHORE) out.push(['Headaches and sore throats', 'On the oiled shore', '64% of people had headaches and 52% had sore throats.', KARACHI])
  if (miles <= 0.7) {
    out.push(['Higher asthma rates', 'Within 0.7 miles', `At least 2.5 times the normal rate. Men: 22%, normally 9%. Women: 20%, normally 8%. ${NORMAL}`, KOREA, [['Children living closest had more asthma symptoms for years after the same spill.', KIDS]]])
    out.push(['More trauma and depression', 'Within 0.7 miles', `Over 7 times the normal rate of trauma. Men: 33%, normally 5%. Women: 35%, normally 3%. ${NORMAL}`, KOREA, [['After the Exxon Valdez spill, the people it touched most were 2.9 times as likely to have PTSD.', VALDEZ]]])
  } else {
    out.push(['Higher asthma rates', '0.7 to 2.6 miles away', `About 1.6 times the normal rate. Men: 15%, normally 9%. Women: 12%, normally 8%. ${NORMAL}`, KOREA])
    out.push(['More trauma', '0.7 to 2.6 miles away', `Nearly 2 times the normal rate. Men: 7%, normally 5%. Women: 7%, normally 3%. ${NORMAL}`, KOREA])
  }
  if (!home) return out   // the price study is of homes sold
  const pct = priceDrop(miles, county), zone = `Average for ZIP codes ${county ? 'on the coast' : `within ${miles <= 0.7 ? '1 mile' : '5 miles'} of the coast`}`
  out.push(['Lower home prices', zone, `About ${pct}% lower for about five years after the BP spill, counting every single-family home in those ZIP codes, not only waterfront.${value ? ` The same drop here would be about <b>${money((value * pct) / 100)}</b>.` : ''}`, GULF,
    [['Beach condos in Alabama sold for 8.8% less in the months after the same spill.', CONDOS], ['After a smaller spill in Maryland, prices fell about 11%, then recovered within two years.', MARYLAND], ...(county ? [['County study: 4% to 10% lower within 0.3 miles of oiled shore, and 1.75% to 3.5% lower elsewhere on the same island.', COUNTY(34)]] : [])]])
  return out
}

/** The closest band with oil on a shore: by our best estimate, or else in any test. The card and the mouseover both use it. */
export function nearestOil(sc, { lat, lng }) {
  const near = [ON_SHORE, LEFT, 0.7, 2.6].map((miles) => ({ miles, ...placeStats(sc, { lat, lng, miles }) }))
  return near.find((n) => n.best != null) || near.find((n) => n.hits) || null
}

/** A home is listed here, or (B.C. private lots) there may be one. Elsewhere only the findings about people nearby are shown. */
export const mayHaveHome = (p, home) => !!home || !!(p.bc && !p.public)
