/**
 * Pick one spot, inside a form (the entry editor in the "Edit this map" dialog). A single-purpose map: aerial only,
 * no datasets. Three ways to set the spot (Josh 2026-11-17), all here:
 *   - type a place or address: the site's own search (GeoSearch, the same one as the box at the top of the page)
 *   - click a spot on the map
 *   - move the map: the pin stays in the middle, so wherever the map stops is the spot
 * The form's latitude / longitude fields follow, and typing in them moves this map (value → map).
 *
 *   <LocationPicker value={{ lon, lat } | null} onChange={(loc) => …} start={{ center: [lon, lat], zoom }} color placeholder />
 *
 * A new entry has no spot until the person does one of the three (the pin shows faint until then).
 * Each time this opens counts as one Mapbox map load; only signed-in editors ever open it.
 */
import { useEffect, useRef, useState } from 'react'
import mapboxgl from 'mapbox-gl'
import 'mapbox-gl/dist/mapbox-gl.css'
import GeoSearch from '../components/GeoSearch.jsx'
import { flyToSearchResult } from '../lib/eaGeoSearch.js'
import { mapboxToken } from '../lib/mapboxToken.js'
import s from './EditDialog.module.css'

const round = (v) => Math.round(v * 1e6) / 1e6
const NEAR = 2e-6   // the form's numbers are rounded to 6 places; closer than this is the same spot

export default function LocationPicker({ value, onChange, start, color = '#2563eb', placeholder = 'Search an address or place…' }) {
  const boxRef = useRef(null)
  const mapRef = useRef(null)
  const valueRef = useRef(value)
  valueRef.current = value
  const changeRef = useRef(onChange)
  changeRef.current = onChange
  const [failed, setFailed] = useState(false)
  const intentRef = useRef(false)   // our own click / search move is under way (it counts as the person choosing)

  useEffect(() => {
    if (!mapboxToken || !boxRef.current) { setFailed(true); return }
    mapboxgl.accessToken = mapboxToken
    const v = valueRef.current
    let map
    try {
      map = new mapboxgl.Map({
        container: boxRef.current, style: 'mapbox://styles/mapbox/satellite-streets-v12',
        center: v ? [v.lon, v.lat] : start?.center || [-123.0, 48.55], zoom: v ? Math.max(start?.zoom || 0, 15) : start?.zoom ?? 10,
        attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false,
      })
    } catch { setFailed(true); return }
    map.addControl(new mapboxgl.AttributionControl({ compact: true }), 'bottom-right')
    map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'top-right')
    map.touchZoomRotate.disableRotation()
    // Wherever the map stops is the spot, unless it only moved to show the value it was given
    // Only moves the person made count: the map also reports a "move" when it is merely resized.
    map.on('moveend', (e) => {
      const mine = intentRef.current
      intentRef.current = false
      if (!e.originalEvent && !mine) return
      const c = map.getCenter(), cur = valueRef.current
      if (cur && Math.abs(cur.lon - c.lng) < NEAR && Math.abs(cur.lat - c.lat) < NEAR) return
      changeRef.current({ lon: round(c.lng), lat: round(c.lat) })
    })
    map.on('click', (e) => { intentRef.current = true; map.easeTo({ center: e.lngLat, duration: 350 }) })
    mapRef.current = map
    const ro = new ResizeObserver(() => map.resize())
    ro.observe(boxRef.current)
    return () => { ro.disconnect(); map.remove(); mapRef.current = null }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // A value set from outside (typed numbers, "Use my location", a photo's spot) moves the map under the pin
  useEffect(() => {
    const map = mapRef.current
    if (!map || !value) return
    const c = map.getCenter()
    if (Math.abs(value.lon - c.lng) < NEAR && Math.abs(value.lat - c.lat) < NEAR) return
    map.jumpTo({ center: [value.lon, value.lat], zoom: Math.max(map.getZoom(), 14) })
  }, [value])

  return (
    <div className={s.picker}>
      <div className={s.pickerSearch}>
        <GeoSearch placeholder={placeholder} inputName="ea-entry-place"
          proximity={() => { const c = mapRef.current?.getCenter(); return c ? { lng: c.lng, lat: c.lat } : undefined }}
          onSelect={(r) => { intentRef.current = true; flyToSearchResult(mapRef.current, r, { duration: 700, maxZoom: 16, padding: 30 }) }} />
      </div>
      <div className={s.pickerMapWrap}>
        <div ref={boxRef} className={s.pickerMap} role="application" aria-label="Map for choosing the location" />
        {failed ? <div className={s.pickerFail}>The map didn’t load. Type the latitude and longitude below.</div> : (
          <svg className={`${s.pickerPin} ${value ? '' : s.pickerPinFaint}`} width="30" height="40" viewBox="0 0 30 40" aria-hidden="true">
            <path d="M15 1C7.3 1 1 7.2 1 14.8 1 25 15 39 15 39s14-14 14-24.2C29 7.2 22.7 1 15 1z" fill={color} stroke="#fff" strokeWidth="2.5" />
            <circle cx="15" cy="14.5" r="4.5" fill="#fff" />
          </svg>
        )}
      </div>
      <div className={s.pickerHint}>{value ? 'Search above, click a spot, or move the map under the pin.' : 'Not placed yet: search above, click a spot, or move the map under the pin.'}</div>
    </div>
  )
}
