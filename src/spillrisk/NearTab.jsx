// The place card's "Shore and water" tab (Josh 2026-12-27: "the homeowner should know" if eelgrass, kelp or salmon habitat
// offshore is hit): each habitat within a mile, how much oil reaches, when, and what oil did to it before. Then what we hold on the lot.
import { useEffect, useState } from 'react'
import { elapsed } from './elapsed.js'
import { amountAt, num, unitWord } from './scenarioData.js'
import { loadLots, loadNear, tally, within } from './nearby.js'
import { Src, THEMES } from './impactDesigns/model.jsx'
import { Icon } from './impactDesigns/mini.jsx'
import { useLit } from './habitatShapes.js'
import c from './placeCard.module.css'

// What oil did in past spills and tests: [line, ...sources]. Each was checked against the wider research, not one spill
// (Josh 2026-12-27, after an eelgrass line that leaned on a single mild case): docs/SPILLRISK_HARM_EVIDENCE.md. Do not add a line without that check.
const BOEM = (page, what) => [`https://espis.boem.gov/final%20reports/BOEM_2021-048.pdf#page=${page}`, `U.S. Bureau of Ocean Energy Management, review of oil spill studies, 2021 (${what})`]
const HARM = {
  orca: ['Two orca groups lost 33% and 41% of their whales in the year and a half after the Exxon Valdez spill. The cause was never proven.', ['https://response.restoration.noaa.gov/node/413', 'NOAA'], ['https://pmc.ncbi.nlm.nih.gov/articles/PMC3545487/', 'study of possible causes, 2013']],
  kelp: ['Oil stuck to kelp stalks after a 1985 tanker spill at Port Angeles. After a 1991 spill off Cape Flattery, the worst-hit kelp bleached and was dying.', BOEM(112, 'kelp')],
  herring: ['Even a trace of crude oil can harm the hearts of baby herring. After a 2007 spill, eggs in the shallows died.', ['https://pmc.ncbi.nlm.nih.gov/articles/PMC4561892/', 'NOAA-led study of herring and salmon, 2015'], ['https://pmc.ncbi.nlm.nih.gov/articles/PMC3258612/', 'study of the 2007 San Francisco Bay spill']],
  eelgrass: ['Oil can burn the leaves and kill the plants. Lightly oiled beds may grow back within a year or two. Heavy oil can do damage that lasts for years.', BOEM(116, 'seagrass'), ['https://doi.org/10.1016/S0025-326X(97)00184-7', 'eelgrass after the Exxon Valdez spill, 1998']],
  salmon: ['In tests, thinned heavy oil from Canada harmed the hearts of young sockeye salmon. At the highest dose, they swam worse.', ['https://doi.org/10.1002/etc.3533', 'study of diluted bitumen and young sockeye, 2017'], ['https://pmc.ncbi.nlm.nih.gov/articles/PMC4561892/', 'NOAA-led study of herring and salmon, 2015']],
  beach: ['In tests, crude oil killed eggs of capelin, a kind of smelt that also spawns on beaches. The eggs of a kind of sand lance were hardier.', ['https://doi.org/10.1016/j.aquatox.2011.09.022', 'capelin egg study, 2012'], ['https://doi.org/10.1016/j.jhazmat.2024.133814', 'sand lance (sandeel) egg study, 2024']],
  shellfish: ['A 5,000-gallon spill in Penn Cove, near Whidbey Island, closed shellfish harvest in 2012.', ['https://wdfw.wa.gov/news/wdfw-plants-oysters-compensate-lost-shellfish-harvesting-2012-oil-spill-penn-cove', 'Washington Department of Fish and Wildlife']],
}
const SHORT = { orca: 'Orca habitat', herring: 'Herring spawning', salmon: 'Young Chinook salmon habitat', shellfish: 'Shellfish areas' }
const ORDER = ['kelp', 'eelgrass', 'herring', 'salmon', 'beach', 'shellfish', 'orca', 'protected', 'shore']
const FORMS = { FB: 'Feeder bluff', HFB: 'Feeder bluff (old, now blocked)', PFB: 'Feeder bluff', FBE: 'Feeder bluff', HFBE: 'Feeder bluff (old, now blocked)', BAB: 'Barrier beach', TZ: 'Transport zone', ART: 'Built by people', 'Rocky Shoreline': 'Rocky shore', 'Pocket Beach': 'Pocket beach', 'Embayments - Lagoon': 'Lagoon', 'Embayments - Estuary': 'Estuary' }
/** Small amounts keep one decimal: "1.1 acres", "1 acre" */
const amt = (x, unit) => { const t = x > 0 && x < 0.05 ? '<0.1' : unit === 'acres' && x < 9.95 ? x.toFixed(1).replace(/\.0$/, '') : num(x, unit); return [t, t === '1' ? unitWord(unit).replace(/s$/, '') : unitWord(unit)] }
const NOUN = { orca: 'orca habitat', kelp: 'kelp', herring: 'herring spawning grounds', eelgrass: 'eelgrass', salmon: 'young Chinook salmon habitat', beach: 'smelt and sand lance beaches', shellfish: 'shellfish areas', protected: 'protected shoreline', shore: 'shoreline' }
/** How much is mapped within the circle, said in full (Josh 2026-12-27): "There are 6.4 miles of shoreline within 2.6 miles of this property" */
const share = (r, miles, here) => {
  const [all, unit] = amt(r.total, r.unit), what = NOUN[r.t.id], near = `within ${mi(miles)} of ${here}`
  return amt(r.end.mid, r.unit)[0] === all ? `That is all of the ${what} ${near}` : `There ${all === '1' ? 'is' : 'are'} ${all.replace('<', 'less than ')} ${unit} of ${what} ${near}`
}
const usd = (v) => `$${Math.round(v).toLocaleString('en-US')}`
const feet = (v) => `${Math.round(v).toLocaleString('en-US')} feet`
const mi = (m) => (m === 1 ? '1 mile' : `${m} miles`)

/** Every habitat mapped within `miles`, as the page's rows */
function habitats(near, sc, place, miles) {
  const inside = within(place, miles)
  const region = tally(near, sc, ['shore-all'], inside).total ? 'sjc' : tally(near, sc, ['wa-shore-all'], inside).total ? 'wa' : 'bc'
  return ORDER.map((id) => {
    const t = THEMES.find((x) => x.id === id), ids = [t.main.wa, t.main.bc].filter(Boolean)
    // B.C. maps herring by miles of shore, Washington by acres: never one sum
    let r = tally(near, sc, id === 'herring' ? [t.main.wa] : ids, inside)
    if (id === 'herring' && !r.total) r = tally(near, sc, [t.main.bc], inside)
    return { t, region, ...r, end: amountAt(r.by_hour, Infinity), first: r.by_hour.find((b) => b[1] > 0)?.[0] ?? null }
  }).filter((r) => r.total > 0.005)
}

export default function NearTab({ place, sc, h, lot }) {
  const [near, setNear] = useState(null), [bad, setBad] = useState(false), [open, setOpen] = useState(null), [lots, setLots] = useState(null), [lit, setLit] = useState(null)
  useLit(lit, lit && THEMES.find((x) => x.id === lit).name)
  const county = lot?.from?.who === 'San Juan County'
  useEffect(() => { let on = true; setNear(null); setBad(false); loadNear(sc).then((n) => on && setNear(n)).catch(() => on && setBad(true)); return () => { on = false } }, [sc])
  useEffect(() => { let on = true; if (county) loadLots().then((d) => on && setLots(d)).catch(() => {}); return () => { on = false } }, [county])
  const view = near && (() => {
    for (const miles of place.miles > 0.5 ? [place.miles] : [1, 2.6]) { const rows = habitats(near, sc, place, miles); if (rows.some((r) => r.end.hi > 0) || miles !== 1) return { miles, rows } }
  })()
  const here = lot ? 'this property' : 'this spot'
  const hit = view?.rows.filter((r) => r.end.hi > 0) || [], safe = view?.rows.filter((r) => !(r.end.hi > 0)) || []
  return (
    <>
      <div className={c.nearHead}>{bad ? 'The habitat list did not load. Try again.' : !view ? 'Loading…' : hit.length ? <>What oil reaches near {here} <small>within {mi(view.miles)}, by {elapsed(sc.hours.length - 1)} after the spill</small></> : `Oil reaches no mapped habitat within ${mi(view.miles)} of ${here}.`}</div>
      <ul className={c.near}>
        {hit.map((r) => {
          const { t } = r, up = r.first == null   // our best estimate is none, but some tests got there
          const harm = HARM[t.id], [big, unit] = amt(up ? r.end.hi : r.end.mid, r.unit), wait = r.first == null ? null : r.first - h
          return (
            <li key={t.id}>
              <span className={c.nearIcon}><Icon t={t} hit /></span>
              <div className={c.nearText}><b>{SHORT[t.id] || t.name}</b>
                <em>{wait == null ? `Oil reached it in ${r.tests} of our ${sc.members} tests` : wait > 0 ? `Oil reaches it in ${elapsed(wait)}` : 'Oil has reached it'}</em>
                </div>
              <div className={c.nearNum}><b>{big}</b><span>{unit}{up && ' at most'}</span></div>
              <button type="button" className={c.i} aria-expanded={open === t.id} aria-label={`Where this comes from: ${t.name}`} onClick={() => setOpen(open === t.id ? null : t.id)}>i</button>
              <div className={c.nearMore}>{harm && <p>{harm[0]}</p>}<small>{share(r, view.miles, here)}.</small>
                <button type="button" className={c.nearShow} aria-pressed={lit === t.id} onClick={() => setLit(lit === t.id ? null : t.id)}><i />{lit === t.id ? 'Hide from map' : 'Show on map'}</button></div>
              {open === t.id && <div className={c.nearSrc}>{harm && <>Harm: {harm.slice(1).map(([href, who], i) => <span key={href}>{i > 0 && '; '}<a href={href} target="_blank" rel="noopener noreferrer">{who}</a></span>)}<br /></>}Map: <Src theme={t.id} region={r.region} /><br />{t.why}</div>}
            </li>
          )
        })}
      </ul>
      {safe.length > 0 && hit.length > 0 && <p className={c.nearNote}>Also nearby, but oil did not reach it: {safe.map((r) => (SHORT[r.t.id] || r.t.name).toLowerCase()).join(', ')}.</p>}
      {lot && <Lot lot={lot} row={county ? lots?.lots[lot.p.apn] : null} forms={lots?.forms} />}
    </>
  )
}

function Lot({ lot, row, forms }) {
  const { p, value, home, from } = lot, [, , front, away, form, armor, docks] = row || []
  const facts = [
    ['Lot size', p.acres ? `${Math.round(p.acres * 100) / 100} acres` : null],
    ['Assessed value', value ? usd(value) : null],
    ['Home', p.bc ? (p.public ? 'Public land' : p.units > 1 ? `${p.units} units` : null) : home ? 'Yes' : 'None listed'],
    ['Waterfront', front ? feet(front) : null], ['Distance to shore', !front && away > 0 ? feet(away) : null],
    ['Kind of shore', form == null ? null : FORMS[forms[form]]], ['Seawall or other armor', armor ? feet(armor) : null], ['Docks', docks || null],
    [p.bc ? 'Lot number' : 'Parcel number', p.bc ? p.pid : p.apn],
  ].filter(([, v]) => v)
  return (
    <div className={c.lotFacts}><h4>This property</h4>
      <dl>{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <small>Source: <a href={from.link || from.href} target="_blank" rel="noopener noreferrer">{from.who}</a>{(form != null || armor || docks) && <>, <a href="https://sanjuans.org/our-work/shoreline-science-and-mapping" target="_blank" rel="noopener noreferrer">Friends of the San Juans</a> (shore, armor, docks)</>}</small>
    </div>
  )
}
