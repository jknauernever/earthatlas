import { useMemo } from 'react'
import DateWindowBar from '../../components/timebar/DateWindowBar.jsx'

const MS_PER_DAY = 86400000

/**
 * TimeSlider — the date window under the map.
 *
 * Props:
 *   sightings — full unfiltered array (used to derive date range)
 *   value     — { start: string|null, end: string|null }, nulls = full extent
 *   onChange  — ({ start, end }) => void
 */
export default function TimeSlider({ sightings, value, onChange }) {
  const { minDate, maxDate, totalDays } = useMemo(() => {
    if (!sightings || sightings.length === 0) return { minDate: null, maxDate: null, totalDays: 0 }

    let min = null
    let max = null
    for (const s of sightings) {
      if (!s.date) continue
      if (!min || s.date < min) min = s.date
      if (!max || s.date > max) max = s.date
    }
    if (!min || !max) return { minDate: null, maxDate: null, totalDays: 0 }

    const days = Math.round((new Date(max + 'T12:00:00') - new Date(min + 'T12:00:00')) / MS_PER_DAY)
    return { minDate: min, maxDate: max, totalDays: days }
  }, [sightings])

  // Must be after all hooks — early returns before hooks violate Rules of Hooks
  if (!minDate || !maxDate || totalDays < 1) return null
  // The shared EarthAtlas time bar, docked under the map (components/timebar/DateWindowBar.jsx).
  return <DateWindowBar minDate={minDate} maxDate={maxDate} value={value} onChange={onChange} open />
}
