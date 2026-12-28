// PROTOTYPES (Josh 2026-12-26: "show me at least four design options" for the impacts). Localhost only: SpillriskApp loads this
// folder in dev builds only. Shared by the five designs: the themes, their rows per region, and small pieces.
import { useLit } from '../habitatShapes.js'
import { after as when, elapsed } from '../elapsed.js'
import { useChartTip } from '../../components/ChartTip.jsx'
import { amountAt, couldBe, num, unitWord } from '../scenarioData.js'
export { couldBe, num }
import { FRIENDS_LOGO, FRIENDS_PAGE } from '../../permits/habitat.js'
import * as S from '../spillriskSources.js'
import s from './designs.module.css'

import { OIL, ASHORE } from '../shoreColors.js'
export { ASHORE, OIL }
const IMG = '/friends/reports/shoreline-images/'
export const GUIDE = '/friends/reports/living-with-the-shoreline.html'

// Colors checked in this order with the dataviz palette validator on #0c1622 (kelp, herring, eelgrass, beach, salmon)
export const THEMES = [
  { id: 'orca', crop: [1, '70% 50%'], by: 'Andrew Reding', name: 'Southern Resident orca critical habitat', color: '#8fd3ee', oil: OIL, img: '/stories/friends/j26-lime-kiln.jpg', main: { sjc: 'orca', wa: 'wa-orca', bc: 'bc-orca' }, extra: {},
    why: 'Southern Resident orcas are endangered. U.S. and Canadian law mark this as water they need to survive. They come here to hunt salmon, mostly Chinook.', whySrc: [S.NMFS_CH_URL, 'NOAA Fisheries'] },
  { id: 'kelp', crop: [1.5, '60% 100%'], by: 'Chris Teren', name: 'Kelp', color: '#2bb3a3', oil: OIL, img: 'kelp.jpg', main: { sjc: 'kelp', wa: 'wa-kelp', bc: 'bc-kelp' }, extra: {},
    why: 'Kelp shelters young rockfish, crabs, urchins, octopuses and many other animals. Seals, whales, birds and fish find food there.' },
  { id: 'herring', crop: [2.1, '35% 100%'], by: 'West Howland', name: 'Herring spawning grounds', color: '#9a7bea', oil: OIL, img: 'eelgrass.jpg', main: { sjc: 'herring', wa: 'wa-herring', bc: 'bc-herring' }, extra: { sjc: ['fish-herr'] }, aside: { bc: 'length of shore' },
    aside2: { bc: 'B.C. maps herring spawning as miles of shore, not as an area. So do not compare it with the acres in Washington.' },
    why: 'Herring lay sticky eggs on eelgrass and seaweed. Bigger fish, seabirds, seals and whales eat these small fish.' },
  { id: 'eelgrass', crop: [2, '95% 92%'], by: 'West Howland', name: 'Eelgrass', color: '#7fa83a', oil: OIL, img: 'eelgrass.jpg', main: { sjc: 'eelgrass', wa: 'wa-eelgrass', bc: 'bc-eelgrass' }, extra: { bc: ['bc-eelgrass-beds'] },
    why: 'Eelgrass feeds and shelters young fish and shellfish. Fish eggs grow on its long blades, and birds feed there.' },
  { id: 'salmon', crop: [1.75, '55% 88%'], by: '', name: 'Juvenile Chinook Salmon Shoreline Habitat', color: '#4f93e6', oil: ASHORE, img: 'salmon.jpg', main: { wa: 'fish-ck', sjc: 'fish-ck' }, only: { wa: 'San Juan County only' }, extra: { sjc: ['fish-chum', 'fish-pk', 'fish-hex'] },
    why: 'These are the shores rated highest priority for young Chinook salmon. Young salmon feed, grow and hide from predators along these shores on their way to the ocean. Our local orcas, the Southern Residents, need grown salmon for food.' },
  { id: 'beach', crop: [1.25, '60% 60%'], by: 'Andrew Reding', name: 'Smelt & sand lance beaches', color: '#d06a9c', oil: ASHORE, img: 'forage-fish.jpg', main: { sjc: 'forage-doc', wa: 'wa-forage' }, extra: { sjc: ['forage-pot', 'fish-smelt', 'fish-lance'] },
    why: 'Two small fish, surf smelt and sand lance, leave their eggs in the sand and small gravel high on the beach. Chinook and coho salmon, seabirds and minke whales eat the fish.' },
  { id: 'shellfish', crop: [1, '50% 50%'], by: '', name: 'Shellfish growing areas', color: '#dfe4ee', oil: OIL, img: 'clean-water.jpg', main: { sjc: 'shellfish', wa: 'wa-shellfish' }, extra: {},
    why: 'These are waters where the state lets businesses and Tribes grow and gather clams, oysters and mussels to sell. We count only areas open to harvest for all or part of the year.', whySrc: [S.WA_SHELLFISH_URL, 'Washington State Department of Health'] },
  { id: 'shore', crop: [1, '50% 50%'], by: '', name: 'All shoreline', color: '#94a3b8', oil: ASHORE, img: 'feeder-bluffs.jpg', main: { sjc: 'shore-all', wa: 'wa-shore-all', bc: 'bc-shore-all' }, extra: 'types',
    why: 'Sand and gravel fall from bluffs, and moving water carries them along the shore to build beaches. Small beaches between rocky points get their sand from the bank behind them.' },
  { id: 'protected', crop: [1.1, '50% 20%'], by: 'Chris Teren', name: 'Protected shoreline', color: '#3f9d5a', oil: ASHORE, img: 'preserve.jpg', main: { sjc: 'protected-shore', wa: 'wa-protected-shore', bc: 'bc-protected-shore' }, extra: { sjc: ['protected-water'], wa: ['wa-protected-water'] },
    why: 'This is shore along parks, wildlife refuges, preserves and other land that is managed for nature.', whySrc: [S.PADUS_URL, 'U.S. Geological Survey'] },
]
for (const t of THEMES) t.main.map = `map-${t.id}`   // counted in the browser: mapView.js
export const themeOf = (id) => THEMES.find((t) => t.id === id)
export const HABITATS = THEMES.filter((t) => t.id !== 'shore' && t.id !== 'protected')
export const REGIONS = [
  { id: 'map', name: 'Current map', short: 'Current map', note: 'changes as you move it' },
  // San Juan County is part of Washington's numbers (Josh 2026-12-26), so the two match while only the county has oil
  { id: 'sjc', name: 'San Juan County', short: 'San Juan County', at: [-123.02, 48.57, 9.3], note: 'part of Washington State' },
  { id: 'wa', name: 'Washington State', short: 'WA State', at: [-123.4, 48.3, 7.7] },
  { id: 'bc', name: 'Southern British Columbia', short: 'B.C.', at: [-123.9, 48.75, 7.8] },
]
const link = (href, text) => <a className={s.link} href={href} target="_blank" rel="noopener noreferrer">{text}</a>
export const SOURCE = {
  orca: { sjc: link(S.NMFS_CH_URL, 'NOAA Fisheries'), wa: link(S.NMFS_CH_URL, 'NOAA Fisheries'), bc: link(S.DFO_CH_URL, 'Fisheries and Oceans Canada') },
  protected: { sjc: link(S.PADUS_URL, 'PAD-US 4.1, USGS'), wa: link(S.PADUS_URL, 'PAD-US 4.1, USGS'), bc: link(S.BC_PARKS_URL, 'B.C. government') },
  kelp: { sjc: 'f', wa: link(S.WA_KELP_URL, 'Washington DNR'), bc: link(S.BC_KELP_URL, 'B.C. government') },
  herring: { sjc: 'f', wa: link(S.WA_SPAWNING_URL, 'WDFW'), bc: link(S.BC_HERRING_URL, 'B.C. government') },
  eelgrass: { sjc: 'f', wa: link(S.WA_SHOREZONE_URL, 'Washington DNR'), bc: link(S.BC_EELGRASS_BANDS_URL, 'ShoreZone') },
  salmon: { sjc: link(S.FISH_USE_URL, 'Beamer & Fresh 2012'), wa: link(S.FISH_USE_URL, 'Beamer & Fresh 2012') },
  beach: { sjc: 'f', wa: link(S.WA_SPAWNING_URL, 'WDFW') },
  shellfish: { sjc: link(S.WA_SHELLFISH_URL, 'Washington Department of Health'), wa: link(S.WA_SHELLFISH_URL, 'Washington Department of Health') },
  shore: { sjc: 'f', wa: <>{link(S.WA_SHORE_TYPES_URL, 'Beach Strategies')}, {link(S.WA_SHOREZONE_URL, 'ShoreZone')}</>, bc: link(S.BC_SHOREZONE_URL, 'ShoreZone') },
}
/** What to say where a place has no row: nobody mapped it there, or none of it is in view */
export const noneIn = (region) => (region === 'map' ? 'none mapped here' : 'no data')
export function Src({ theme, region }) {
  if (region === 'map') return <><Src theme={theme} region="wa" /> <Src theme={theme} region="bc" /></>
  const x = SOURCE[theme]?.[region]
  if (!x) return null
  const friends = <><img src={FRIENDS_LOGO} alt="" className={s.logo} />{link(FRIENDS_PAGE, 'Friends of the San Juans')}</>
  return <span className={s.src}>{x === 'f' ? friends : region === 'wa' && SOURCE[theme].sjc === 'f' ? <>{friends}, {x}</> : x}</span>
}
export const Why = ({ t }) => <p className={s.why}>{t.why} <a className={s.link} href={t.whySrc?.[0] || GUIDE} target="_blank" rel="noopener noreferrer">{t.whySrc?.[1] || 'Living with the Shoreline'}</a></p>
/** The photo cropped to its subject; credit names the photographer the crop may cut off. */
export const Photo = ({ t }) => <img src={t.img[0] === '/' ? t.img : IMG + t.img} alt="" title={credit(t)} style={{ transform: `scale(${t.crop[0]})`, transformOrigin: t.crop[1] }} />
export const credit = (t) => `Photo: ${t.by ? `${t.by}, ` : ''}Friends of the San Juans`

// ─── Numbers ───
export const unitOf = (r) => unitWord(r.unit)
/** A few words beside a habitat's name where one region is mapped differently */
export const asideOf = (t, region) => t.only?.[region] || t.aside?.[region]
/** Miles and acres lead, the share comes second (Josh 2026-12-26): lead "417 acres", rest "54% of 772" */
export const leadOf = (r, h) => `${num(r.at(h).mid, r.unit)} ${unitOf(r)}`
export const restOf = (r, h) => { const up = couldBe(r.at(h), r.unit); return up ? `could be up to ${up}` : `${pctText(r.f(h))} of ${num(r.total, r.unit)}` }
/** "417 of 772 acres (54%)", or "0 miles (could be up to 61)" when only some tests reach it (Josh 2026-12-26) */
export const amountOf = (r, h) => { const a = r.at(h), up = couldBe(a, r.unit); return up ? `${num(a.mid, r.unit)} ${unitOf(r)} (could be up to ${up})` : `${num(a.mid, r.unit)} of ${num(r.total, r.unit)} ${unitOf(r)} (${pctText(r.f(h))})` }
export const pctText = (f) => (f <= 0 ? '0%' : f < 0.005 ? '<1%' : `${Math.round(f * 100)}%`)
export { after as when } from '../elapsed.js'
/** "30 hours", then "12 days 11 hours", as on the spill clock */
export { elapsed } from '../elapsed.js'
export const cap = (t) => t[0].toUpperCase() + t.slice(1)

/** One row (layer × this scenario): at(h) = {mid, lo, hi} in its unit, f(h) = share of everything mapped. first = null if never. */
export function rowOf(index, sc, id) {
  const layer = index.shoreline.find((l) => l.id === id)
  if (!layer) return null
  const by = sc.shoreline.find((x) => x.id === id)?.by_hour || []
  const mid = by.find((b) => b[1] > 0)
  return { ...layer, by, first: by[0]?.[0] ?? null, firstMid: mid ? mid[0] : null, at: (h) => amountAt(by, h), f: (h) => amountAt(by, h).mid / (layer.total || 1) }
}
export const mainRow = (index, sc, t, region) => (t.main[region] ? rowOf(index, sc, t.main[region]) : null)
export function extraRows(index, sc, t, region) {
  const ids = t.extra === 'types' ? index.shoreline.filter((l) => l.region === region && (l.section === 'form' || l.section === 'coast') && l.id !== t.main.shore && !l.id.endsWith('shore-all')).map((l) => l.id) : t.extra[region] || []
  return ids.map((id) => rowOf(index, sc, id))
}
export const tipOf = (r, h, name) => {
  const a = r.at(h), u = unitOf(r)
  return { head: `${name || r.name}, by ${when(h)}`, rows: [
    { color: OIL, label: 'Best estimate', value: `${num(a.mid, r.unit)} ${u} · ${pctText(a.mid / (r.total || 1))}`, on: true },
    { label: 'Could be', value: `${num(a.lo, r.unit)} to ${num(a.hi, r.unit)} ${u}` },
  ], foot: `${r.what ? `${r.what} ` : ''}Out of ${num(r.total, r.unit)} ${u} ${r.region === 'map' ? 'in this view' : 'on our map'}${r.first == null ? ' · oil never gets here' : ` · oil could get here as early as ${when(r.first)}`}` }
}

// ─── Shared pieces ───
export function RegionTabs({ region, onRegion }) {
  return <div className={s.tabs} role="tablist">{REGIONS.map((r) => <button key={r.id} type="button" role="tab" aria-selected={r.id === region} className={r.id === region ? s.tabOn : s.tab} onClick={() => onRegion(r.id)}>{r.short}</button>)}</div>
}
/** Share of what is mapped: the band runs from the lowest to the highest run, the bright bar is the middle one. */
export function RangeBar({ r, h, color, name }) {
  const tip = useChartTip(), a = r.at(h), p = (x) => `${(x / r.total) * 100}%`
  return (
    <div className={s.range} {...tip(tipOf(r, h, name))}>
      <i style={{ width: p(a.mid), background: color }} />
      <b style={{ left: p(a.lo), width: p(a.hi - a.lo), background: color }} />
    </div>
  )
}
/** Growth over the whole scenario; click to go to an hour. */
export function Growth({ r, h, maxH, color, onSeek, height = 54 }) {
  const tip = useChartTip(), W = 100, H = 50
  const X = (t) => (t / maxH) * W, Y = (v) => H - (v / (r.by.at(-1)?.[3] || 1)) * (H - 3)
  const line = (c) => { let d = `M0 ${H}`, y = H; for (const b of r.by) { const n = Y(b[c]); d += `L${X(b[0])} ${y}L${X(b[0])} ${n}`; y = n } return `${d}L${W} ${y}` }
  const hourAt = (e) => { const b = e.currentTarget.getBoundingClientRect(); return Math.max(0, Math.min(maxH, Math.round(((e.clientX - b.left) / b.width) * maxH))) }
  const move = (e) => tip(tipOf(r, hourAt(e))).onPointerMove?.(e)
  if (!r.by.length) return <div className={s.quiet}>Oil never got here in any of our tests.</div>
  return (
    <svg className={s.growth} style={{ height }} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" onPointerMove={move} onPointerLeave={(e) => tip({}).onPointerLeave?.(e)} onClick={(e) => onSeek(hourAt(e))}>
      <rect width={W} height={H} fill="transparent" />
      <path d={`${line(3)}L${W} ${H}Z`} fill={color} opacity=".22" /><path d={`${line(2)}L${W} ${H}Z`} fill="#0c1622" opacity=".55" />
      <path d={line(1)} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" />
      <line x1={X(h)} x2={X(h)} y1="0" y2={H} stroke="#fff" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}
export function TypeList({ rows, h, color }) {
  const sorted = [...rows].sort((a, b) => b.f(h) - a.f(h))
  return sorted.length > 0 && <div className={s.types}>{sorted.map((r) => <div key={r.id}><span title={r.what}>{r.name}</span><RangeBar r={r} h={h} color={color} /><em>{leadOf(r, h)} <small>({couldBe(r.at(h), r.unit) ? restOf(r, h) : pctText(r.f(h))})</small></em></div>)}</div>
}
/** The deeper look at one theme: why it matters, each place on its own, growth, and what it is made of. */
export function Detail({ t, region, onRegion, index, sc, h, maxH, onSeek, noPhoto }) {
  const r = mainRow(index, sc, t, region), extra = extraRows(index, sc, t, region)
  return (
    <div className={s.detail}>
      <div>
        {!noPhoto && <><div className={s.photo}><Photo t={t} /></div><div className={s.credit}>{credit(t)}</div></>}
        <LitKey t={t} />
        <Why t={t} />
      </div>
      <div>
        {REGIONS.map((g) => {
          const x = mainRow(index, sc, t, g.id), a = x?.at(h)
          return (
            <button key={g.id} type="button" className={g.id === region ? s.placeOn : s.place} onClick={() => onRegion(g.id)}>
              <span>{g.name}{(t.only?.[g.id] || g.note) && <small> ({t.only?.[g.id] ? `mapped in ${t.only[g.id]}` : g.note})</small>}</span>{x ? <em><b>{num(a.mid, x.unit)}</b> of {num(x.total, x.unit)} {unitOf(x)} ({couldBe(a, x.unit) ? `could be up to ${couldBe(a, x.unit)}` : pctText(x.f(h))})</em> : <em>{g.id === 'map' ? 'none mapped here' : 'no data found'}</em>}
              {x && <RangeBar r={x} h={h} color={t.oil} name={`${t.name}, ${g.name}`} />}
            </button>
          )
        })}
      </div>
      <div>
        {r ? <><div className={s.small}>{r.name}, {REGIONS.find((g) => g.id === region).name}. {r.first == null ? '' : <>Oil could get here as early as <b>{when(r.first)}</b>.</>} <Src theme={t.id} region={region} />{t.aside2?.[region] && <> {t.aside2[region]}</>}</div>
          <Growth r={r} h={h} maxH={maxH} color={t.oil} onSeek={onSeek} height={60} /><div className={s.axis}><span>spill</span><span>{elapsed(maxH)}</span></div><p className={s.small}><RangeKey color={t.oil} /></p></> : <div className={s.quiet}>{region === 'map' ? 'We have none mapped in this view. Move the map to look elsewhere.' : 'No one has mapped this here yet, as far as we know.'}</div>}
        <TypeList rows={extra} h={h} color={t.oil} />
      </div>
    </div>
  )
}
export const RangeKey = ({ color = ASHORE }) => <span className={s.key}><i style={{ background: color }} /> <span>best estimate</span> <b style={{ background: color }} /> <span>could be this low or high</span></span>
/** What the bright shapes on the map are, while a habitat is open */
export const LitKey = ({ t }) => { useLit(t.id, t.name); return <p className={s.lit}><i /> {t.name} on the map</p> }
/** Lovel's wording, final: do not edit (Josh 2026-12-26) */
export const Rights = () => (
  <div className={s.rights}><strong>Impacts that can’t be measured</strong>
    Impacts to the inherent, Aboriginal, Treaty, and reserved rights of First Nations and Tribes, which includes the lands, waters, cultural places, habitats, species, and other resources necessary for the meaningful exercise of those rights.</div>
)
