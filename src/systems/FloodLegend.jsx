import { useSyncExternalStore } from 'react'
import { BAR_ZOOM, CALM_ZOOM, FLOOD_LEVELS, LOW_COLOR, NEAR_COLOR, OK_COLOR, QUIET_COLOR, QUIET_ZOOM, WARN_COLOR, WATER_ZOOM, floodSnap, floodStage } from './floodsData.js'
import { RIVER_COLOR, RIVER_SOURCES } from '../lib/rivers.js'
import styles from './SystemsApp.module.css'

const colorOf = (l) => FLOOD_LEVELS.find((f) => f.l === l).color
const triangle = (color, w) => (
  <svg width={w} height={w * 0.92} viewBox="0 0 24 22" aria-hidden="true"><path d="M12 1.5 23 20.5H1Z" fill={color} stroke="#1a1a1a" strokeWidth="1.6" strokeLinejoin="round" /><path d="M12 8v6M12 16.6v1.6" stroke="#1a1a1a" strokeWidth="2.6" strokeLinecap="round" /></svg>
)
const dot = (color, size, ring) => <i className={styles.floodDot} style={{ width: size, height: size, background: color, borderColor: ring }} />
const land = (style) => <i className={styles.floodLand} style={style} />

/**
 * Flooding's legend: one color scale with how many of each are on the map at the moment the time bar shows, then only the marks
 * that are drawn at this zoom. The whole story of each mark is in its mouseover and in the row's (i).
 */
export default function FloodLegend({ rivers }) {
  const s = useSyncExternalStore(floodSnap.subscribe, floodSnap.get)
  const zoom = useSyncExternalStore(floodStage.subscribe, floodStage.get)
  const count = (n) => n != null && !s.outside && <b className={styles.floodCount}>{n}</b>
  const row = (mark, label, about, n) => (
    <div key={about} className={styles.legendRow} title={about}>
      <span className={styles.floodMark}>{mark}</span>
      <span>{label}</span>
      {count(n)}
    </div>
  )
  const step = (mark, color, label, about, n) => (
    <div key={label} className={styles.floodStep} title={about}>
      <span className={styles.floodStepMark}>{mark}</span>
      <i style={{ background: color }} />
      <span>{label}</span>
      {n != null && !s.outside && <b>{n}</b>}
    </div>
  )
  return (
    <div className={styles.legendRows}>
      <div className={styles.floodScale} role="group" aria-label="River levels, lowest to highest">
        {zoom >= CALM_ZOOM && step(dot(OK_COLOR, 11, '#06210f'), OK_COLOR, 'Below', 'The river is below its official flood level')}
        {step(triangle(NEAR_COLOR, 15), NEAR_COLOR, 'Close', 'Close to flooding: the river has passed the level where NOAA starts to watch it', s.near)}
        {[...FLOOD_LEVELS].reverse().map((f) => step(dot(f.color, f.size), f.color, f.label.replace(' flood', ''), f.label, s.counts[f.l]))}
      </div>
      {row(triangle(colorOf(1), 11), 'Flooding forecast', 'Small triangle beside a dot: NOAA forecasts flooding there, or worse flooding than now', s.next)}
      {row(<i className={styles.floodBox} style={{ background: `${WARN_COLOR}33`, borderColor: WARN_COLOR }} />,
        s.warnAt ? `Flood warning area (as of ${new Date(s.warnAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })})` : 'Flood warning area', 'An official flood warning is in force here', s.warnings)}
      {rivers?.on && row(<i style={{ width: 16, height: 2.5, borderRadius: 2, background: RIVER_COLOR }} />,
        <>Rivers and streams, <a href={RIVER_SOURCES[0].url} target="_blank" rel="noopener noreferrer" style={{ color: 'inherit' }}>USGS</a></>, 'Zoom in to see smaller ones. Point at a line for its name')}
      {zoom >= WATER_ZOOM && <>
        {row(land({ background: '#0084ff' }), 'Normal river', 'The river at its normal width')}
        {row(land({ background: '#78d6ff88' }), 'Water over its banks', 'Low ground that is likely under water, while the river is still below the level NOAA calls a flood')}
        {row(land({ background: `linear-gradient(90deg, ${colorOf(1)} 33%, ${colorOf(2)} 33% 66%, ${colorOf(3)} 66%)` }), 'Flooded land, in the flood color', 'Land likely under water now: orange minor, red moderate, purple major')}
        {row(<i className={styles.floodDotted} />, 'Goes under at flood level', 'Close to flooding: the land that goes under water if the river reaches flood level')}
        {row(land({ border: '1.5px dashed #ff3b3b', background: 'repeating-linear-gradient(135deg, #ff3b3b 0 1.5px, rgba(255,59,59,0.2) 1.5px 5px)' }), 'Forecast to flood', 'Land NOAA forecasts to flood that is not under water yet')}
      </>}
      {zoom >= QUIET_ZOOM && <>
        {row(<svg width="15" height="15" viewBox="0 0 15 15" aria-hidden="true"><circle cx="7.5" cy="7.5" r="6.5" fill={OK_COLOR} stroke="#06210f" strokeWidth="1.4" /><path d="M7.5 11V4.2M4.6 7l2.9-2.9L10.4 7" fill="none" stroke="#04140c" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>, 'Rising', 'The river has risen over the past 12 hours')}
        {row(<span className={styles.floodPair}>{dot(LOW_COLOR, 9, '#06210f')}{dot(QUIET_COLOR, 9, '#0b1a2a')}</span>, 'Low water, no recent reading', 'Brown: low water. Gray: no recent reading')}
      </>}
      {zoom >= BAR_ZOOM && row(<svg width="8" height="15" viewBox="0 0 8 15" aria-hidden="true"><rect x="1" y="1" width="6" height="13" rx="2" fill="#0b1a2a" stroke="#fff" /><rect x="2" y="6" width="4" height="7" fill={OK_COLOR} /></svg>, 'Feet from flood level', 'Feet below or over the official flood level. A full bar means flooding')}
      {zoom >= QUIET_ZOOM && <div className={styles.legendNoteText}>Some rivers have no NOAA flood level. There, the color shows how far the river is above normal, not flooding.</div>}
      {s.outside && <div className={styles.legendNoteText}>Flooding covers the past 7 days. Move the time bar there to see it.</div>}
    </div>
  )
}
