// The ruler button for any EarthAtlas map, under the basemap button (from /fire; the tool itself is lib/measureTool.js):
// click two points, read the distance; the line stays until × or a new measurement.
import { useEffect, useRef, useState } from 'react'
import { createMeasureTool } from '../lib/measureTool.js'
import s from './MeasureControl.module.css'

/** For the address bar: 'lat,lng,lat,lng' <-> [[lng, lat], [lng, lat]] */
export const lineToParam = (l) => l.map(([lng, lat]) => `${lat.toFixed(5)},${lng.toFixed(5)}`).join(',')
export const paramToLine = (t) => { const v = (t || '').split(',').map(Number); return v.length === 4 && v.every(Number.isFinite) ? [[v[1], v[0]], [v[3], v[2]]] : null }

/** toolRef: gets the tool, so the page's own click and hover can check toolRef.current?.isArmed(). className: the site's position. */
export default function MeasureControl({ mapRef, mapReady, toolRef, initialLine, onLine, className = '' }) {
  const [on, setOn] = useState(false), [has, setHas] = useState(false), [drawing, setDrawing] = useState(false), first = useRef(initialLine), cb = useRef(onLine)
  cb.current = onLine
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady) return
    const t = toolRef.current = createMeasureTool(map, { onChange: ({ armed, hasLine, drawing: d, line }) => {
      setOn(armed); setHas(hasLine); setDrawing(d); cb.current?.(line)
      map.getContainer().classList.toggle(s.measuring, armed)
    } })
    if (first.current) t.setLine(first.current)
    first.current = null
    return () => { toolRef.current = null; try { t.destroy() } catch { /* the map went first */ } }
  }, [mapRef, mapReady, toolRef])
  const label = on ? 'Cancel measuring' : has ? 'Measure again' : 'Measure distance'
  return (
    <>
      <div className={`${s.ctl} ${className}`}>
        <button type="button" className={on ? s.btnOn : s.btn} aria-pressed={on} aria-label={label} title={label} onClick={() => { const t = toolRef.current; if (t) { if (on) t.disarm({ keep: false }); else t.arm() } }}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 15.5 15.5 2 22 8.5 8.5 22 2 15.5z" /><path d="m6.5 11 2 2" /><path d="m9.5 8 2 2" /><path d="m12.5 5 2 2" /></svg>
        </button>
        {!on && has && <button type="button" className={s.clear} aria-label="Remove the line" title="Remove the line" onClick={() => toolRef.current?.clear()}>×</button>}
      </div>
      {on && <div className={s.hint} role="status">{drawing ? 'Now click the second point.' : 'Click two points to measure between them.'}</div>}
    </>
  )
}
