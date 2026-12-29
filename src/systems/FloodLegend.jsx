import { useSyncExternalStore } from 'react'
import { ABOVE, FLOOD_LEVELS, LOW_COLOR, NEAR_COLOR, OK_COLOR, QUIET_COLOR, WARN_COLOR, WATER_COLOR, floodSnap } from './floodsData.js'
import styles from './SystemsApp.module.css'

/** Flooding's legend: the color key, with how many of each are on the map at the moment the time bar shows. */
export default function FloodLegend() {
  const s = useSyncExternalStore(floodSnap.subscribe, floodSnap.get)
  const row = (mark, label, n) => (
    <div key={label} className={styles.legendRow}>
      <span className={styles.floodMark}>{mark}</span>
      <span>{label}</span>
      {n != null && !s.outside && <b className={styles.floodCount}>{n}</b>}
    </div>
  )
  return (
    <div className={styles.legendRows}>
      {FLOOD_LEVELS.map((f) => row(<i className={styles.floodDot} style={{ width: f.size, height: f.size, background: f.color }} />, f.label, s.counts[f.l]))}
      {row(<svg width="15" height="14" viewBox="0 0 24 22" aria-hidden="true"><path d="M12 1.5 23 20.5H1Z" fill={NEAR_COLOR} stroke="#1a1a1a" strokeWidth="1.6" strokeLinejoin="round" /><path d="M12 8v6M12 16.6v1.6" stroke="#1a1a1a" strokeWidth="2.6" strokeLinecap="round" /></svg>, 'Close to flooding', s.near)}
      {row(<i className={styles.floodDot} style={{ width: 11, height: 11, background: OK_COLOR, borderColor: '#06210f' }} />, 'Below flood level (zoom in)')}
      {row(<svg width="11" height="10" viewBox="0 0 24 22" aria-hidden="true"><path d="M12 1.5 23 20.5H1Z" fill={FLOOD_LEVELS.find((f) => f.l === 1).color} stroke="#1a1a1a" strokeWidth="1.6" strokeLinejoin="round" /><path d="M12 8v6M12 16.6v1.6" stroke="#1a1a1a" strokeWidth="2.6" strokeLinecap="round" /></svg>, 'Small triangle beside a gauge: NOAA forecasts flooding, or worse flooding, next', s.next)}
      <div className={styles.legendNoteText}>Rivers with no NOAA flood level, compared with their past month:</div>
      {ABOVE.map((a) => row(<i className={styles.floodDot} style={{ width: 11, height: 11, background: a.color, borderColor: '#06210f' }} />, a.label))}
      {row(<i className={styles.floodDot} style={{ width: 11, height: 11, background: LOW_COLOR, borderColor: '#06210f' }} />, 'Low water')}
      {row(<i className={styles.floodDot} style={{ width: 9, height: 9, background: QUIET_COLOR, borderColor: '#0b1a2a' }} />, 'No recent reading')}
      {row(<i className={styles.floodBox} style={{ background: `${WARN_COLOR}33`, borderColor: WARN_COLOR }} />, 'Flood warning area', s.warnings)}
      {row(<i className={styles.floodBox} style={{ background: WATER_COLOR, borderColor: '#5ff0ff' }} />, 'Likely under water (zoom in)')}
      {row(<i className={styles.floodDotted} />, 'Where water would reach: at NOAA’s forecast peak, or at flood level')}
      {row(<svg width="8" height="15" viewBox="0 0 8 15" aria-hidden="true"><rect x="1" y="1" width="6" height="13" rx="2" fill="#0b1a2a" stroke="#fff" /><rect x="2" y="6" width="4" height="7" fill={OK_COLOR} /></svg>, 'Feet to go to flood level (zoom in)')}
      {s.outside && <div className={styles.legendNoteText}>Flooding covers the past 7 days. Move the time bar there to see it.</div>}
    </div>
  )
}
