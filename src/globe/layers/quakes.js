/**
 * Earthquakes for the globe viewer: /quakes/vr, /quakes/dome (contract: ../contract/schema.js).
 *
 * Data and colors are not held here. Both come from src/quakes/quakesService.js, the same module /quakes and
 * /inmotion read, so the three can never disagree: the USGS M2.5+ past-month feed and the magnitude ramp.
 */
import { fetchQuakes, MAG_RAMP } from '../../quakes/quakesService.js'

export const descriptor = {
  id: 'quakes',
  title: 'Earthquakes',
  unit: 'M',
  unit_before: true,
  value_label: 'Magnitude',
  value_range: [2.5, 8],
  color_ramp: MAG_RAMP,
  credit: { text: 'USGS Earthquake Hazards Program', url: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php' },
  refresh_seconds: 300,
  max_features: 3000,
  default_window_days: 7,
  significant_value: 4.5,
  playback: { span_days: 30, seconds_at_1x: 30, trail_hours: 48 },
}

const KM_PER_MILE = 1.609344
const short = (n) => (n < 10 ? n.toFixed(1).replace(/\.0$/, '') : String(Math.round(n)))

/** Depth in miles first, km after: "6.2 mi (10 km)". USGS publishes km. */
export function depthText(km) {
  return `${short(km / KM_PER_MILE)} mi (${short(km)} km)`
}

/** One quakesService event → one contract feature. */
export function toFeature(e) {
  const details = [
    { name: 'Depth', value: depthText(e.depth) },
    { name: 'Time', value: new Date(e.time).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }) },
  ]
  if (e.felt) details.push({ name: 'Felt reports', value: `${e.felt.toLocaleString('en-US')} ${e.felt === 1 ? 'person' : 'people'}` })
  if (e.tsunami) details.push({ name: 'Tsunami', value: 'USGS flagged this event for tsunami information' })
  return {
    type: 'Feature',
    id: String(e.id),
    geometry: { type: 'Point', coordinates: [e.lng, e.lat, e.depth] },
    properties: {
      time: new Date(e.time).toISOString(),
      value: e.mag,
      label: `M${e.mag.toFixed(1)}, ${e.place}`,
      details,
      source_url: e.url,
    },
  }
}

/** The past 30 days at M2.5+, exactly what fetchQuakes('2.5') returns, as a contract FeatureCollection. */
export async function load(signal) {
  const events = await fetchQuakes('2.5', signal)
  return { type: 'FeatureCollection', features: events.map(toFeature) }
}

export default { descriptor, load }
