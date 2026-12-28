import Cutaway from './Cutaway.jsx'
import SpillClock from './SpillClock.jsx'
import FieldGuide from './FieldGuide.jsx'
import { BigNumber, Scoreboard } from './Dashboards.jsx'
import { useMapView } from './mapView.js'
import s from './designs.module.css'

// Josh dropped oil against the response and compare spills, then renumbered the rest 1-3 (2026-12-26)
const DESIGNS = [[1, 'Under the water', Cutaway], [2, 'Spill clock', SpillClock], [3, 'Field guide', FieldGuide],
  [4, 'Scoreboard', Scoreboard], [5, 'One big number', BigNumber]]
export default function ImpactDesigns({ design, setDesign, ...props }) {
  const view = useMapView(props.index, design > 0 ? props.sc : null, props.map)
  const D = DESIGNS.find(([n]) => n === design)?.[2]
  return (
    <>
      <div className={s.switch} role="tablist" aria-label="Design options">
        {DESIGNS.map(([n, name]) => <button key={n} type="button" role="tab" aria-selected={design === n} className={design === n ? s.tabOn : s.tab} onClick={() => setDesign(n)}>{n}. {name}</button>)}
        <button type="button" className={s.tab} onClick={() => setDesign(design > 0 ? -design : -design || 1)}>{design > 0 ? 'Hide' : 'Show'}</button>
      </div>
      {D && props.sc && <D {...props} {...view} />}
    </>
  )
}
