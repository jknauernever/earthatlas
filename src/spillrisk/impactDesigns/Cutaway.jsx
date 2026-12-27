// Design 1: the shoreline, cut open, as a low strip under the map (Josh 2026-12-26: see the map and the drawing together). Every
// community is drawn as 20 shapes; each is 5% of what is mapped, and turns rust (floating oil) or crimson (oil on shore) as the oil
// reaches it. Click one: the strip gives way to a side panel with its details, so the map stays open.
import { useState } from 'react'
import { useChartTip } from '../../components/ChartTip.jsx'
import { ASHORE, asideOf, Detail, amountOf, elapsed, mainRow, num, OIL, RangeKey, REGIONS, RegionTabs, restOf, Rights, THEMES, tipOf, unitOf } from './model.jsx'
import { FillIcon, FISH, MiniText, MoreButton, ORCA, PlaceMenu, SHELL } from './mini.jsx'
import { InfoLine } from '../../components/panel/index.js'
import s from './designs.module.css'

const bed = (x) => (x < 0 ? 178 : x < 640 ? 178 - 28 * (x / 640) ** 2 : x < 880 ? 150 - ((x - 640) / 240) * 88 : 62 - ((x - 880) / 80) * 18)
// a long name takes two lines, split near its middle
const nameLines = (n) => { if (n.length < 16) return [n]; const w = n.split(' '); let i = 1; while (w.slice(0, i).join(' ').length < n.length / 2 - 3) i++; return [w.slice(0, i).join(' '), w.slice(i).join(' ')] }
const N = 20, jitter = (i) => ((i * 7919) % 97) / 97
const DX = -165, bedL = (x) => bed(x + DX)   // the four deeper habitats sit this far left of their own numbers, to make room for shellfish
const ZONES = [
  // orca habitat is water, so the shapes are water: colored whales read as a count of oiled whales. The two orcas never change color.
  { id: 'orca', dx: DX, x: -205, w: 215, lx: -100, shape: (i, c) => <path key={i} d="M-19 -6q9.500 -7 19 0t19 0v13q-9.500 7 -19 0t-19 0Z" fill={c} transform={`translate(${-180 + (i % 5) * 41} ${83 + Math.floor(i / 5) * 24})`} />,
    over: <>{[[-138, 96, 1.7], [-58, 142, 1.35]].map(([x, y, k]) => <g key={x} transform={`translate(${x} ${y}) scale(${k})`} pointerEvents="none"><path d={ORCA} fill="#0b1118" stroke="#fff" strokeWidth=".9" /><ellipse cx="11" cy="-3" rx="3" ry="1.4" fill="#fff" /></g>)}</> },
  { id: 'kelp', dx: DX, x: 40, w: 220, lx: 150, shape: (i, c) => { const x = 50 + i * 10.6, b = bedL(x), top = 57 + jitter(i) * 6; return <g key={i} stroke={c} fill="none" strokeWidth="2.4" strokeLinecap="round"><path d={`M${x} ${b}C${x - 7} ${b - 36} ${x + 7} ${top + 40} ${x} ${top}`} /><circle cx={x} cy={top} r="3.2" fill={c} stroke="none" />{[0.2, 0.44, 0.68].map((q) => q + jitter(i + 5) * 0.14).map((k, j) => <path key={k} d={`M${x} ${top + (b - top) * k}q${(i + j) % 2 ? -7 : 7} -7 ${(i + j) % 2 ? -11 : 11} -2`} strokeWidth="2" />)}<path d={`M${x} ${top}q8 3 11 11M${x} ${top}q-8 3 -10 10`} strokeWidth="2" /></g> } },
  { id: 'herring', dx: DX, x: 285, w: 165, lx: 367, shape: (i, c) => <path key={i} d={FISH} fill={c} transform={`translate(${302 + (i % 5) * 32 + (Math.floor(i / 5) % 2) * 14} ${82 + Math.floor(i / 5) * 21 + jitter(i) * 5})`} /> },
  { id: 'eelgrass', dx: DX, x: 470, w: 165, lx: 545, shape: (i, c) => { const x = 478 + i * 7.8, b = bedL(x); return <path key={i} d={`M${x} ${b}q-5 -19 ${jitter(i) * 6} -${36 + jitter(i) * 18}M${x + 2} ${b}q5 -15 ${3 + jitter(i) * 6} -${28 + jitter(i + 3) * 15}`} stroke={c} strokeWidth="2.6" fill="none" strokeLinecap="round" /> } },
  { id: 'shellfish', x: 480, w: 155, lx: 555, shape: (i, c) => { const x = 490 + (i % 10) * 14.5 + (i > 9 ? 7 : 0); return <path key={i} d={SHELL} fill={c} transform={`translate(${x} ${bed(x) + 7 + (i > 9 ? 13 : 0)}) scale(.4)`} /> } },
  { id: 'salmon', x: 650, w: 135, lx: 706, shape: (i, c) => { const row = i < 8 ? 0 : i < 14 ? 1 : i < 18 ? 2 : 3, k = i - [0, 8, 14, 18][row]; return <path key={i} d={FISH} fill={c} transform={`translate(${658 + k * 16 + (row % 2) * 6} ${74 + row * 13 + jitter(i) * 3}) scale(.7)`} /> } },
  { id: 'beach', x: 800, w: 130, lx: 870, shape: (i, c) => { const x = 832 + (i % 10) * 10 + (i > 9 ? 5 : 0); return <circle key={i} cx={x} cy={bed(x) + 9 + (i > 9 ? 12 : 0)} r="4.2" fill={c} /> } },
  { id: 'shore', x: 945, w: 165, lx: 1030, shape: (i, c) => <rect key={i} x={966 + (i % 5) * 28 + (Math.floor(i / 5) % 2) * 5} y={62 + Math.floor(i / 5) * 28} width={22 + jitter(i) * 5} height={19 + jitter(i + 3) * 6} rx={6 + jitter(i) * 5} fill={c} /> },
  { id: 'protected', x: 1125, w: 155, lx: 1202, shape: (i, c) => <path key={i} d="M0-13L7-2H4L9 7H2V12H-2V7H-9L-4-2H-7Z" fill={c} transform={`translate(${1146 + (i % 5) * 28 + (Math.floor(i / 5) % 2) * 5} ${74 + Math.floor(i / 5) * 28 + jitter(i) * 3})`} /> },
]

function Scene({ index, sc, h, region, only, onOpen, className }) {
  const tip = useChartTip(), z0 = ZONES.find((z) => z.id === only)
  const seabed = 'M-390 200' + Array.from({ length: 170 }, (_, i) => i * 10 - 390).map((x) => `L${x} ${x <= 960 ? bed(x) : 44}`).join('') + 'V200Z'
  return (
    <svg className={className} viewBox={z0 ? `${Math.min(960, Math.max(-375, z0.x + (z0.dx || 0) + z0.w / 2 - 165))} 42 330 146` : '-375 -38 1665 230'} role="group">
      <defs>
        <linearGradient id="cw" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#1c5a78" /><stop offset="1" stopColor="#07202f" /></linearGradient>
        <linearGradient id="cb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#6d5f49" /><stop offset="1" stopColor="#2c2820" /></linearGradient>
      </defs>
      <rect x="-390" y="60" width="1690" height="140" fill="url(#cw)" />
      <path d={seabed} fill="url(#cb)" />
      {/* the slick: as opaque as the share of the spill still floating */}
      <path d="M-390 57Q-195 53 0 57T280 58T560 57T880 60L880 66Q720 64 560 66T280 66T0 66T-390 66Z" fill={OIL} opacity={Math.min(1, sc.budget[h][0] * 1.4)} />
      {ZONES.filter((z) => !z0 || z === z0).map((z) => {
        const t = THEMES.find((x) => x.id === z.id), r = mainRow(index, sc, t, region), f = r ? r.f(h) : 0
        const k = f > 0 ? Math.max(1, Math.round(f * N)) : 0
        const press = onOpen ? { tabIndex: 0, role: 'button', onClick: () => onOpen(z.id), onKeyDown: (e) => { if (e.key === 'Enter') onOpen(z.id) } } : {}
        return (
          <g key={z.id} transform={z.dx ? `translate(${z.dx} 0)` : undefined} className={s.zone} aria-label={`${t.name}: ${r ? amountOf(r, h) : 'no data'}`} {...press} {...(r ? tip(tipOf(r, h, t.name)) : {})}>
            <rect className={s.hit} x={z.x - 6} y="-35" width={z.w + 6} height="224" rx="8" />
            {Array.from({ length: N }, (_, i) => z.shape(i, !r ? '#475569' : i < k ? t.oil : t.color))}
            {z.over}
            {!z0 && <>{nameLines(t.name).map((l, i, all) => <text key={l} x={z.lx} y={(all.length > 1 ? -24 : -15) + i * 16} className={s.zName}>{l}</text>)}
              <text x={z.lx} y="17" className={s.zPct}>{r ? <>{num(r.at(h).mid, r.unit)}<tspan className={s.zAmt}> {unitOf(r)}</tspan></> : 'no data'}</text>
              <text x={z.lx} y="34" className={s.zAmt}>{!r ? `for ${REGIONS.find((g) => g.id === region).short}` : restOf(r, h)}</text>
              {r && asideOf(t, region) && <text x={z.lx} y="50" className={s.zAmt}>({asideOf(t, region)})</text>}</>}
          </g>
        )
      })}
    </svg>
  )
}

export default function Cutaway({ index, sc, h, maxH, onSeek }) {
  const [region, setRegion] = useState('sjc'), [open, setOpen] = useState(null), [more, setMore] = useState(false), tip = useChartTip()
  const t = THEMES.find((x) => x.id === open)
  if (t) return (
    <section className={`${s.side} ${s.mini} ${s.opened}`} aria-label={t.name}>
      <header className={s.head}><div><h2>{t.name}</h2></div><button type="button" className={s.btn} onClick={() => setOpen(null)}>Back</button></header>
      <Scene {...{ index, sc, h, region }} only={open} className={s.sceneIn} />
      <Detail noPhoto t={t} region={region} onRegion={setRegion} {...{ index, sc, h, maxH, onSeek }} />
      <p className={s.small}><RangeKey /></p>
      <Rights />
    </section>
  )
  return (
    <section data-bottom-strip className={`${s.strip}${more ? ` ${s.more}` : ''}`} aria-label="What lives where the oil goes">
      <header className={s.stripHead}>
        <h2>What lives where the oil goes</h2>
        <div className={s.stripKey}><InfoLine about="How to read this drawing" info="Each drawing is cut into 20 shapes. When oil reaches 1 out of 20 parts of the kelp, 1 kelp plant changes color. Once a shape changes, it stays that way. The drawing is not to scale. Click any part to learn more.">
          <b>{h ? `After ${elapsed(h)}` : 'Hour 0'}</b><span><i style={{ background: OIL }} />Floating oil got here</span><span><i style={{ background: ASHORE }} />Oil washed up here</span>
        </InfoLine></div>
        <RegionTabs region={region} onRegion={setRegion} />
      </header>
      <PlaceMenu region={region} onRegion={setRegion} />
      <MoreButton up more={more} onMore={setMore} />
      <div className={s.miniScene}>
        {THEMES.map((x) => { const r = mainRow(index, sc, x, region); return r && (
          <button key={x.id} type="button" onClick={() => setOpen(x.id)} {...tip(tipOf(r, h, asideOf(x, region) ? `${x.name} (${asideOf(x, region)})` : x.name))}><FillIcon t={x} f={r.f(h)} /><MiniText t={x} r={r} h={h} more={more} /></button>
        ) })}
      </div>
      <Scene {...{ index, sc, h, region }} onOpen={setOpen} className={s.scene} />
      <Rights />
    </section>
  )
}
