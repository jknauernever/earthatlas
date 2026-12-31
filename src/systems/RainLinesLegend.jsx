import { RAIN_FILL, RAIN_LINES, RAIN_LINE_COLORS } from './wetMix.js'
import styles from './SystemsApp.module.css'

/** Rainfall total's key bands: outlines filled with light blue and raindrops. */
export default function RainLinesLegend() {
  return (
    <div>
      <div style={{ display: 'flex', gap: 3 }}>
        {RAIN_LINES.map((l, i) => (
          <div key={l.inches} style={{ flex: 1, textAlign: 'center' }}>
            <svg width="100%" height="16" viewBox="0 0 30 16" preserveAspectRatio="none" aria-hidden="true" style={{ display: 'block', background: '#16323a', borderRadius: 3 }}>
              <rect width="30" height="16" fill={RAIN_LINE_COLORS.fill} fillOpacity={1 - (1 - RAIN_FILL) ** (i + 1)} />
              {Array.from({ length: 2 * i + 1 }, (_, n) => {
                const x = (n + 0.5) * (30 / (2 * i + 1)), y = 2 + ((n * 5) % 7)
                return <line key={n} x1={x} x2={x} y1={y} y2={y + 5} stroke="#e1f3ff" strokeWidth="1.2" />
              })}
            </svg>
            <span style={{ fontSize: 11 }}>{l.inches}+</span>
          </div>
        ))}
      </div>
      <p className={styles.legendNoteText}>Inches of rain. More drops and a deeper blue mean more rain fell.</p>
    </div>
  )
}
