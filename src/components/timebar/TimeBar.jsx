/**
 * The EarthAtlas time bar (Josh 2026-11-28): one design for every site that moves through time. Bottom of the map.
 *
 *   row 1  play · step back / forward · the time on screen (a moment or a range, never the layers) · named option
 *          groups ("Show 1 h 3 h …", "Speed 1× 2× 4×", "Range 7 d 14 d …") · Live
 *   row 2  the timeline: day marks, the thumb, and (when the site shows a window) an amber band = the hours shown
 * A bar too narrow for the groups in row 1 (phones, small windows) gives them a row of their own under the timeline.
 *
 * Presentational only: the site owns the clock. All times are epoch ms. Keyboard (space, ← →) is here too.
 * A date range (Josh 2026-11-28): pass `range` [start, end] and `onRange`. The timeline then shows the range as an amber
 * band with a handle on each side to widen or narrow it, and the band itself drags to move the whole range.
 * A site whose timeline is not dates (/spillrisk: hours since the spill) passes its own `ticks` and `formatHover`, and can
 * put clickable `markers` on the timeline and a `note` line under it.
 * `dense` (Josh 2026-12-27, /spillrisk): the same bar about a third shorter. The steps and options stay in row 1 at every width, and the
 * note joins them there when there is room.
 * Sites: systems/TransportBar.jsx (/inmotion), whalewatch/WhaleTimeBar.jsx (/whalewatch), spillrisk/SpillriskApp.jsx.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import styles from './TimeBar.module.css'
import { timeLabel } from './timeLabel.js'

export const PLAY_SPEEDS = [1, 2, 4]
/** The Speed group every site uses: 1× / 2× / 4×, never a time interval. */
// plain: its caption is dropped when the group sits in row 1 (1× 2× 4× explains itself).
export const speedGroup = (speed, onSpeed) => ({ caption: 'Speed', plain: true, value: speed, onChange: onSpeed,
  options: PLAY_SPEEDS.map((x) => ({ value: x, label: `${x}×`, title: x === 1 ? 'Play at normal speed' : `Play ${x} times faster` })) })

const HOUR = 3.6e6, DAY = 8.64e7
/** Marks along the timeline: every 6 hours, day, week or month, by how long it is. Labels in `timeZone`. */
function ticksFor(min, max, timeZone) {
  const span = max - min
  if (!(span > 0)) return []
  const out = []
  const at = (t, label) => out.push({ pct: ((t - min) / span) * 100, label })
  if (span > 45 * DAY) {
    const d = new Date(min)
    for (let t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1); t < max; t = Date.UTC(new Date(t).getUTCFullYear(), new Date(t).getUTCMonth() + 1, 1)) {
      at(t, new Date(t).toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }))
    }
    return out
  }
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', hourCycle: 'h23', weekday: 'short', day: 'numeric', month: 'short' })
  const read = (t) => Object.fromEntries(parts.formatToParts(new Date(t)).map((p) => [p.type, p.value]))
  const sixHourly = span <= 1.5 * DAY, weekly = span > 10 * DAY
  let days = 0
  for (let t = Math.ceil(min / HOUR) * HOUR; t < max; t += HOUR) {
    const p = read(t), h = Number(p.hour)
    if (sixHourly) { if (h % 6 === 0) at(t, h === 0 ? `${p.weekday} ${p.day}` : `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`) }
    else if (h === 0) { if (!weekly || days % 7 === 0) at(t, weekly ? `${p.month} ${p.day}` : `${p.weekday} ${p.day}`); days++ }
  }
  return out
}

const Icon = ({ d, size = 14 }) => <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d={d} /></svg>
const PLAY = 'M4.5 2.6v10.8a.6.6 0 0 0 .92.5l8.4-5.4a.6.6 0 0 0 0-1L5.42 2.1a.6.6 0 0 0-.92.5z'
const PAUSE = 'M3.5 2.5h3v11h-3zM9.5 2.5h3v11h-3z'
const BACK = 'M3 3h1.6v10H3zM13 3.6v8.8a.5.5 0 0 1-.78.42L5.9 8.42a.5.5 0 0 1 0-.84l6.32-4.4a.5.5 0 0 1 .78.42z'
const FWD = 'M11.4 3H13v10h-1.6zM3 3.6v8.8a.5.5 0 0 0 .78.42l6.32-4.4a.5.5 0 0 0 0-.84L3.78 3.18A.5.5 0 0 0 3 3.6z'

/**
 * A date range on the timeline: the amber band is the range. Drag the band to move it; drag the handle on either side
 * to widen or narrow it. The handles sit outside the band, so they never cover each other, however short the range.
 * Keyboard: each part takes focus; arrows move it one step (shift: ten).
 */
function RangeTrack({ min, max, step, minSpan, range, onRange, onDrag }) {
  const ref = useRef(null)
  const drag = useRef(null)
  const span = Math.max(1e-9, max - min)
  const [a, b] = [Math.max(min, Math.min(max, range[0])), Math.max(min, Math.min(max, range[1]))]
  const snap = (v) => Math.round(v / step) * step
  const move = (part, da, from = [a, b]) => {
    let [s, e] = from
    if (part === 'start') s = Math.max(min, Math.min(e - minSpan, snap(s + da)))
    else if (part === 'end') e = Math.min(max, Math.max(s + minSpan, snap(e + da)))
    else { const d = Math.max(min - s, Math.min(max - e, snap(da))); s += d; e += d }
    if (s !== a || e !== b) onRange([s, e])
    return [s, e]
  }
  const down = (part) => (ev) => {
    ev.preventDefault(); ev.stopPropagation()
    ev.currentTarget.setPointerCapture?.(ev.pointerId)
    drag.current = { part, x: ev.clientX, from: [a, b], w: ref.current.getBoundingClientRect().width }
    onDrag?.(part, a, b)
  }
  // While a part is dragged, the white box follows it and reads that edge's own time (the whole range for the band).
  const onMove = (ev) => { const d = drag.current; if (d) { ev.stopPropagation(); const [s, e] = move(d.part, ((ev.clientX - d.x) / d.w) * span, d.from); onDrag?.(d.part, s, e) } }
  const up = () => { drag.current = null; onDrag?.(null) }
  const key = (part) => (ev) => {
    const dir = ev.key === 'ArrowLeft' ? -1 : ev.key === 'ArrowRight' ? 1 : 0
    if (!dir) return
    ev.preventDefault(); ev.stopPropagation()
    move(part, dir * step * (ev.shiftKey ? 10 : 1))
  }
  const part = (name, cls, label, now, style) => (
    <span role="slider" tabIndex={0} className={cls} style={style} aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={now}
      onPointerDown={down(name)} onPointerMove={onMove} onPointerUp={up} onPointerCancel={up} onKeyDown={key(name)} />
  )
  const l = ((a - min) / span) * 100, r = ((b - min) / span) * 100
  return (
    <div ref={ref} className={styles.rangeTrack}
      // A click on the bare track brings the range there, centred on the click.
      onPointerDown={(ev) => { const k = (ev.clientX - ref.current.getBoundingClientRect().left) / ref.current.getBoundingClientRect().width; move('band', min + k * span - (a + b) / 2) }}>
      {part('band', styles.band, 'Move the range', b, { left: `${l}%`, width: `${r - l}%` })}
      {part('start', styles.gripStart, 'Start of the range', a, { left: `${l}%` })}
      {part('end', styles.gripEnd, 'End of the range', b, { left: `${r}%` })}
    </div>
  )
}

/** A number that slides to each new target over `ms` (linear, on animation frames). ms = 0: the target itself. */
function useGlided(target, ms) {
  const [shown, setShown] = useState(target)
  const from = useRef(target)
  from.current = shown
  useEffect(() => {
    if (!(ms > 0) || target == null || from.current == null || !Number.isFinite(target)) { setShown(target); return undefined }
    const a = from.current, t0 = performance.now()
    let raf = 0
    const frame = (now) => {
      const k = Math.min(1, (now - t0) / ms)
      setShown(a + (target - a) * k)
      if (k < 1) raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [target, ms])
  return ms > 0 ? shown : target
}

export default function TimeBar({
  label, sub, status, labelTitle,          // the time on screen; a grey aside; an amber caveat; a tooltip for the label
  live, liveLabel = 'Live', goLiveLabel = 'Go live', onLive,
  playing, onToggle, onStep, stepTitle = 'one step',
  min, max, value, step = 60000, onSeek,   // the timeline, epoch ms
  windowMs = 0, endLabel = 'Now', timeZone = 'UTC',
  range, onRange, minSpan = 0,              // a date range: two handles and a band that moves (see RangeTrack)
  groups = [], shifted, mini, docked, dense, className = '',   // docked: in the page flow under a map, not floating over it
  ticks: ownTicks, formatHover, markers = [], note,   // ownTicks: [{ pct, label }]; markers: [{ pct, title, color, past, onClick }]
  glide = 0,   // ms: while a stepped site plays, slide the handle / band to each new value over this long (usePlayback's `glide`)
}) {
  // What the bar DRAWS. The site's value jumps a whole step at a time (an hour, a year); the bar slides there.
  const shownValue = useGlided(value, glide)
  const shownA = useGlided(range ? range[0] : undefined, glide), shownB = useGlided(range ? range[1] : undefined, glide)
  const shownRange = range ? [shownA ?? range[0], shownB ?? range[1]] : range
  // The bar starts to the right of the left-hand navigation only when that navigation reaches down to it (Josh
  // 2026-11-29: /inmotion's tall icon dock sat on top of the play button). Measured, not assumed: every left panel and
  // dock carries data-ea-left-nav (MapSheet does it for panels), and the bar takes the right edge of whichever of them
  // overlap its own height; a short panel or dock that ends above the bar leaves it the full width. Without any marked
  // navigation on the page, `shifted` decides as before. Phones: the bar spans the screen.
  const barRef = useRef(null)
  const [leftInset, setLeftInset] = useState(null)
  useEffect(() => {
    if (mini || docked || typeof ResizeObserver === 'undefined') { setLeftInset(null); return undefined }
    let raf = 0
    const ro = new ResizeObserver(() => queue())
    const measure = () => {
      raf = 0
      const bar = barRef.current, host = bar?.offsetParent
      if (!bar || !host) return
      ro.disconnect()
      ro.observe(host)
      if (window.matchMedia('(max-width: 768px)').matches) { setLeftInset(null); return }
      const hb = host.getBoundingClientRect(), bb = bar.getBoundingClientRect()
      let found = false, right = 0
      for (const el of document.querySelectorAll('[data-ea-left-nav]')) {
        const r = el.getBoundingClientRect()
        if (!r.width || !r.height) continue
        found = true
        ro.observe(el)
        if (r.bottom > bb.top - 10 && r.top < bb.bottom && r.right > hb.left) right = Math.max(right, r.right - hb.left)
      }
      const next = found ? Math.round(right ? right + 12 : 12) : null
      setLeftInset((cur) => (cur === next ? cur : next))
    }
    const queue = () => { if (!raf) raf = requestAnimationFrame(measure) }
    const mo = new MutationObserver(queue)   // a dock swapped for a panel, a panel mounted later
    mo.observe(document.body, { childList: true, subtree: true })
    window.addEventListener('resize', queue)
    document.addEventListener('transitionend', queue, true)   // a panel that slides away with a transform
    queue()
    return () => { cancelAnimationFrame(raf); ro.disconnect(); mo.disconnect(); window.removeEventListener('resize', queue); document.removeEventListener('transitionend', queue, true) }
  }, [mini, docked])
  // Space plays, arrows step (shift: the site's bigger step). Not while typing.
  const keys = useRef({})
  keys.current = { onToggle, onStep, docked }
  useEffect(() => {
    const onKey = (e) => {
      if (e.target && /input|textarea|select/i.test(e.target.tagName) && e.target.type !== 'range') return
      if (keys.current.docked) return   // a docked bar shares its page with other things: no page-wide keys
      if (e.key === ' ') { e.preventDefault(); keys.current.onToggle?.() }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); keys.current.onStep?.(-1, e.shiftKey) }
      else if (e.key === 'ArrowRight') { e.preventDefault(); keys.current.onStep?.(1, e.shiftKey) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const dateTicks = useMemo(() => (ownTicks ? [] : ticksFor(min, max, timeZone)), [ownTicks, min, max, timeZone])
  const ticks = ownTicks || dateTicks
  const [hover, setHover] = useState(null) // { pct, text }: the white box over the timeline
  const dragging = useRef(false)
  // Markers never take the mouse themselves: they sit close together and would block the thumb (Josh 2026-12-27). The timeline finds the
  // one under the pointer, shows its text, and a click that did not drag opens it. They stay buttons for the keyboard.
  const pressAt = useRef(null)
  const markerAt = (e) => {
    const r = e.currentTarget.getBoundingClientRect(), off = (m) => Math.abs(r.left + 8 + (r.width - 16) * m.pct / 100 - e.clientX)
    const m = markers.reduce((best, x) => (!best || off(x) < off(best) ? x : best), null)
    return m && off(m) <= 5 ? m : null
  }
  const tipText = (t) => (formatHover ? formatHover(t) : timeLabel({ at: t / 1000, timeZone }))
  const span = max - min
  const pct = span > 0 ? Math.max(0, Math.min(100, ((shownValue - min) / span) * 100)) : 100
  const bandPct = windowMs && span > 0 ? Math.min(pct, (windowMs / span) * 100) : 0

  const play = (
    <button type="button" className={styles.play} onClick={onToggle} title={playing ? 'Pause (space)' : 'Play (space)'} aria-label={playing ? 'Pause' : 'Play'}>
      <Icon d={playing ? PAUSE : PLAY} size={14} />
    </button>
  )
  if (mini) {
    // Compact pill (phones, while a popup is open): play and the time only.
    return <div className={`${styles.bar} ${styles.mini}`} role="region" aria-label="Time controls">{play}<span className={styles.label} data-time-label>{label}</span></div>
  }
  const steps = (cls) => onStep && (
    <span className={`${styles.steps} ${cls}`}>
      <button type="button" className={styles.iconBtn} onClick={() => onStep(-1, false)} title={`Back ${stepTitle} (←)`} aria-label={`Back ${stepTitle}`}><Icon d={BACK} /></button>
      <button type="button" className={styles.iconBtn} onClick={() => onStep(1, false)} title={`Forward ${stepTitle} (→)`} aria-label={`Forward ${stepTitle}`}><Icon d={FWD} /></button>
    </span>
  )
  // The option groups: beside the time label when the bar is wide enough, else in their own row (TimeBar.module.css).
  const groupEls = groups.map((g) => (
    <div key={g.caption} className={styles.group} role="radiogroup" aria-label={g.caption}>
      <span className={g.plain ? styles.captionPlain : styles.caption}>{g.caption}</span>
      <span className={styles.seg}>
        {g.options.map((o) => (
          <button key={String(o.value)} type="button" role="radio" aria-checked={g.value === o.value} title={o.title}
            className={g.value === o.value ? styles.optOn : styles.opt} onClick={() => g.onChange(o.value)}>{o.label}</button>
        ))}
      </span>
    </div>
  ))
  let lastLabelPct = -100
  return (
    <div ref={barRef} className={`${styles.bar} ${shifted ? styles.shifted : ''} ${docked ? styles.docked : ''} ${dense ? styles.dense : ''} ${className}`} role="region" aria-label="Time controls"
      style={leftInset != null ? { left: leftInset } : undefined}>
      <div className={styles.top}>
        {play}
        {steps(dense ? '' : styles.wideOnly)}
        <div className={styles.when}>
          <span className={styles.label} title={labelTitle} data-time-label>{label}</span>
          {sub && <span className={styles.sub}>{sub}</span>}
          {status && <span className={styles.status}>{status}</span>}
        </div>
        {dense && note && <div className={styles.noteInline}>{note}</div>}
        {groups.length > 0 && <div className={styles.inlineGroups}>{groupEls}</div>}
        {onLive && (
          <button type="button" className={live ? styles.liveOn : styles.live} onClick={onLive} aria-pressed={!!live}
            title={live ? 'Showing the newest data' : 'Jump to the newest data'}>
            <span className={styles.dot} />{live ? liveLabel : goLiveLabel}
          </button>
        )}
      </div>

      <div className={styles.timeline}
        onPointerMove={(e) => { if (dragging.current) return; const r = e.currentTarget.getBoundingClientRect(); const k = Math.max(0, Math.min(1, (e.clientX - r.left - 8) / (r.width - 16))); setHover({ pct: k * 100, text: (!e.buttons && markerAt(e)?.title) || tipText(min + k * span) }) }}
        onPointerDown={(e) => { pressAt.current = e.clientX }}
        onPointerUp={(e) => { const from = pressAt.current; pressAt.current = null; if (from != null && Math.abs(e.clientX - from) < 3) markerAt(e)?.onClick?.() }}
        onPointerLeave={() => { if (!dragging.current) setHover(null) }}>
        <div className={styles.track}>
          {ticks.map((tk, i) => <i key={i} className={styles.tick} style={{ left: `${tk.pct}%` }} />)}
          {/* A window: the amber band is the hours shown. No window: amber fills up to the time shown. */}
          {!range && <div className={styles.fill} style={windowMs ? { left: `${pct - bandPct}%`, width: `${bandPct}%`, minWidth: 4 } : { left: 0, width: `${pct}%` }} />}
        </div>
        {range
          ? <RangeTrack min={min} max={max} step={step} minSpan={minSpan} range={shownRange} onRange={onRange}
              onDrag={(part, s, e) => {
                dragging.current = !!part
                if (!part) return
                const at = part === 'start' ? s : part === 'end' ? e : (s + e) / 2
                setHover({ pct: span > 0 ? ((at - min) / span) * 100 : 0, text: part === 'band' ? `${tipText(s)} – ${tipText(e)}` : tipText(part === 'start' ? s : e) })
              }} />
          : <input className={styles.scrub} type="range" min={min} max={max} step={glide > 0 ? 'any' : step} value={glide > 0 ? shownValue : Math.round(value)}
              onChange={(e) => onSeek(Number(e.target.value))} aria-label="Move through time" aria-valuetext={typeof label === 'string' ? label : undefined} />}
        {markers.map((m, i) => (
          <button key={i} type="button" className={m.past ? styles.markerPast : styles.marker} style={{ left: `calc(8px + (100% - 16px) * ${m.pct / 100})`, '--mk': m.color }}
            aria-label={m.title} onClick={m.onClick} />
        ))}
        {hover && span > 0 && <span className={styles.tip} style={{ left: `clamp(${hover.text.length * 3.2 + 10}px, calc(8px + (100% - 16px) * ${hover.pct / 100}), calc(100% - ${hover.text.length * 3.2 + 10}px))` }}>{hover.text}</span>}
      </div>
      <div className={styles.marks} aria-hidden="true">
        {ticks.map((tk, i) => {
          // Skip a label that would run into the one before it or into the end label.
          if (ownTicks && tk.pct > 99) return <span key={i} className={styles.markEnd}>{tk.label}</span>
          if (!ownTicks && (tk.pct - lastLabelPct < 11 || tk.pct > 86)) return null
          lastLabelPct = tk.pct
          return <span key={i} style={{ left: `${tk.pct}%` }} className={tk.pct < 4 ? styles.markFirst : styles.mark}>{tk.label}</span>
        })}
        {endLabel && !ownTicks && <span className={styles.markEnd}>{endLabel}</span>}
      </div>
      {note && <div className={styles.note}>{note}</div>}

      {!dense && (groups.length > 0 || onStep) && <div className={styles.controls}>{steps(styles.narrowOnly)}{groupEls}</div>}
    </div>
  )
}
