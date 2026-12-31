import styles from './MeasurePicker.module.css'
import own from './WetGroundPicker.module.css'
import { RAIN_HUE, RAIN_WINDOWS, SOIL_HUE, SOIL_MODES } from './wetGround.js'

/**
 * Falling rain, rain totals (1, 3 or 7 days) and soil (how wet, or the daily change), in any mix: a lit choice clicked again goes
 * off. The top-center pill of MeasurePicker, with its choices laid out instead of in a popover.
 */
export default function WetGroundPicker({ falling, rain, soil, onPick, loading, stackTop }) {
  const btn = (key, label, hue, lit, busy, pick) => (
    <button key={key} type="button" className={own.opt} aria-pressed={lit} onClick={pick}
      style={lit ? { background: `${hue}38`, borderColor: hue } : undefined}>
      {label}{busy && lit ? ' …' : ''}
    </button>
  )
  return (
    <div className={`${styles.wrap} ${own.place}`} style={stackTop ? { top: stackTop } : undefined}>
      <div className={`${styles.pill} ${own.bar}`} role="group" aria-label="Show falling rain, rainfall total and soil wetness">
        <span className={own.set}>
          {btn('falling', <><span className={own.wide}>Falling rain</span><span className={own.slim}>Falling</span></>, '#60a5fa', falling, false, () => onPick('rain'))}
        </span>
        <span className={own.rule} aria-hidden="true" />
        <span className={own.set} role="group" aria-label="Rainfall total">
          <span className={`${styles.pillLead} ${own.lead}`}>Rain<span className={own.wide}> total</span></span>
          {RAIN_WINDOWS.map((w) => btn(w.id, <>{w.days}<span className={own.wide}>{w.days === 1 ? ' day' : ' days'}</span><span className={own.slim}>d</span></>, RAIN_HUE, rain === w.id, loading.rain, () => onPick('wetrain', w.id)))}
        </span>
        <span className={own.rule} aria-hidden="true" />
        <span className={own.set} role="group" aria-label="Soil wetness">
          <span className={`${styles.pillLead} ${own.lead}`}>Soil</span>
          {SOIL_MODES.map((m) => btn(m.id, m.label, SOIL_HUE, soil === m.id, loading.soil, () => onPick('soilwet', m.id)))}
        </span>
      </div>
    </div>
  )
}
