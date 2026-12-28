// Design 3: a field guide you drill into: place, then habitat (photos that fill with oil), then one habitat in full. The map follows.
import { useState } from 'react'
import { useChartTip } from '../../components/ChartTip.jsx'
import { amountOf, noneIn, ASHORE, couldBe, extraRows, Growth, HABITATS, leadOf, LitKey, mainRow, num, pctText, Photo, credit, RangeBar, RangeKey, REGIONS, restOf, Rights, Src, themeOf, THEMES, tipOf, TypeList, unitOf, when, Why } from './model.jsx'
import s from './designs.module.css'

export default function FieldGuide({ index, sc, h, maxH, onSeek, map, point }) {
  const tip = useChartTip()
  const [region, setRegion] = useState(null), [theme, setTheme] = useState(null)
  const go = (c) => map?.flyTo({ center: c.slice(0, 2), zoom: c[2], duration: 1400 })
  const g = REGIONS.find((x) => x.id === region), t = THEMES.find((x) => x.id === theme), r = t && mainRow(index, sc, t, region)
  const crumbs = <nav className={s.crumbs}><button type="button" onClick={() => { setRegion(null); setTheme(null); go([point.lon, point.lat, 8]) }} disabled={!g}>All places</button>{g && <button type="button" disabled={!t} onClick={() => setTheme(null)}>{g.name}</button>}{t && <button type="button" disabled>{t.name}</button>}</nav>
  return (
    <section className={s.side} aria-label="Field guide">
      {crumbs}
      {!g && <>
        <h2 className={s.h2}>Where does the oil land?</h2>
        {REGIONS.map((x) => {
          const a = mainRow(index, sc, themeOf('shore'), x.id), n = a.at(h)
          const best = HABITATS.map((k) => ({ k, r: mainRow(index, sc, k, x.id) })).filter((q) => q.r && q.r.f(h) > 0).sort((p, q) => q.r.f(h) - p.r.f(h))[0]
          const maybe = !best && HABITATS.some((k) => { const q = mainRow(index, sc, k, x.id); return q && couldBe(q.at(h), q.unit) })
          return (
            <button key={x.id} type="button" className={s.big} onClick={() => { setRegion(x.id); if (x.at) go(x.at) }}>
              <span className={s.bigName}>{x.name}{x.note && <small> ({x.note})</small>}</span>
              <span className={s.bigNum}>{num(n.mid, 'miles')}<small> of {num(a.total, 'miles')} miles of shore ({couldBe(n, 'miles') ? `could be up to ${couldBe(n, 'miles')}` : pctText(a.f(h))})</small></span>
              <RangeBar r={a} h={h} color={ASHORE} name={x.name} />
              <span className={s.small}>{best ? <>Hit the hardest: <b>{best.k.name}</b>. Oil has reached {amountOf(best.r, h)}.</> : maybe ? 'Our best estimate is that oil has not reached habitat here yet. But it could have.' : 'Oil has not reached any habitat on our map yet.'}</span>
            </button>
          )
        })}
        <p className={s.small}>By {when(h)}. <RangeKey /></p>
      </>}
      {g && !t && <>
        <h2 className={s.h2}>What does the oil reach in {g.id === 'map' ? 'the current map' : g.name}?</h2>
        <div className={s.photos}>{THEMES.map((x) => {
          const q = mainRow(index, sc, x, region), f = q ? q.f(h) : 0
          return (
            <button key={x.id} type="button" className={s.tile} disabled={!q} onClick={() => setTheme(x.id)} {...(q ? tip(tipOf(q, h, x.name)) : {})}>
              <Photo t={x} /><i style={{ height: `${f * 100}%`, background: x.oil }} />
              <span><b>{q ? leadOf(q, h) : '–'}</b>{x.name}<small>{!q ? noneIn(region) : <>{restOf(q, h)}{x.only?.[region] && ` (${x.only[region]})`}<br />{q.firstMid == null ? 'oil probably won’t get here' : `oil gets here: ${when(q.firstMid)}`}</>}</small></span>
            </button>
          )
        })}</div>
        <p className={s.small}>The color rises up each photo as oil reaches more of it. This is our best estimate for {when(h)}. Photos: Friends of the San Juans; Chris Teren, West Howland, Andrew Reding.</p>
      </>}
      {t && r && <>
        <div className={s.hero}><Photo t={t} /><i style={{ height: `${r.f(h) * 100}%`, background: t.oil }} /><span><b>{leadOf(r, h)}</b>{restOf(r, h)}, by {when(h)}</span></div>
        <LitKey t={t} />
        <Why t={t} />
        <div className={s.facts}><div><b>{r.first == null ? 'never' : when(r.first)}</b>the soonest oil could get here</div><div><b>{num(r.at(h).lo, r.unit)} to {num(r.at(h).hi, r.unit)}</b>{unitOf(r)}: how low or high it could be</div></div>
        <Growth r={r} h={h} maxH={maxH} color={t.oil} onSeek={onSeek} height={70} />
        <TypeList rows={extraRows(index, sc, t, region)} h={h} color={t.oil} />
        <p className={s.small}><Src theme={t.id} region={region} /> {credit(t)}</p>
      </>}
      {t && !r && <p className={s.small}>We have none mapped in this view. Move the map to look elsewhere.</p>}
      <Rights />
    </section>
  )
}
