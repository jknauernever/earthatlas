// The left-panel row for the seafloor depth layer, the same on every site (components/basemap/useSeafloor.js).
import { useEffect, useState } from 'react'
import { DatasetRow, LegendSwatchRow } from '../panel/index.js'
import { seafloorDepthAt, SEAFLOOR_HUE, SEAFLOOR_CONTOURS_FROM, SEAFLOOR_CREDIT, CUDEM_URL } from '../../lib/seafloor.js'

const RAMP = 'linear-gradient(90deg, #3f8fb0, #2f7a9c, #22627f, #1a4e68, #123c52, #0c2c3e)'
const Icon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M2 7c2.5-2 5-2 7.5 0s5 2 7.5 0 3.5-1.6 5-1.6" /><path d="M2 20l5-6 4 3 5-7 6 10" />
  </svg>
)

/** The depth under the pointer, read from the depth tiles; its own state, so the site does not re-render on every move. */
function DepthAtPointer({ seafloor }) {
  const [depth, setDepth] = useState(null)
  useEffect(() => {
    const map = seafloor.mapRef.current
    if (!map || !seafloor.mapReady || !seafloor.index) return
    let raf = 0, last = null, seq = 0
    const read = async () => {
      raf = 0
      const e = last, mine = ++seq
      if (!e) return
      const d = await seafloorDepthAt(seafloor.index, e.lngLat.lng, e.lngLat.lat, map.getZoom())
      if (mine === seq) setDepth(d)
    }
    const onMove = (e) => { last = e; if (!raf) raf = requestAnimationFrame(read) }
    const onOut = () => { last = null; seq++; setDepth(null) }
    map.on('mousemove', onMove); map.on('mouseout', onOut)
    return () => { if (raf) cancelAnimationFrame(raf); map.off('mousemove', onMove); map.off('mouseout', onOut) }
  }, [seafloor.mapRef, seafloor.mapReady, seafloor.index])
  return (
    <LegendSwatchRow swatch={<span style={{ width: 8, height: 8, borderRadius: '50%', border: `1.4px solid ${SEAFLOOR_HUE}`, boxSizing: 'border-box' }} />}>
      {depth == null ? 'Point at the water for the depth there'
        : <>{depth.toFixed(1)} m ({Math.round(depth * 3.28084)} ft) under the pointer, <a href={CUDEM_URL} target="_blank" rel="noopener noreferrer" style={{ color: 'inherit' }}>NOAA CUDEM</a></>}
    </LegendSwatchRow>
  )
}

/** site: the storage-key prefix ("ships", "shiptraffic", "spillrisk"); seafloor: what useSeafloor returned. */
export default function SeafloorRow({ site, seafloor }) {
  if (!seafloor?.available) return null
  return (
    <DatasetRow storageKey={`${site}.seafloor`} name="Seafloor depth" sub={seafloor.index.area} hue={SEAFLOOR_HUE} icon={<Icon />}
      on={seafloor.on} onToggle={seafloor.toggle}
      legend={<>
        <LegendSwatchRow swatch={<span style={{ width: 36, height: 10, borderRadius: 2, background: RAMP }} />}>
          Shallow to deep; depth lines from zoom {SEAFLOOR_CONTOURS_FROM}
        </LegendSwatchRow>
        <DepthAtPointer seafloor={seafloor} />
      </>}
      info={<>
        The shape of the seafloor: a see-through tint, lighter where shallow and darker where deep, with shading on its slopes.
        Zoomed in to {SEAFLOOR_CONTOURS_FROM} and closer, depth lines every 10 m, and every 2 m down to 20 m. Depths are below the
        NAVD88 height zero, not below low tide as on a nautical chart. Not for navigation. Data:{' '}
        <a href={CUDEM_URL} target="_blank" rel="noopener noreferrer">{SEAFLOOR_CREDIT}</a>, NOAA National Centers for
        Environmental Information, not subject to copyright in the United States.
      </>} />
  )
}
