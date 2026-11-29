/**
 * The time bar for pages that filter sightings by date (explore pages, /species): the band is the dates shown (drag it
 * to move, drag a handle to widen or narrow), "Show" has quick picks, play slides it forward a day at a time. Docked under the map.
 *
 *   minDate / maxDate   'YYYY-MM-DD' ends of the timeline
 *   value               { start, end } ISO dates; null = that end of the timeline (when `open`)
 *   onChange({ start, end })
 *   open                true: emit null at the ends (explore: "all data"); false: always emit dates (/species)
 */
import { useEffect, useState } from 'react'
import TimeBar, { speedGroup } from './TimeBar.jsx'

const DAY = 8.64e7
const ms = (d) => Date.parse(`${d}T12:00:00Z`)
const iso = (t) => new Date(t).toISOString().slice(0, 10)
const fmt = (t) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
const SPANS = [['all', 'All'], [1, '24 h'], [7, 'Week'], [30, 'Month']]

export default function DateWindowBar({ minDate, maxDate, value, onChange, open = false, className }) {
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)
  const min = ms(minDate), max = ms(maxDate)
  const lo = value.start ? Math.max(min, ms(value.start)) : min
  const hi = value.end ? Math.min(max, ms(value.end)) : max
  const len = Math.max(DAY, hi - lo)
  const set = (a, b) => {
    const e = Math.max(min + DAY, Math.min(max, b)), s = Math.max(min, Math.min(e - DAY, a))
    onChange({ start: open && s <= min ? null : iso(s), end: open && e >= max ? null : iso(e) })
  }
  useEffect(() => {
    if (!playing) return undefined
    const id = setInterval(() => { if (hi >= max) setPlaying(false); else set(hi + DAY - len, hi + DAY) }, 500 / speed)
    return () => clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, speed, hi, len, max])
  const days = Math.round(len / DAY)
  const isAll = lo <= min && hi >= max
  return (
    <TimeBar docked className={className} timeZone="UTC"
      label={days <= 1 ? fmt(hi) : `${fmt(lo)} – ${fmt(hi)}`} sub={isAll ? 'all data' : `${days} day${days === 1 ? '' : 's'}`}
      playing={playing} onToggle={() => { if (!playing && hi >= max) set(min, min + len); setPlaying((v) => !v) }}
      onStep={(dir) => { setPlaying(false); set(lo + dir * DAY, hi + dir * DAY) }} stepTitle="one day"
      min={min} max={max} step={DAY} minSpan={DAY} range={[lo, hi]} onRange={([a, b]) => { setPlaying(false); set(a, b) }}
      endLabel={fmt(max)} formatHover={fmt}
      groups={[
        { caption: 'Show', value: isAll ? 'all' : SPANS.find(([d]) => d === days && hi >= max)?.[0] ?? null,
          onChange: (d) => { setPlaying(false); if (d === 'all') set(min, max); else set(max - d * DAY, max) },
          options: SPANS.filter(([d]) => d === 'all' || d === 1 || d * DAY < max - min).map(([d, label]) => ({ value: d, label })) },
        speedGroup(speed, setSpeed),
      ]}
    />
  )
}
