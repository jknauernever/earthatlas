// Design 2: the spill clock. Time runs clockwise; each ring is one habitat and thickens as oil reaches more of it.
// Drag the hand; click a ring to open it into the three places.
import { useRef, useState } from 'react'
import { useChartTip } from '../../components/ChartTip.jsx'
import { Detail, noneIn, amountOf, mainRow, REGIONS, RegionTabs, Rights, THEMES, tipOf } from './model.jsx'
import s from './designs.module.css'

const C = 230, SWEEP = 300, R0 = 212
const pt = (r, deg) => { const a = ((deg - 90) * Math.PI) / 180; return `${(C + r * Math.cos(a)).toFixed(1)} ${(C + r * Math.sin(a)).toFixed(1)}` }
const arc = (r, a, b) => `M${pt(r, a)}A${r} ${r} 0 ${b - a > 180 ? 1 : 0} 1 ${pt(r, b)}`

export default function SpillClock({ index, sc, h, maxH, onSeek }) {
  const tip = useChartTip(), svg = useRef(null), drag = useRef(false)
  const [region, setRegion] = useState('sjc'), [open, setOpen] = useState(null)
  const t = THEMES.find((x) => x.id === open), A = (x) => (x / maxH) * SWEEP
  const rings = t ? REGIONS.map((g) => ({ key: g.id, name: g.short, t, r: mainRow(index, sc, t, g.id), pick: () => setRegion(g.id), on: g.id === region }))
    : THEMES.map((x) => ({ key: x.id, name: x.name, t: x, r: mainRow(index, sc, x, region), pick: () => setOpen(x.id), on: true }))
  const step = t ? 120 / REGIONS.length : 128 / THEMES.length, thick = step - 3
  const wedge = (r, inner, to) => {   // the ring's thickness at each hour = share reached
    let d = `M${pt(inner, 0)}`
    const n = Math.max(1, Math.ceil(A(to) / 2))
    for (let i = 0; i <= n; i++) { const x = (to * i) / n; d += `L${pt(inner + thick * r.f(Math.floor(x)), A(x))}` }
    for (let i = n; i >= 0; i--) d += `L${pt(inner, A((to * i) / n))}`
    return `${d}Z`
  }
  const seek = (e) => {
    const b = svg.current.getBoundingClientRect(), k = 472 / b.width
    let a = (Math.atan2((e.clientY - b.top) * k - 6 - C, (e.clientX - b.left) * k - 6 - C) * 180) / Math.PI + 90
    if (a < 0) a += 360
    if (a > SWEEP) a = a > SWEEP + 30 ? 0 : SWEEP
    onSeek(Math.round((a / SWEEP) * maxH))
  }
  const days = Array.from({ length: Math.floor(maxH / 24) + 1 }, (_, i) => i).filter((d) => maxH <= 96 || d % 3 === 0)
  // the elapsed time is the clock's centerpiece (Josh 2026-12-26): hours for the first two days, then days and hours
  const d = Math.floor(h / 24), left = h % 24, plural = (n, w) => `${w}${n === 1 ? '' : 's'}`
  const [big, unit, more] = h < 48 ? [h, plural(h, 'hour'), ''] : [d, plural(d, 'day'), left ? `${left} ${plural(left, 'hour')}` : '']
  return (
    <section className={s.side} aria-label="Spill clock">
      <header className={s.head}><div><h2>{t ? t.name : 'The spill clock'}</h2><p>{t ? 'Each ring is one place.' : 'Each ring is a habitat.'} The ring gets thicker as oil reaches more of it. Drag the clock hand{t ? ' to change the time.' : ' to change the time, or click a ring to learn more.'}</p></div>
        {t && <button type="button" className={s.btn} onClick={() => setOpen(null)}>All habitats</button>}</header>
      {!t && <RegionTabs region={region} onRegion={setRegion} />}
      <svg ref={svg} viewBox="-6 -6 472 472" className={t ? s.clockSmall : s.clock}
        onPointerDown={(e) => { if (e.target.dataset.hand) { drag.current = true; e.currentTarget.setPointerCapture(e.pointerId) } }}
        onPointerMove={(e) => drag.current && seek(e)} onPointerUp={() => { drag.current = false }}>
        {days.map((d) => <g key={d}><path d={`M${pt(R0 - step * rings.length, A(d * 24))}L${pt(R0 + 3, A(d * 24))}`} stroke="rgba(255,255,255,.14)" /><text className={s.tick} x={pt(R0 + 14, A(d * 24)).split(' ')[0]} y={+pt(R0 + 14, A(d * 24)).split(' ')[1] + 5}>{d}</text></g>)}
        {rings.map((g, i) => {
          const inner = R0 - step * i - thick, mid = inner + thick / 2
          return (
            <g key={g.key} className={s.zone} onClick={g.pick} opacity={g.on ? 1 : 0.65} {...(g.r ? tip(tipOf(g.r, h, g.name)) : {})}>
              <path d={arc(mid, 0, SWEEP)} fill="none" stroke={g.t.color} strokeOpacity={g.r ? 0.16 : 0.06} strokeWidth={thick} />
              {g.r && <><path d={wedge(g.r, inner, maxH)} fill={g.t.color} opacity=".32" /><path d={wedge(g.r, inner, h)} fill={g.t.oil} /></>}
              {g.r?.firstMid != null && <circle cx={pt(inner, A(g.r.firstMid)).split(' ')[0]} cy={pt(inner, A(g.r.firstMid)).split(' ')[1]} r="3.5" fill="#fff" />}
              <text className={s.ringName} x={C - 9} y={C - mid + 4} style={g.name.length > 30 ? { fontSize: 10.5 } : undefined}>{g.name}{!g.r && ` (${noneIn(region)})`}</text>
            </g>
          )
        })}
        <path d={arc(R0 + 3, 0, SWEEP)} fill="none" stroke="rgba(255,255,255,.2)" strokeWidth="4" />
        {h > 0 && <path d={arc(R0 + 3, 0, A(h))} fill="none" stroke="#fff" strokeWidth="4" />}
        <path d={`M${pt(R0 - step * rings.length - 2, A(h))}L${pt(R0 + 2, A(h))}`} stroke="#fff" strokeWidth="2.5" pointerEvents="none" />
        <circle data-hand="1" cx={pt(R0 + 2, A(h)).split(' ')[0]} cy={pt(R0 + 2, A(h)).split(' ')[1]} r="9" fill="#fff" className={s.hand} />
        <text x={C} y={C + (more ? 2 : 10)} className={s.clockBig}>{big}<tspan className={s.clockUnit}> {unit}</tspan></text>
        {more && <text x={C} y={C + 25} className={s.clockUnit}>{more}</text>}
        <text x={C} y={C + (more ? 44 : 34)} className={s.clockSub}>after the spill</text>
      </svg>
      {t ? <Detail noPhoto t={t} region={region} onRegion={setRegion} {...{ index, sc, h, maxH, onSeek }} />
        : <><div className={s.amounts}>{rings.map((g) => <div key={g.key}><span>{g.name}</span><b>{g.r ? amountOf(g.r, h) : noneIn(region)}</b></div>)}</div><p className={s.small}>The numbers around the edge are days. A white dot shows when oil first gets there. The pale part shows what is still to come.</p></>}
      <Rights />
    </section>
  )
}
