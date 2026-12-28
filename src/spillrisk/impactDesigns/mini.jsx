// Shared by designs 1, 4 and 5: the habitat icons, and the small-window version (icon, one word, number; Josh 2026-12-27)
import Chevron from '../../components/panel/Chevron.jsx'
import { couldBe, num, pctText, RangeBar, REGIONS } from './model.jsx'
import { NEAR } from '../landBands.js'
import s from './designs.module.css'

export const FISH = 'M-9 0C-5-5 2-5 6-1L10-4V4L6 1C2 5-5 5-9 0Z'
export const ORCA = 'M-18 1L-25-4-23 2-26 7-17 4C-10 7 4 7 13 5 17 4 20 2 20 0 18-4 12-6 6-7 5-10 2-14-3-17-2-13-3-10-4-7-10-6-15-3-18 1Z'
export const SHELL = 'M-4 13L-15 1C-17-8-9-14 0-14S17-8 15 1L4 13Z'
const ICONS = {
  orca: (c) => <g transform="scale(.82)"><path d={ORCA} fill={c} /></g>,
  kelp: (c) => <g stroke={c} fill="none" strokeWidth="2.6" strokeLinecap="round"><path d="M0 14C-5 4 5-2 0-13M0 6q8-1 11-7M0 0q-8-2-10-8M0-8q7 0 9-5" /></g>,
  herring: (c) => <g fill={c}><path d={FISH} transform="translate(-4-6)" /><path d={FISH} transform="translate(5 6)" /></g>,
  eelgrass: (c) => <g stroke={c} fill="none" strokeWidth="2.8" strokeLinecap="round"><path d="M-7 14q-5-13 1-24M0 14q4-14 0-28M7 14q-3-12 4-21" /></g>,
  salmon: (c) => <path d={FISH} fill={c} transform="scale(1.7)" />,
  beach: (c) => <g fill={c}>{[[-10, 6], [0, 6], [10, 6], [-5, -3], [5, -3]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="4.2" />)}</g>,
  shellfish: (c) => <g><path d={SHELL} fill={c} /><path d="M0 9V-9M-3 9L-9-5M3 9L9-5" stroke="#0c1622" strokeWidth="1.600" strokeLinecap="round" /></g>,
  shore: (c) => <g fill={c}><rect x="-14" y="-10" width="13" height="10" rx="4" /><rect x="2" y="-9" width="12" height="9" rx="4" /><rect x="-9" y="3" width="17" height="10" rx="4" /></g>,
  protected: (c) => <path d="M0-14L8-2H5L11 8H2V14H-2V8H-11L-5-2H-8Z" fill={c} />,
}
/** The habitat's own color until oil gets there, then the color of the oil, as in #1. */
export const Icon = ({ t, hit }) => <svg className={s.dIcon} viewBox="-20 -17 40 34" aria-hidden="true">{ICONS[t.id](hit ? t.oil : t.color)}</svg>
/** "On land" (Josh 2026-12-27): drawn like the habitats above, one flat shape each. They turn the color of the map's bands once oil is near. */
const LAND = {
  homes: ['#f0c987', (c) => <path d="M0-14L17 0H12V13H4V4H-4V13H-12V0H-17Z" fill={c} />],
  value: ['#d9cf8a', (c) => <path fillRule="evenodd" d="M-16-6L-5-14H16V8L5 14H-16ZM-9-7a3 3 0 1 0 .1 0ZM-9 8H8V4.500H-9ZM-3 2H8V-1.500H-3Z" fill={c} />],
  parks: ['#86c98a', (c) => <g fill={c}><path d="M-7-14L1 0H-2L4 9H-5V14H-9V9H-18L-12 0H-15Z" /><path d="M9-8L15 3H13L18 11H11V14H8V11H6L2 3H5Z" /></g>],
  roads: ['#c3cad3', (c) => <path fillRule="evenodd" d="M-6-14H6L15 14H-15ZM-1-11V-6H1V-11ZM-1.500-2V4H1.500V-2ZM-2 8V13H2V8Z" fill={c} />],
  water: ['#7cc4e8', (c) => <path fillRule="evenodd" d="M0-15C6-6 10-1 10 5A10 10 0 0 1-10 5C-10-1-6-6 0-15ZM-6 5A6 6 0 0 0 0 11V8.500A3.500 3.500 0 0 1-3.500 5Z" fill={c} />],
  'sea-water': ['#6fd0c8', (c) => <g fill={c}><path d="M0-16C4-10 7-6 7-2A7 7 0 0 1-7-2C-7-6-4-10 0-16Z" /><path d="M-17 9q4-5 8.500 0t8.500 0 8.500 0 8.500 0" fill="none" stroke={c} strokeWidth="3.400" strokeLinecap="round" /></g>],
  fire: ['#efa7a0', (c) => <path fillRule="evenodd" d="M1-15C3-8 11-5 11 4A11 10 0 0 1-11 4C-11-1-8-4-7-8-4-7-3-5-3-3 0-6 2-10 1-15ZM0 2C-1 5-4 6-4 9A4 4 0 0 0 4 9C4 6 1 5 0 2Z" fill={c} />],
  ferry: ['#cfd9ea', (c) => <g fill={c}><path d="M-10-3V-9H-3V-14H3V-9H10V-3Z" /><path d="M-18-1H18L13 7H-13Z" /><path d="M-15 12q3.750-4 7.500 0t7.500 0 7.500 0 7.500 0" fill="none" stroke={c} strokeWidth="2.800" strokeLinecap="round" /></g>],
}
export const LandIcon = ({ id, near }) => { const [color, draw] = LAND[id.replace(/^(wa|bc|map)-/, '')] || LAND.homes; return <svg className={s.dIcon} viewBox="-20 -17 40 34" aria-hidden="true">{draw(near ? NEAR : color)}</svg> }
/** Small windows and phones show one word each (Josh 2026-12-27); the full name is in the mouseover and the details */
export const WORD = { orca: 'Orca', kelp: 'Kelp', herring: 'Herring', eelgrass: 'Eelgrass', salmon: 'Salmon', beach: 'Smelt', shellfish: 'Shellfish', shore: 'Shoreline', protected: 'Protected' }
/** Design 1's version: the oil's color crosses the icon from the left, as far as the share it has reached, as the 20 shapes do. */
export const FillIcon = ({ t, f }) => (
  <svg className={s.dIcon} viewBox="-20 -17 40 34" aria-hidden="true">
    <clipPath id={`mf-${t.id}`}><rect x="-20" y="-17" height="34" width={f > 0 ? Math.max(8, 4 + f * 34) : 0} /></clipPath>
    {ICONS[t.id](t.color)}<g clipPath={`url(#mf-${t.id})`}>{ICONS[t.id](t.oil)}</g>
  </svg>
)
/** `more`: the next step down, the share and its bar under the number. After that, a tap opens the full details. */
export const MiniText = ({ t, r, h, more }) => {
  const up = couldBe(r.at(h), r.unit)
  return <>
    <span className={s.miniName}>{WORD[t.id]}</span>
    <b className={s.miniNum}>{num(r.at(h).mid, r.unit)}{up ? `–${up}` : ''}<small> {{ acres: 'ac', sqmi: 'sq mi' }[r.unit] || 'mi'}</small></b>
    {more && <span className={s.miniMore}><span>{pctText(r.f(h))} of {num(r.total, r.unit)}</span><RangeBar r={r} h={h} color={t.oil} name={t.name} /></span>}
  </>
}
/** Small windows start sparse; this opens and closes the next step (Josh 2026-12-27). `up`: the panel grows upward. */
export const MoreButton = ({ more, onMore, up }) => (
  <button type="button" className={s.moreBtn} aria-expanded={more} onClick={() => onMore(!more)}>{more ? 'Less' : 'More'}<Chevron up={up ? !more : more} size={13} /></button>
)
export const PlaceMenu = ({ region, onRegion }) => (
  <select className={s.miniRegion} aria-label="Place" value={region} onChange={(e) => onRegion(e.target.value)}>{REGIONS.map((g) => <option key={g.id} value={g.id}>{g.short}</option>)}</select>
)
