import styles from './MeasurePicker.module.css'
import own from './WetGroundPicker.module.css'
import { RAIN_HUE, RAIN_WINDOWS, SOIL_HUE } from './wetGround.js'

/**
 * Rainfall total (1, 3 or 7 days) or Soil wetness: one click swaps the picture and keeps the place and the moment, which is how
 * the two are compared. The top-center pill of MeasurePicker, with its choices laid out instead of in a popover.
 */
export default function WetGroundPicker({ value, onPick, loading, stackTop }) {
  const btn = (id, label, hue) => (
    <button key={id} type="button" className={own.opt} aria-pressed={value === id} onClick={() => onPick(id)}
      style={value === id ? { background: `${hue}38`, borderColor: hue } : undefined}>
      {label}{loading && value === id ? ' …' : ''}
    </button>
  )
  return (
    <div className={`${styles.wrap} ${own.place}`} style={stackTop ? { top: stackTop } : undefined}>
      <div className={`${styles.pill} ${own.bar}`} role="group" aria-label="Show rainfall total or soil wetness">
        <span className={`${styles.pillLead} ${own.lead}`}>Rain<span className={own.wide}> in</span></span>
        {RAIN_WINDOWS.map((w) => btn(w.id, w.label, RAIN_HUE))}
        <span className={own.rule} aria-hidden="true" />
        {btn('soil', <>Soil<span className={own.wide}> wetness</span></>, SOIL_HUE)}
      </div>
    </div>
  )
}
