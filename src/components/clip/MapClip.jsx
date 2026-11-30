/**
 * "Record a clip" for a standard EarthAtlas map page: one line of wiring per site.
 *
 *   <MapClip mapRef={mapRef} label="Quakes" photos={photos}
 *            sources={() => ['Earthquakes: U.S. Geological Survey']} when={() => 'Nov 27 – Nov 28'} />
 *
 * The video shows the map, its popups and pins, and the user's pans, zooms and clicks (clipRecorder.js +
 * clipDomLayer.js). What is burned into the picture, because platforms strip everything else:
 *   sources   the data on screen, as short "What: Who" credits (array, or a function read every frame so a layer
 *             switched on mid-take is credited from that frame on)
 *   photos    the page's useMapPhotos() value: credits the imagery actually shown
 *   when      () => the time the map is showing. Not needed on a page with the shared time bar
 *             (components/timebar): its label is read off the page each frame. Otherwise today's date.
 * A partner's logo is added by ClipStudio from the host's brand (lib/brand.js). Only a page that is one partner's
 * tool on every address passes `brand` (the same object it gives SiteBrand): /shoreline → Friends of the San Juans.
 * Pages with their own canvases over the map (/inmotion) use ClipStudio directly.
 */
import { useCallback, useRef } from 'react'
import ClipStudio from './ClipStudio.jsx'
import { photoCreditText } from '../basemap/index.js'

const today = () => new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
const timeBarText = () => document.querySelector('[data-time-label]')?.textContent?.trim()

export default function MapClip({ mapRef, label, sources, photos, when, brand, className, defaultMode = 'live', getDomRoot, domSelector }) {
  const live = useRef(null)
  live.current = { sources, photos, when }
  const getMap = useCallback(() => mapRef.current, [mapRef])
  const getBrand = useCallback(() => ({
    sourceLine: () => {
      const { sources: s, photos: p, when: w } = live.current
      const list = typeof s === 'function' ? s() : s
      return [...(list || []), photoCreditText(p), (w && w()) || timeBarText() || today()].filter(Boolean).join(' · ')
    },
    shareUrl: window.location.href,
    siteLabel: label,
    logoUrl: brand?.logo?.dark || null,
    partnerTitle: brand?.title || null,
  }), [label, brand])
  return <ClipStudio getMap={getMap} getBrand={getBrand} defaultMode={defaultMode} className={className} getDomRoot={getDomRoot} domSelector={domSelector} />
}
