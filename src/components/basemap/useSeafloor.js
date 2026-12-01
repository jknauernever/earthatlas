// The seafloor depth layer on a map, shared by every site that shows it (lib/seafloor.js). On by default on every site
// (Josh 2026-12-01); turning it off is kept in the URL as `sf=0`. Links from when it was off by default carry `sf=1`, which
// still reads as on. Re-applied on every style.load and after the photo choice changes, so it stays over the photos.
import { useEffect, useState } from 'react'
import { addSeafloor, removeSeafloor, loadSeafloorIndex } from '../../lib/seafloor.js'

/** Writes the layer's state into URLSearchParams (left out when on, the default). */
export const writeSeafloor = (sp, seafloor) => { if (seafloor?.available && !seafloor.on) sp.set('sf', '0') }

/**
 * mapRef: ref to the mapboxgl.Map; mapReady: true after its first style.load; photo: the site's photo choice (useMapPhotos),
 * so the layer re-seats itself over newly added aerials.
 * Returns { available, on, toggle, index, mapRef }: `available` is false where no bake's index can be read.
 */
export default function useSeafloor(mapRef, { mapReady, photo } = {}) {
  const [index, setIndex] = useState(null)
  const [on, setOn] = useState(() => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('sf') !== '0')
  useEffect(() => { let live = true; loadSeafloorIndex().then((j) => { if (live) setIndex(j) }); return () => { live = false } }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady || !index) return
    if (!on) { removeSeafloor(map); return }
    const apply = () => { try { addSeafloor(map, index) } catch (err) { console.warn('[seafloor] could not draw:', err) } }
    apply()
    // After the photo hook's own style.load handler (it was registered first), so the aerials end up underneath.
    map.on('style.load', apply)
    return () => { map.off('style.load', apply) }
  }, [mapRef, mapReady, index, on, photo])

  return { available: !!index, on, toggle: () => setOn((v) => !v), index, mapRef, mapReady }
}
