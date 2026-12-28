// "Current map" (Josh 2026-12-27): the same rows as the other places, counted over the ~550 m squares in view, again after every move.
import { useEffect, useMemo, useState } from 'react'
import { loadLand, loadNear, tally, tallyLand } from '../nearby.js'
import { THEMES } from './model.jsx'

const LAND = [['homes', 'Homes', ['wa-homes', 'bc-homes']], ['value', 'Property value', ['wa-value']], ['parks', 'Parks and preserves', ['wa-parks', 'bc-parks']], ['roads', 'Roads', ['wa-roads']],
  ['water', 'Public water systems', ['wa-water']], ['fire', 'Fire and ambulance stations', ['wa-fire']], ['ferry', 'Ferry terminals', ['wa-ferry', 'bc-ferry']]]

/** { index, sc } with the region 'map' added; index.mapState: 'loading', 'ready' or 'error' */
export function useMapView(index, sc, map) {
  const [data, setData] = useState(null), [box, setBox] = useState(null)
  useEffect(() => {
    if (!map) return
    const read = () => { const b = map.getBounds(); setBox([b.getSouth(), b.getNorth(), b.getWest(), b.getEast()]) }
    read(); map.on('moveend', read)
    return () => map.off('moveend', read)
  }, [map])
  useEffect(() => {
    if (!sc) return
    let live = true
    const t = setTimeout(() => Promise.all([loadNear(sc), loadLand(sc)]).then(([near, land]) => live && setData({ id: sc.id, near, land }), () => live && setData({ id: sc.id, error: true })), 1200)   // after the map itself
    return () => { live = false; clearTimeout(t) }
  }, [sc])
  return useMemo(() => {
    if (!sc) return { index, sc }
    const ready = data?.id === sc.id && !data.error && box
    const inside = ready && ((lat, lng) => lat >= box[0] && lat <= box[1] && lng >= box[2] && lng <= box[3])
    const rows = THEMES.map((t) => {
      const ids = [t.main.wa, t.main.bc].filter(Boolean)
      let r = ready ? tally(data.near, sc, t.id === 'herring' ? ids.slice(0, 1) : ids, inside) : { total: 0, by_hour: [] }
      if (ready && t.id === 'herring' && !r.total) r = tally(data.near, sc, ids.slice(1), inside)   // acres in Washington, miles of shore in B.C.: never added
      return { id: t.main.map, region: 'map', name: t.name, ...r, unit: r.unit || 'miles' }
    }).filter((r) => r.total > 0 || r.id === 'map-shore')
    const land = ready ? LAND.map(([id, name, ids]) => ({ id: `map-${id}`, region: 'map', name, ...tallyLand(data.land, sc, ids, inside) })).filter((r) => r.total > 0) : []
    return { index: { ...index, mapState: ready ? 'ready' : data?.id === sc.id && data.error ? 'error' : 'loading', shoreline: [...index.shoreline, ...rows], land: [...(index.land || []), ...land] },
      sc: { ...sc, shoreline: [...sc.shoreline, ...rows], land: [...(sc.land || []), ...land] } }
  }, [index, sc, data, box])
}
