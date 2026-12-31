import { useEffect, useState } from 'react'
import TimeBar, { speedGroup } from '../components/timebar/TimeBar.jsx'

const fmtUTC = (ms) => {
  const d = new Date(ms)
  return `${d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })} · ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} UTC`
}
const fmtDate = (ms) => new Date(ms).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
// Monthly tapes (Climate TRACE) name the month, never a day.
const fmtMonth = (ms) => new Date(ms).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const fmtLocal = (ms) => new Date(ms).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })
const fmtRunShort = (ms) => {
  const d = new Date(ms)
  return `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })} ${String(d.getUTCHours()).padStart(2, '0')}z`
}

/**
 * The time bar for a ReplayController: the shared EarthAtlas bar (components/timebar/TimeBar.jsx) fed with the replay's
 * clock: the date & time on screen (UTC + viewer's local), the frame's provenance as the label's tooltip.
 */
export default function TransportBar({ controller, radarShownMs, sourceName, sourceUrl, shifted, range, onRange, mini, clock }) {
  const [, force] = useState(0)
  useEffect(() => controller.subscribe(() => force((n) => n + 1)), [controller])

  const c = controller
  const meta = c.tape.metaAt(c.t)
  const live = c.atLive
  const daily = c.daily
  // The readout names the FRAME on screen (nearest), not the interpolated
  // clock — a minute-by-minute clock churned 60×/s and was unreadable. Daily
  // and weekly fields are dated, not timed (every frame is the 12:00Z field).
  // US radar on screen (Precipitation, zoomed into the US): the bar names
  // the RADAR frame — 10-min archive steps, minutes-old live frame — and the
  // satellite frame beside it rides in the caveat slot. One clock would be
  // wrong for half a stitched map.
  const satMs = meta.valid_ms
  // Negative = the radar owns this view but has no frame at this step.
  const radarGap = radarShownMs != null && radarShownMs < 0 && !c.playing
  const radarMs = radarShownMs != null && !daily ? Math.abs(radarShownMs) : null
  // clock: falling rain (half-hourly) is playing on a slower layer's bar, so the label is the bar's own time, to the half hour.
  const shownMs = clock ? Math.round(c.t / 1.8e6) * 1.8e6 : radarMs && (radarShownMs > 0 || radarGap) ? radarMs : satMs
  const fmtT = (ms) => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })
  const radarNote = radarGap ? `no radar frame here yet · satellite ${fmtT(satMs)}`
    : radarShownMs > 0 && Math.abs(radarShownMs - satMs) >= 60000 ? `satellite ${fmtT(satMs)}` : ''
  const fk = meta.frame_kind
  const kindBase = meta.kindLabel ? meta.kindLabel
    : meta.event
    ? (meta.live ? 'all quakes of the past 24 h' : c.playing ? 'quakes as they happen' : 'all quakes of this day')
    : meta.live
    ? (daily ? 'latest daily field' : 'forecast valid now')
    : fk ? (meta.lead_h > 0 ? `${fk} (+${meta.lead_h} h)` : fk)
      : meta.lead_h === 0 ? 'analysis' : `short-range analysis (+${meta.lead_h} h)`
  // A frame's caveat rides with its description (e.g. a partial day).
  const kind = meta.note ? `${kindBase} — ${meta.note}` : kindBase
  // "model run" only where a run exists (forecast leads, live, CAMS/GFS analyses).
  const stepH = Math.round(c.stepMs / 3.6e6)
  const showRun = !meta.event && (meta.live || meta.lead_h > 0 || !fk || fk === 'analysis')
  const runLabel = (showRun ? ` · run ${fmtRunShort(meta.run_ms)}` : '') + (meta.smoothed ? ' · smoothed toward next analysis' : '')
  // While playing, per-frame detail (lead hours, run time) alternates frame
  // to frame — GFS tapes interleave a run's analysis with its +3 h step — and
  // reads as flicker. Playback shows a steady description of the tape; the
  // exact frame provenance appears the moment you pause or scrub.
  const stepWord = c.weekly ? 'weekly' : daily ? 'daily' : stepH === 1 ? 'hourly' : `every ${stepH} h`
  const steady = meta.steadyLabel ? meta.steadyLabel
    : meta.event ? `${fk} · one day at a time` : `${fk ? fk.replace(/, weekly$/, '') : 'model analyses'}, ${stepWord}`
  const windowOptions = c.windowOptions
  // The status slot after the date is the one visible caveat line: transient
  // states first, else the frame's own note (a partial day's "so far today").
  const status = c.buffering ? 'loading…' : c.holding && c.playing ? 'restarting ↻' : [meta.note, radarNote, c.note].filter(Boolean).join(' · ')

  const monthly = !!meta.monthLabel
  const fineMin = c.fineStepMs && c.fineStepMs < c.stepMs ? Math.round(c.fineStepMs / 6e4) : null
  const stepTitle = monthly ? 'one month' : c.weekly ? 'one week' : daily || meta.dayLabel ? 'one day' : fineMin ? `${fineMin} minutes` : c.stepMs < 3.6e6 ? `${Math.round(c.stepMs / 6e4)} minutes` : `${stepH} hours`
  // A monthly tape steps one frame (= one month); every other dated tape steps days.
  const step = (dir, big) => (monthly ? c.stepFrames(dir) : daily || meta.dayLabel ? c.stepDays(c.weekly ? 7 * dir : dir) : c.stepFrames(big ? 8 * dir : dir))
  // Its last frame is the latest PUBLISHED month, not the present moment.
  const liveWord = meta.liveBadge ? 'Latest' : 'Now'
  const spanDays = Math.min(31, Math.max(1, Math.round((c.end_ms - c.start_ms) / 8.64e7)))
  // The shared EarthAtlas bar (components/timebar): this file only works out what the replay's clock should say.
  return (
    <TimeBar shifted={shifted} mini={mini} timeZone="UTC"
      label={meta.monthLabel ? fmtMonth(shownMs) : daily || meta.dayLabel ? fmtDate(shownMs) : fmtUTC(shownMs)}
      labelTitle={`${sourceName} · ${c.playing && !live ? steady : `${kind}${runLabel}`}`}
      sub={!daily && !meta.dayLabel ? `(${fmtLocal(shownMs)})` : null}
      status={status}
      live={live} liveLabel={liveWord} goLiveLabel={meta.liveBadge ? 'Go to latest' : 'Go to now'} onLive={() => c.toLive()}
      endLabel={liveWord}
      playing={c.playing} onToggle={() => c.toggle()} onStep={step} stepTitle={stepTitle}
      min={c.windowStart} max={c.end_ms} step={60000} value={c.t} onSeek={(v) => { c.pause(); c.seek(v) }}
      groups={[
        speedGroup(c.speed, (x) => c.setSpeed(x)),
        ...(onRange ? [{ caption: 'Range', value: range, onChange: onRange, options: [{ value: 'short', label: `${spanDays} d` }, { value: 'year', label: '1 y' }] }]
          : windowOptions.length > 1 ? [{ caption: 'Range', value: c.windowDays, onChange: (d) => c.setWindowDays(d), options: windowOptions.map((d) => ({ value: d, label: `${d} d` })) }] : []),
      ]}
    />
  )
}
