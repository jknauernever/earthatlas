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
      {row(<svg width="11" height="10" viewBox="0 0 24 22" aria-hidden="true"><path d="M12 1.5 23 20.5H1Z" fill={FLOOD_LEVELS.find((f) => f.l === 1).color} stroke="#1a1a1a" strokeWidth="1.6" strokeLinejoin="round" /><path d="M12 8v6M12 16.6v1.6" stroke="#1a1a1a" strokeWidth="2.6" strokeLinecap="round" /></svg>, 'Small triangle beside a dot: NOAA forecasts flooding, or worse flooding', s.next)}
      {row(<svg width="15" height="15" viewBox="0 0 15 15" aria-hidden="true"><circle cx="7.5" cy="7.5" r="6.5" fill={OK_COLOR} stroke="#06210f" strokeWidth="1.4" /><path d="M7.5 11V4.2M4.6 7l2.9-2.9L10.4 7" fill="none" stroke="#04140c" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>, 'Arrow in a dot: rising over the past 12 hours (zoom in)')}
      <div className={styles.legendNoteText}>Rivers with no NOAA flood level, compared with their past month:</div>
      {ABOVE.map((a) => row(<i className={styles.floodDot} style={{ width: 11, height: 11, background: a.color, borderColor: '#06210f' }} />, a.label))}
      {row(<i className={styles.floodDot} style={{ width: 11, height: 11, background: LOW_COLOR, borderColor: '#06210f' }} />, 'Low water')}
      {row(<i className={styles.floodDot} style={{ width: 9, height: 9, background: QUIET_COLOR, borderColor: '#0b1a2a' }} />, 'No recent reading')}
      {row(<i className={styles.floodBox} style={{ background: `${WARN_COLOR}33`, borderColor: WARN_COLOR }} />, s.warnAt ? `Flood warning area (as of ${new Date(s.warnAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })})` : 'Flood warning area', s.warnings)}
      {row(<i className={styles.floodBox} style={{ background: WATER_COLOR, borderColor: '#5ff0ff' }} />, 'Likely under water (zoom in)')}
      {row(<i style={{ width: 16, height: 12, flex: 'none', border: '1.5px solid #ff9d1f', background: 'rgba(255,157,31,0.7)' }} />, 'Solid color: flooded land now, in the flood color')}
      {row(<i style={{ width: 16, height: 12, flex: 'none', background: 'linear-gradient(#78d6ff88 30%, #0084ff 30% 70%, #78d6ff88 70%)' }} />, 'Blue: the normal river. Light blue: water likely over its banks, but below the level NOAA calls a flood')}
      {row(<i className={styles.floodDotted} />, 'Yellow dots: close to flooding. Shows the land that goes under at flood level')}
      {row(<i style={{ width: 16, height: 12, flex: 'none', border: '1.5px dashed #ff3b3b', background: 'repeating-linear-gradient(135deg, #ff3b3b 0 1.5px, rgba(255,59,59,0.2) 1.5px 5px)' }} />, 'Red stripes: land NOAA forecasts to flood, not under water yet')}
      {row(<svg width="8" height="15" viewBox="0 0 8 15" aria-hidden="true"><rect x="1" y="1" width="6" height="13" rx="2" fill="#0b1a2a" stroke="#fff" /><rect x="2" y="6" width="4" height="7" fill={OK_COLOR} /></svg>, 'Feet below or over the official flood level (zoom in)')}
      {s.outside && <div className={styles.legendNoteText}>Flooding covers the past 7 days. Move the time bar there to see it.</div>}
    </div>
  )
}
