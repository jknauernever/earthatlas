// Designs 4 and 5 (Josh 2026-12-26: "more dashboard-y… vertically on the right side", #1's habitats and colors, numbers first).
// 4 Scoreboard: every habitat's number. 5 One big number: shoreline, then tiles.
// Click any habitat for the same details as #1.
import { useState } from 'react'
import { useChartTip } from '../../components/ChartTip.jsx'
import { ASHORE, asideOf, couldBe, Detail, elapsed, Growth, mainRow, num, RangeBar, REGIONS, RegionTabs, restOf, Rights, Src, themeOf, THEMES, tipOf, unitOf, when } from './model.jsx'
import { Icon, LandIcon, MiniText, MoreButton, PlaceMenu } from './mini.jsx'
import { NEAR } from '../landBands.js'
import { landLit, useLit } from '../habitatShapes.js'
import Chevron from '../../components/panel/Chevron.jsx'
import s from './designs.module.css'

const Amount = ({ r, h }) => <>{num(r.at(h).mid, r.unit)}<small> {unitOf(r)}</small></>

/** Two levels (Josh 2026-12-27): "Shoreline and water" and "On land"; each opens to its own list. */
function Group({ name, note, on, onOpen, children }) {
  return (
    <div className={s.group}>
      <button type="button" className={s.groupHead} aria-expanded={on} onClick={onOpen}><span>{name}</span>{note && <small>{note}</small>}<Chevron up={on} size={13} /></button>
      {on && children}
    </div>
  )
}
const BANDS = ['Within 0.7 miles', 'Within 2.6 miles']   // of oiled shore (docs/SPILLRISK_LAND_IMPACTS.md)
const amt = (v, unit) => (unit === 'musd' ? (v < 0.5 ? '$0' : v >= 1000 ? `$${(v / 1000).toFixed(1)} billion` : `$${Math.round(v)} million`) : `${Math.round(v).toLocaleString('en-US')}${unit === 'acres' || unit === 'miles' ? ` ${unit}` : ''}`)
const landAt = (sc, id, h) => { const b = (sc.land?.find((x) => x.id === id)?.by_hour || []).filter((x) => x[0] <= h).at(-1) || [0, 0, 0, 0, 0, 0, 0]; const r = (v) => (/^(bc|map)-homes/.test(id) && v >= 1000 ? Math.round(v / 100) * 100 : v); return [b.slice(1, 4).map(r), b.slice(4, 7).map(r)] }   // B.C. homes are known by area only: no false precision
const link = (href, t) => <a className={s.link} href={href} target="_blank" rel="noopener noreferrer">{t}</a>
const USGS = link('https://www.usgs.gov/programs/gap-analysis-project/science/pad-us-data-overview', 'U.S. Geological Survey')
const LAND_NOTE = {
  map: <>Counts change as you move the map. In B.C. we only have homes, parks and ferries. The other tabs list our sources.</>,
  sjc: <>Data: {link('https://gis.sanjuancountywa.gov/arcgis/rest/services', 'San Juan County')}, {USGS} (parks).</>,
  wa: <>Includes San Juan County. Data: {link('https://geo.wa.gov/datasets/wa-geoservices::current-parcels', 'Washington State parcels, 2026')}, {link('https://gis.sanjuancountywa.gov/arcgis/rest/services', 'San Juan County')}, {USGS} (parks, fire), {link('https://services8.arcgis.com/rGGrs6HCnw87OFOT/arcgis/rest/services/Drinking_Water_Systems/FeatureServer', 'Department of Health')} (water), {link('https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Transportation/MapServer', 'U.S. Census')} (roads), {link('https://data.wsdot.wa.gov/arcgis/rest/services/Shared/FerryRoutes/MapServer/0', 'WSDOT')} (ferries).</>,
  bc: <>We know homes by neighborhood, not by address, so these counts are rough and homes can’t be shown on the map. Data: {link('https://www12.statcan.gc.ca/census-recensement/2021/dp-pd/prof/index.cfm?Lang=E', 'Statistics Canada, 2021 census')}, {link('https://catalogue.data.gov.bc.ca/dataset/local-and-regional-greenspaces', 'British Columbia')} (parks, ferries). Property values are not open data there.</>,
}
/** The row that is lit on the map. Mounted only while the list is open, so closing the list clears the map. */
const LitRow = ({ id, name }) => { useLit(id, name); return null }
/** What stands near oiled shore, within 0.7 and within 2.6 miles, the second including the first (Josh 2026-12-27). Near, not "harmed". */
function OnLand({ index, sc, h, region, on, onOpen, nearOn, onNear }) {
  const [lit, setLit] = useState(null), tip = useChartTip(), rows = (index.land || []).filter((r) => r.region === region), homes = rows[0] ? landAt(sc, rows[0].id, h)[0] : [0], litRow = lit && rows.find((r) => landLit(r.id) === lit)
  return (
    <Group name="On land" note={`${amt(homes[0])} homes near oil`} {...{ on, onOpen }}>
      {litRow && <LitRow id={lit} name={litRow.name} />}
      <p className={`${s.small} ${s.groupNote}`}>Click a name to see it on the map.</p>
      <table className={s.land}>
        <thead><tr><th>Near shore with oil on it</th>{BANDS.map((b) => <th key={b}>{b}</th>)}</tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id}><th>{((face) => (landLit(r.id) ? <button type="button" aria-pressed={lit === landLit(r.id)} onClick={() => setLit(lit === landLit(r.id) ? null : landLit(r.id))}>{face}</button> : <span>{face}</span>))(<><LandIcon id={r.id} near={landAt(sc, r.id, h)[1][0] > 0} />{r.name}</>)}</th>{landAt(sc, r.id, h).map(([mid, lo, hi], i) => (
          <td key={i} {...tip({ head: `${r.name}, by ${when(h)}`, rows: [{ color: NEAR, label: 'Best estimate', value: amt(mid, r.unit), on: true }, { label: 'Could be', value: `${amt(lo, r.unit)} to ${amt(hi, r.unit)}` }], foot: `${BANDS[i]} of shore with oil on it${i ? ', counting those within 0.7 miles too' : ''}.${region === 'sjc' ? ` San Juan County has ${amt(r.total, r.unit)} in all.` : ''}` })}>
            {amt(mid, r.unit)}{mid === 0 && hi > 0 && <small>up to {amt(hi, r.unit)}</small>}
          </td>))}</tr>)}</tbody>
      </table>
      <label className={`${s.nearBox} ${s.groupNote}`}><input type="checkbox" checked={nearOn} onChange={onNear} /> Show these areas on the map</label>
      <p className={`${s.small} ${s.groupNote}`}>After a 2007 spill in South Korea, people {link('https://pmc.ncbi.nlm.nih.gov/articles/PMC3780322/', 'living closest got sick most')}. Being near does not mean a place is harmed. {LAND_NOTE[region]}</p>
    </Group>
  )
}

function Board({ title, note, time, children, index, sc, h, maxH, onSeek, nearOn, onNear }) {
  const [region, setRegion] = useState('sjc'), [open, setOpen] = useState(null), [more, setMore] = useState(false), [grp, setGrp] = useState('water'), t = open && themeOf(open)
  const rows = THEMES.map((x) => ({ t: x, r: mainRow(index, sc, x, region) }))
  return (
    <section className={`${s.side} ${s.dash} ${s.mini}${time != null ? ` ${s.fit}` : ''}${t ? ` ${s.opened}` : ''}${more ? ` ${s.more}` : ''}`} aria-label={title}>
      {t ? <>
        <header className={s.head}><h2>{t.name}</h2><button type="button" className={s.btn} onClick={() => setOpen(null)}>Back</button></header>
        <Detail noPhoto t={t} region={region} onRegion={setRegion} {...{ index, sc, h, maxH, onSeek }} />
      </> : <>
        <header className={s.dHead}><h2>{title}</h2>{note && <span>{note}</span>}</header>
        {time != null && <p className={s.bigTime}><b>{elapsed(time)}</b> after the spill</p>}
        <PlaceMenu region={region} onRegion={setRegion} />
        <RegionTabs region={region} onRegion={setRegion} />
        {children({ rows, region, open: setOpen, more, water: { on: grp === 'water', onOpen: () => setGrp(grp === 'water' ? 'land' : 'water') } })}
        <OnLand {...{ index, sc, h, region, nearOn, onNear }} on={grp === 'land'} onOpen={() => setGrp(grp === 'land' ? 'water' : 'land')} />
        <MoreButton more={more} onMore={setMore} />
      </>}
      <Rights />
    </section>
  )
}
const NoData = ({ rows, region, state }) => { const no = rows.filter((x) => !x.r); if (region === 'map' && state !== 'ready') return <p className={s.small}>{state === 'error' ? 'The counts for this view did not load. Reload the page to try again.' : 'Counting what is in view…'}</p>; return no.length > 0 && <p className={s.small}>{region === 'map' ? 'None mapped in this view' : `Not mapped in ${REGIONS.find((g) => g.id === region).short}`}: {no.map((x) => x.t.name).join(', ')}.</p> }

export function Scoreboard(p) {
  const { h } = p, tip = useChartTip()
  return (
    <Board {...p} title="What the oil has reached" time={h}>
      {({ rows, region, open, more, water }) => <Group name="Shoreline and water" {...water}>
        <div className={s.score}>
          {rows.filter((x) => x.r).map(({ t, r }) => (
            <button key={t.id} type="button" onClick={() => open(t.id)} {...tip(tipOf(r, h, asideOf(t, region) ? `${t.name} (${asideOf(t, region)})` : t.name))}>
              <Icon t={t} hit={r.at(h).mid > 0} />
              <span className={s.sName}>{t.name}{asideOf(t, region) && <small> ({asideOf(t, region)})</small>}</span>
              <b className={s.sNum}><Amount r={r} h={h} /></b>
              <MiniText t={t} r={r} h={h} more={more} />
              <span className={s.sRest}>{restOf(r, h)}</span>
              <RangeBar r={r} h={h} color={t.oil} name={t.name} />
            </button>
          ))}
        </div>
        <NoData rows={rows} region={region} state={p.index.mapState} />
      </Group>}
    </Board>
  )
}

export function BigNumber(p) {
  const { h, maxH, onSeek } = p, tip = useChartTip()
  return (
    <Board {...p} title="Shoreline with oil on it" note={`by ${when(h)}`}>
      {({ rows, region, open, more, water }) => {
        const r = rows.find((x) => x.t.id === 'shore').r, a = r.at(h)
        return <Group name="Shoreline and water" {...water}>
          <div className={`${s.score} ${s.miniRows}`}>
            {[...rows].sort((x, y) => (y.t.id === 'shore') - (x.t.id === 'shore')).filter((x) => x.r).map(({ t, r: q }) => (
              <button key={t.id} type="button" className={t.id === 'shore' ? s.miniLead : undefined} onClick={() => open(t.id)} {...tip(tipOf(q, h, asideOf(t, region) ? `${t.name} (${asideOf(t, region)})` : t.name))}>
                <Icon t={t} hit={q.at(h).mid > 0} /><MiniText t={t} r={q} h={h} more={more} />
              </button>
            ))}
          </div>
          <button type="button" className={s.huge} onClick={() => open('shore')} {...tip(tipOf(r, h, 'All shoreline'))}>
            <b>{num(a.mid, r.unit)}</b><span>miles<small>{restOf(r, h)}</small>{!couldBe(a, r.unit) && a.hi > 0 && <small>could be {num(a.lo, r.unit)} to {num(a.hi, r.unit)}</small>}</span>
          </button>
          <div><Growth r={r} h={h} maxH={maxH} color={ASHORE} onSeek={onSeek} height={44} />
            <div className={s.axis}><span>spill</span><Src theme="shore" region={region} /><span>{elapsed(maxH)}</span></div></div>
          <div className={s.tiles6}>
            {rows.filter((x) => x.t.id !== 'shore' && x.r).map(({ t, r: q }) => (
              <button key={t.id} type="button" onClick={() => open(t.id)} {...tip(tipOf(q, h, t.name))}>
                <i style={{ width: `${q.f(h) * 100}%`, background: t.oil }} />
                <span className={s.tName}><Icon t={t} hit={q.at(h).mid > 0} />{t.name}</span>
                <b><Amount r={q} h={h} /></b><span className={s.sRest}>{restOf(q, h)}{asideOf(t, region) ? ` (${asideOf(t, region)})` : ''}</span>
              </button>
            ))}
          </div>
          <NoData rows={rows} region={region} state={p.index.mapState} />
        </Group>
      }}
    </Board>
  )
}
