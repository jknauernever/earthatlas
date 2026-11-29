/**
 * /whalewatch time bar: LIVE, or hour by hour through the past week. The shared EarthAtlas bar (components/timebar),
 * driven by plain props. "Show" sets the hours shown: each boat's travel and the whale reports.
 */
import TimeBar, { speedGroup } from '../components/timebar/TimeBar.jsx'
import { timeLabel } from '../components/timebar/timeLabel.js'

const H = 3600
// US Pacific time. Not America/Vancouver: British Columbia stopped changing clocks in 2026 and stays on daylight time, so in
// winter Vancouver's clock is an hour ahead of Washington's (Josh 2026-11-28: the label read 11:08 PM PDT at 10:08 PM PST).
const ZONE = 'America/Los_Angeles'
const fmtUTC = (s) => `${String(new Date(s * 1000).getUTCHours()).padStart(2, '0')}:${String(new Date(s * 1000).getUTCMinutes()).padStart(2, '0')} UTC`   // minutes run while time plays
const fmtDay = (s) => new Date(s * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: ZONE })
export const TRAIL_HOURS = [1, 3, 6, 12, 24]   // quick picks for the hours shown: travel behind each boat and whale reports (Josh 2026-11-28)
export const MAX_TRAIL_HOURS = 168              // the handles can stretch it to the whole week

export default function WhaleTimeBar({ start, end, t, onT, playing, onPlaying, speed, onSpeed, trailH, onTrailH, shifted, newestFix, liveStatus }) {
  const live = t == null
  const at = live ? end : t
  const clamp = (x) => Math.max(start, Math.min(end, x))
  const seek = (s) => { onPlaying(false); const n = clamp(s); onT(n >= end ? null : n) }
  return (
    <TimeBar shifted={shifted} timeZone={ZONE}
      // The label is only the time shown: the window's hours up to now (LIVE) or to the hour picked.
      label={timeLabel({ at: live ? Math.floor(Date.now() / 60000) * 60 : at, hours: onTrailH ? trailH : 0, timeZone: ZONE })}
      sub={live ? null : `(${fmtUTC(at)})`}
      status={live && liveStatus ? liveStatus : live && newestFix ? `newest on record ${fmtDay(newestFix)}` : ''}
      live={live} onLive={() => { onPlaying(false); onT(null) }}
      playing={playing} onToggle={() => { if (!playing && live) onT(clamp(end - 24 * H)); onPlaying(!playing) }}
      onStep={(dir, big) => seek(at + dir * (big ? 24 : 1) * H)} stepTitle="one hour"
      min={start * 1000} max={end * 1000}
      // The hours shown are a range on the timeline: drag the band to move it, a handle to show more or fewer hours
      // (whole hours, at least one). Without onTrailH: a single moment.
      {...(onTrailH
        ? { step: H * 1000, minSpan: H * 1000, range: [(at - trailH * H) * 1000, at * 1000],
            onRange: ([a, b]) => { onTrailH(Math.max(1, Math.round((b - a) / (H * 1000)))); seek(b / 1000) } }
        : { step: 600000, value: at * 1000, onSeek: (ms) => seek(ms / 1000) })}
      groups={[
        ...(onTrailH ? [{ caption: 'Show', value: trailH, onChange: onTrailH,
          options: TRAIL_HOURS.map((h) => ({ value: h, label: `${h} h`, title: `Show the last ${h === 1 ? 'hour' : `${h} hours`}: each boat’s travel and the whale reports` })) }] : []),
        speedGroup(speed, onSpeed),
      ]}
    />
  )
}
