// Rivers and streams on a map (lib/rivers.js), for every site. `auto` turns them on by themselves (/inmotion: while Flooding is
// on); a click in the basemap menu overrides that, and the link keeps the choice as `rv=1` or `rv=0`.
import { useEffect, useState } from 'react'
import { addRivers, loadRivers, removeRivers, seatRivers } from '../../lib/rivers.js'

export const writeRivers = (sp, rivers) => { if (rivers.pick != null) sp.set('rv', rivers.pick ? '1' : '0') }

export default function useRivers(mapRef, { mapReady, auto = false } = {}) {
  const [entry, setEntry] = useState(null)
  const [pick, setPick] = useState(() => ({ 1: true, 0: false })[new URLSearchParams(window.location.search).get('rv')] ?? null)
  const on = !!entry && (pick ?? auto)
  useEffect(() => { let live = true; loadRivers().then((e) => { if (live) setEntry(e) }); return () => { live = false } }, [])
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady || !on) return undefined
    let timer = 0
    const apply = () => { try { addRivers(map, entry) } catch (err) { console.warn('[rivers] could not draw:', err) } }
    const seat = () => { timer ||= setTimeout(() => { timer = 0; try { seatRivers(map) } catch { /* style changing: the next event seats them */ } }, 300) }
    apply()
    map.on('style.load', apply); map.on('styledata', seat)
    return () => { clearTimeout(timer); map.off('style.load', apply); map.off('styledata', seat); try { removeRivers(map) } catch { /* map gone */ } }
  }, [mapRef, mapReady, on, entry])
  // Clicking back to what `auto` would do clears the choice, so Flooding goes on deciding.
  return { available: !!entry, on, pick, coverage: entry?.coverage, toggle: () => setPick(!on === auto ? null : !on) }
}
