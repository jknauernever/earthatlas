/**
 * The time bar's main label, for any site that uses TransportBar's look (Josh 2026-11-28): it states only the time the map
 * is showing, a moment or a range, and never names the layers (those live in the left panel).
 *
 *   timeLabel({ at })              → "Sat, Nov 28 · 9:00 PM PST"
 *   timeLabel({ at, hours: 3 })    → "Sat, Nov 28 · 6:00 – 9:00 PM PST"      (the `hours` up to `at`)
 *   a range crossing midnight      → "Nov 27, 9 PM – Nov 28, 3 AM PST"
 *   a whole day                    → "Nov 27 – Nov 28 · 9:37 PM PST"
 *
 * `at` is epoch seconds. The year is added when it isn't the current one.
 */
export function timeLabel({ at, hours = 0, timeZone = 'UTC', now = Date.now() }) {
  const zoneOf = (d) => new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'short' }).formatToParts(d).find((p) => p.type === 'timeZoneName')?.value || ''
  const yearOf = (d) => new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric' }).format(d)
  const thisYear = yearOf(new Date(now))
  const date = (d) => d.toLocaleDateString('en-US', { timeZone, weekday: 'short', month: 'short', day: 'numeric', ...(yearOf(d) !== thisYear ? { year: 'numeric' } : {}) })
  const time = (d) => d.toLocaleTimeString('en-US', { timeZone, hour: 'numeric', minute: '2-digit' })
  const end = new Date(at * 1000)
  if (!hours) return `${date(end)} · ${time(end)} ${zoneOf(end)}`
  const start = new Date((at - hours * 3600) * 1000)
  // Two days: no weekdays, so the label still fits a phone-width bar.
  const day = (d) => d.toLocaleDateString('en-US', { timeZone, month: 'short', day: 'numeric', ...(yearOf(d) !== thisYear ? { year: 'numeric' } : {}) })
  const brief = (d) => time(d).replace(':00', '')   // "3 PM": whole hours need no minutes here
  // A whole number of days ends at the clock time it starts at: say that time once ("Nov 27 – Nov 28 · 9:37 PM PST").
  if (date(start) !== date(end) && time(start) === time(end)) return `${day(start)} – ${day(end)} · ${time(end)} ${zoneOf(end)}`
  if (date(start) !== date(end)) return `${day(start)}, ${brief(start)} – ${day(end)}, ${brief(end)} ${zoneOf(end)}`
  // Same half of the day: say AM / PM once ("6:00 – 9:00 PM").
  const [t0, t1] = [time(start), time(end)]
  const short = t0.slice(-2) === t1.slice(-2) ? t0.replace(/\s?[AP]M$/, '') : t0
  return `${date(end)} · ${short} – ${t1} ${zoneOf(end)}`
}
