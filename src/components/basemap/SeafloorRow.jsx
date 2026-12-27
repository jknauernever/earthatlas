// The left-panel row for the seafloor depth layer, the same on every site (components/basemap/useSeafloor.js).
import { useEffect, useState } from 'react'
import { DatasetRow, LegendSwatchRow } from '../panel/index.js'
import { seafloorDepthAt, seafloorArea, seafloorSourceIds, SEAFLOOR_HUE, SEAFLOOR_CONTOURS_FROM, SEAFLOOR_SOURCES } from '../../lib/seafloor.js'

const RAMP = 'linear-gradient(90deg, #3f8fb0, #2f7a9c, #22627f, #1a4e68, #123c52, #0c2c3e)'
const Icon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M2 7c2.5-2 5-2 7.5 0s5 2 7.5 0 3.5-1.6 5-1.6" /><path d="M2 20l5-6 4 3 5-7 6 10" />
  </svg>
)

/** The depth under the pointer and whose it is, read from the tiles; its own state, so the site does not re-render on every move. */
function DepthAtPointer({ seafloor, plain }) {
  const [hit, setDepth] = useState(null)
  const depth = hit?.depth, source = hit && SEAFLOOR_SOURCES[hit.source]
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
      {depth == null ? plain ? 'Point at the water to see how deep it is.' : 'Point at the water for the depth there'
        : plain ? <>About {Math.round(depth * 3.28084).toLocaleString('en-US')} feet deep where you are pointing, <a href={source.href} target="_blank" rel="noopener noreferrer" style={{ color: 'inherit' }}>{source.short}</a></>
        : <>{depth.toFixed(1)} m ({Math.round(depth * 3.28084)} ft) below {source.zero} under the pointer, <a href={source.href} target="_blank" rel="noopener noreferrer" style={{ color: 'inherit' }}>{source.short}</a></>}
    </LegendSwatchRow>
  )
}

/** site: the storage-key prefix ("ships", "shiptraffic", "spillrisk"); seafloor: what useSeafloor returned; plain: sixth-grade wording (/spillrisk). */
export default function SeafloorRow({ site, seafloor, plain, look }) {
  if (!seafloor?.available) return null
  const ids = seafloorSourceIds(seafloor.index)
  return (
    <DatasetRow look={look} storageKey={`${site}.seafloor`} name="Seafloor depth" sub={plain ? undefined : seafloorArea(seafloor.index)} hue={SEAFLOOR_HUE} icon={<Icon />}
      on={seafloor.on} onToggle={seafloor.toggle}
      legend={<>
        <LegendSwatchRow swatch={<span style={{ width: 36, height: 10, borderRadius: 2, background: RAMP }} />}>
          {plain ? 'Light is shallow, dark is deep. Zoom in to see depth lines.' : `Shallow to deep; depth lines from zoom ${SEAFLOOR_CONTOURS_FROM}`}
        </LegendSwatchRow>
        <DepthAtPointer seafloor={seafloor} plain={plain} />
      </>}
      info={<>
        {plain ? <>How deep the water is. Light blue is shallow and dark blue is deep. Zoom in close and lines show the depth. This map is not safe for steering a boat.{' '}</> : <>The shape of the seafloor: a blue tint, lighter where shallow and darker where deep, with shading on its slopes. It is nearly solid when zoomed out and thins as you zoom in, so docks and boats in the photo still show.
        Zoomed in to {SEAFLOOR_CONTOURS_FROM} and closer, depth lines every 10 m, and every 2 m down to 20 m.{' '}
        {ids.length > 1
          ? 'Each source measures depth from its own zero, so depths step a little where two meet; the readout under the pointer names the source and its zero.'
          : `Depths are below ${SEAFLOOR_SOURCES[ids[0]].zero}, not below low tide as on a nautical chart.`}{' '}
        Not for navigation.{' '}</>}
        Data:{' '}
        {ids.map((id, i) => (
          <span key={id}>{i ? '; ' : ''}<a href={SEAFLOOR_SOURCES[id].href} target="_blank" rel="noopener noreferrer">{SEAFLOOR_SOURCES[id].credit}</a></span>
        ))}.
      </>} />
  )
}
