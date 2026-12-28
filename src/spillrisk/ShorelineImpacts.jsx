// "What the oil reaches" in miles and acres, hour by hour: Washington State (Friends' /shoreline layers in San Juan County plus
// the state's layers outside it), San Juan County on its own (a part of Washington's numbers) and B.C.'s open layers. One row per layer: the amount
// reached so far in the middle of the ten runs, the lowest and highest run, and its growth over the whole scenario.
import { after } from './elapsed.js'
import { LegendTurndown } from '../components/panel/index.js'
import { useChartTip } from '../components/ChartTip.jsx'
import { FRIENDS_LOGO, FRIENDS_LOGO_SRCSET, FRIENDS_PAGE } from '../permits/habitat.js'
import { BC_EELGRASS_BANDS_URL, BC_HERRING_URL, BC_KELP_URL, BC_PARKS_URL, BC_SHOREZONE_URL, DFO_CH_URL, NMFS_CH_URL, PADUS_URL, FISH_USE_URL, ISLANDS_TRUST_EELGRASS_URL, WA_KELP_URL, WA_SHORE_TYPES_URL, WA_SHOREZONE_URL, WA_SPAWNING_URL } from './spillriskSources.js'
import { amountAt, couldBe, num, unitWord } from './scenarioData.js'
import { OIL, ASHORE } from './shoreColors.js'
import styles from './SpillriskApp.module.css'

const W = 100, H = 28
const src = (href, text) => <a className={styles.srcLink} href={href} target="_blank" rel="noopener noreferrer">{text}</a>

const US_PROTECTED = { id: 'protected', label: 'Orca habitat and protected areas', note: <>Water counts once oil floats within about 1,800 feet. Shore counts once oil lands near it. {src(NMFS_CH_URL, 'NOAA Fisheries')}, {src(PADUS_URL, 'U.S. Geological Survey, PAD-US 4.1')}</> }
const SJC = [
  US_PROTECTED,
  { id: 'habitat', label: 'Habitat', note: <>Kelp, eelgrass and herring areas count once oil floats within about 1,800 feet. Beaches count only once oil lands near them. {src(FRIENDS_PAGE, 'Friends of the San Juans')}</> },
  { id: 'fish', label: 'Priority Shorelines for Fish', note: <>The shores rated highest priority for each kind of fish. They count once oil lands near them. {src(FISH_USE_URL, 'Beamer & Fresh 2012')}</> },
  { id: 'form', label: 'Kinds of shoreline', note: <>These count once oil lands near them. {src(FRIENDS_PAGE, 'Friends of the San Juans')}</> },
]
const WA = [
  US_PROTECTED,
  { id: 'habitat', label: 'Habitat', note: <>In San Juan County: {src(FRIENDS_PAGE, 'Friends of the San Juans')}. Everywhere else: the state’s surveys. Kelp, eelgrass and herring areas count once oil floats within about 1,800 feet. Beaches count only once oil lands near them. {src(WA_KELP_URL, 'Floating kelp')} (2020–2024; ocean coast, Strait of Juan de Fuca and three water reserves only) and {src(WA_SHOREZONE_URL, 'shoreline with eelgrass')} (1994–2000): Washington State Department of Natural Resources. {src(WA_SPAWNING_URL, 'Herring, smelt and sand lance spawning')}: Washington Department of Fish and Wildlife.</> },
  { id: 'form', label: 'Kinds of shoreline: Puget Sound and the Strait', note: <>These count once oil lands near them. {src(WA_SHORE_TYPES_URL, 'Beach Strategies, 2023')}</> },
  { id: 'coast', label: 'Kinds of shoreline: ocean coast', note: <>These count once oil lands near them. {src(WA_SHOREZONE_URL, 'ShoreZone, Washington State Department of Natural Resources')}, 1994–2000</> },
]
const BC = [
  { id: 'protected', label: 'Orca habitat and protected areas', note: <>Water counts once oil floats within about 1,800 feet. Shore counts once oil lands near it. {src(DFO_CH_URL, 'Fisheries and Oceans Canada')}, {src(BC_PARKS_URL, 'B.C. government')}</> },
  { id: 'habitat', label: 'Habitat', note: <>These count once oil floats within about 1,800 feet. {src(BC_KELP_URL, 'Kelp beds')} and {src(BC_HERRING_URL, 'herring spawning')} (mostly seen between 1937 and 1986): B.C. government. {src(BC_EELGRASS_BANDS_URL, 'Shoreline with eelgrass')}: ShoreZone. {src(ISLANDS_TRUST_EELGRASS_URL, 'Island eelgrass beds')}: Islands Trust Conservancy, 2012–2014.</> },
  { id: 'form', label: 'Kinds of shoreline', note: <>These count once oil lands near them. {src(BC_SHOREZONE_URL, 'ShoreZone, B.C. government')}</> },
]
const REGIONS = [
  { id: 'sjc', place: 'San Juan County (part of Washington State)', all: 'shore-all', sections: SJC, logo: true, none: 'This spill does not reach San Juan County’s shores or the habitat on our map.' },
  { id: 'wa', place: 'Washington State', all: 'wa-shore-all', sections: WA, logo: true, none: 'This spill does not reach shores or the habitat on our map in Washington State.' },
  { id: 'bc', place: 'southern British Columbia', all: 'bc-shore-all', sections: BC, none: 'This spill does not reach shores or the habitat on our map in southern British Columbia.' },
]

export default function ShorelineImpacts(props) {
  return REGIONS.map((region) => <Region key={region.id} region={region} {...props} />)
}

function Region({ region, sc, layers: every, h, onSeek }) {
  const layers = every.filter((l) => l.region === region.id)
  const rows = (sc.shoreline || []).filter((x) => layers.some((l) => l.id === x.id)).map((x) => ({ ...layers.find((l) => l.id === x.id), by: x.by_hour, first: x.by_hour[0][0] }))
  const all = rows.find((r) => r.id === region.all)
  return (
    <div className={styles.slRegion}>
      <div className={styles.lead}>{region.logo && <img src={FRIENDS_LOGO} srcSet={FRIENDS_LOGO_SRCSET} alt="Friends of the San Juans" className={styles.logo} />}Reached in {region.place} by {after(h)}</div>
      {!rows.length && <div className={styles.factDim}>{region.none}</div>}
      {all && <Row r={{ ...all, name: 'Shoreline with oil on it' }} sc={sc} h={h} onSeek={onSeek} />}
      {region.sections.map(({ id, label, note }) => {
        const mine = rows.filter((r) => r.section === id && r.id !== region.all)
        const now = mine.filter((r) => r.first <= h).length
        return mine.length > 0 && (
          <LegendTurndown key={id} flush storageKey={`spillrisk.sl.${region.id === 'sjc' ? '' : `${region.id}.`}${id}`} label={`${label} · ${now} of ${layers.filter((l) => l.section === id && l.id !== region.all).length} reached`}>
            {mine.map((r) => <Row key={r.id} r={r} sc={sc} h={h} onSeek={onSeek} />)}
            <div className={styles.factDim}>{note}</div>
          </LegendTurndown>
        )
      })}
      {rows.length > 0 && <div className={styles.factDim}>The line is our best estimate. The shaded band shows how low or high it could be.</div>}
    </div>
  )
}

function Row({ r, sc, h, onSeek }) {
  const tip = useChartTip(), color = r.how === 'shore' ? ASHORE : OIL   // oil on shore or floating oil, as on the map
  const maxH = sc.hours.length - 1, top = r.by[r.by.length - 1][3] || 1
  const X = (t) => (t / maxH) * W, Y = (v) => H - (v / top) * (H - 1)
  // amounts only grow, in steps
  const path = (c) => { let d = `M0 ${H}`, y = H; for (const s of r.by) { const ny = Y(s[c]); d += `L${X(s[0])} ${y}L${X(s[0])} ${ny}`; y = ny } return `${d}L${W} ${y}` }
  const back = () => { let d = ''; for (let i = r.by.length - 1, y = Y(r.by[i][2]); i >= 0; i--) { const x = X(r.by[i][0]), ny = i ? Y(r.by[i - 1][2]) : H; d += `L${x} ${y}L${x} ${ny}`; y = ny } return `L${W} ${Y(r.by[r.by.length - 1][2])}${d}L0 ${H}Z` }
  const now = amountAt(r.by, h), unit = unitWord(r.unit)
  const hourAt = (e) => { const b = e.currentTarget.getBoundingClientRect(); return Math.max(0, Math.min(maxH, Math.round(((e.clientX - b.left) / b.width) * maxH))) }
  const show = (e) => {
    const t = hourAt(e), a = amountAt(r.by, t)
    tip({ head: `${r.name}, by ${after(t)}`, rows: [
      { color, label: 'Best estimate', value: `${num(a.mid, r.unit)} ${unit} · ${Math.round((a.mid / r.total) * 100)}%`, on: true },
      { color: `${color}59`, label: 'Could be', value: `${num(a.lo, r.unit)} to ${num(a.hi, r.unit)} ${unit}` },
    ], foot: `${r.what ? `${r.what} ` : ''}Out of ${num(r.total, r.unit)} ${unit} on our map · oil could get here as early as ${after(r.first)}` }).onPointerMove?.(e)
  }
  return (
    <div className={styles.slRow}>
      <div className={styles.slHead}><span>{r.name}</span><span className={styles.slVal}><b>{num(now.mid, r.unit)}</b> of {num(r.total, r.unit)} {unit} ({couldBe(now, r.unit) ? `could be up to ${couldBe(now, r.unit)}` : `${Math.round((now.mid / r.total) * 100)}%`})</span></div>
      <svg className={styles.spark} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img"
        aria-label={`${r.name}: ${num(now.mid, r.unit)} of ${num(r.total, r.unit)} ${unit} by ${after(h)}, ${num(now.lo, r.unit)} to ${num(now.hi, r.unit)} at the lowest and highest`}
        onPointerEnter={show} onPointerMove={show} onPointerLeave={(e) => tip({}).onPointerLeave?.(e)} onClick={(e) => onSeek(hourAt(e))}>
        <rect width={W} height={H} fill="transparent" />
        <path d={path(3) + back()} fill={color} opacity="0.3" />
        <path d={path(1)} fill="none" stroke={color} strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
        <line x1={X(h)} x2={X(h)} y1="0" y2={H} stroke="#fff" strokeWidth="1" vectorEffect="non-scaling-stroke" />
      </svg>
    </div>
  )
}
