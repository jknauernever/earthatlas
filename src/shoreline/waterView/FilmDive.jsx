/**
 * Diving under at a film site (films.js): the water closes over the Immersive Shoreline View and the site's 360° film
 * plays in its place, in YouTube's own player (drag to look around). A site with several films lists them to choose.
 * The film's source link and its collection's credit stay on screen.
 * Look buttons turn the view through the player itself (YouTube's IFrame API: sphericalProperties), so looking around
 * never depends on a drag landing right; they show only when the player reports a 360° picture.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { FRIENDS_LOGO, FRIENDS_LOGO_SRCSET } from '../../friends/logo.js'
import { embedUrl, EMBED_ORIGIN } from './films.js'
import s from './WaterView.module.css'

/** The dome mark: a glass half-sphere on a ring of water. Drawn around (0, 0) = the middle of its base, r = half its width. */
export function Dome({ r = 24, color = '#a855f7', on = false }) {
  const k = r / 24
  return (
    <g transform={`scale(${k})`}>
      <ellipse cx="0" cy="2" rx="34" ry="9" fill="rgba(8,47,73,0.35)" stroke="#fff" strokeOpacity="0.85" strokeWidth="1.5" />
      <path d="M-24 0 A24 24 0 0 1 24 0 A24 7 0 0 1 -24 0 Z" fill={color} fillOpacity={on ? 0.9 : 0.72} stroke="#fff" strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M-24 0 A24 7 0 0 0 24 0" fill="none" stroke="#fff" strokeWidth="2.5" />
      <path d="M0 -24 A12 24 0 0 0 0 5 M0 -24 A12 24 0 0 1 0 5 M-21 -11 A24 6 0 0 0 21 -11" fill="none" stroke="#fff" strokeOpacity="0.6" strokeWidth="1.2" />
      <path d="M-15 -11 A17 17 0 0 1 -5 -20" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
      <path d="M-4.5 -13 L6.5 -7 L-4.5 -1 Z" fill="#fff" />
    </g>
  )
}

const LOOK_STEP = 24   // degrees a press turns the view (half that up and down)
const SPIN_RATE = 10   // degrees a second of the opening turn: a full circle in 36 seconds
const LOOK_LEFT = 1     // which way the player's yaw grows: 1 = a larger yaw looks left

export default function FilmDive({ site, rise = 800, startAt = 0, onClose }) {
  const [at, setAt] = useState(startAt)
  const [under, setUnder] = useState(false)   // the player goes in once the water has closed over the view
  useEffect(() => { setAt(startAt); setUnder(false); const t = setTimeout(() => setUnder(true), rise); return () => clearTimeout(t) }, [site.id]) // eslint-disable-line react-hooks/exhaustive-deps
  // Bubbles streaming up as the water closes over the view: placed once per dive
  const bubbles = useMemo(() => Array.from({ length: 26 }, (_, i) => ({ i, x: Math.random() * 100, d: 7 + Math.random() * 22, delay: Math.random() * 0.7, dur: 1.1 + Math.random() * 1.3 })), [site.id])
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  const film = site.films[Math.min(at, site.films.length - 1)]
  // Where the player is looking ({ yaw, pitch, roll, fov }, degrees), as it reports it; null until it does, or for a flat video
  const frameRef = useRef(null)
  const [view, setView] = useState(null)
  const viewRef = useRef(null)
  viewRef.current = view
  const spin = useRef(null)        // degrees left of the opening turn; null = not turning
  const playing = useRef(false)
  const tell = (msg) => frameRef.current?.contentWindow?.postMessage(JSON.stringify(msg), EMBED_ORIGIN)
  useEffect(() => {
    setView(null)
    if (!under) return undefined
    const onMsg = (e) => {
      if (e.origin !== EMBED_ORIGIN || e.source !== frameRef.current?.contentWindow) return
      let d; try { d = JSON.parse(e.data) } catch { return }
      const sp = d?.info?.sphericalProperties, st = d?.info?.playerState
      if (st != null) playing.current = st === 1
      if (sp && Number.isFinite(sp.yaw)) {
        // During the opening turn the player echoes the view it was just given; a view far from that is the person
        // dragging the picture, which ends the turn
        const mine = viewRef.current, off = mine ? Math.abs(((sp.yaw - mine.yaw + 540) % 360) - 180) + Math.abs(sp.pitch - mine.pitch) : 0
        if (spin.current != null && mine) { if (off > 15) spin.current = null; else return }
        viewRef.current = sp; setView(sp)
      }
    }
    window.addEventListener('message', onMsg)
    // The player starts reporting once it hears from the page; asked until it answers
    const ask = setInterval(() => { if (viewRef.current) clearInterval(ask); else tell({ event: 'listening', id: 1, channel: 'widget' }) }, 500)
    // The opening turn: once the film is playing, the view pans right through one full circle, so it is plain the
    // picture goes all the way around. It waits while the film is paused and ends at the first look button or drag.
    spin.current = 360; playing.current = false
    const turn = setInterval(() => {
      const v = viewRef.current
      if (spin.current == null || !v || !playing.current) return
      const step = Math.min(spin.current, SPIN_RATE * 0.05)
      const next = { ...v, yaw: (((v.yaw - LOOK_LEFT * step) % 360) + 360) % 360 }
      viewRef.current = next; setView(next)
      tell({ event: 'command', func: 'setSphericalProperties', args: [next] })
      spin.current = spin.current - step > 0.01 ? spin.current - step : null
    }, 50)
    return () => { window.removeEventListener('message', onMsg); clearInterval(ask); clearInterval(turn); spin.current = null }
  }, [under, film.id])
  const look = (dYaw, dPitch) => {
    const v = viewRef.current; if (!v) return
    spin.current = null
    const next = { ...v, yaw: (((v.yaw + dYaw) % 360) + 360) % 360, pitch: Math.max(-80, Math.min(80, v.pitch + dPitch)) }
    viewRef.current = next; setView(next)
    tell({ event: 'command', func: 'setSphericalProperties', args: [next] })
  }
  // Click and drag on the picture: the scene follows the pointer (drag right to look left, drag down to look up).
  // Our own layer over the player, so a drag always turns the view; a press that does not move plays or pauses.
  // YouTube's own controls along the top and bottom of the player stay uncovered.
  const grab = useRef(null)
  const dragDown = (e) => { e.stopPropagation(); if (e.button) return; e.currentTarget.setPointerCapture?.(e.pointerId); grab.current = { x: e.clientX, y: e.clientY, moved: false } }
  const dragMove = (e) => {
    e.stopPropagation()
    const g = grab.current; if (!g) return
    const dx = e.clientX - g.x, dy = e.clientY - g.y
    if (!g.moved && Math.hypot(dx, dy) < 4) return
    g.moved = true; g.x = e.clientX; g.y = e.clientY
    const k = (viewRef.current?.fov || 100) / Math.max(320, e.currentTarget.clientWidth)
    look(LOOK_LEFT * dx * k, dy * k)
  }
  const dragUp = (e) => {
    e.stopPropagation()
    const g = grab.current; grab.current = null
    if (g && !g.moved) tell({ event: 'command', func: playing.current ? 'pauseVideo' : 'playVideo', args: [] })
  }
  const level = () => { const v = viewRef.current; if (!v) return; spin.current = null; const next = { ...v, yaw: 0, pitch: 0 }; viewRef.current = next; setView(next); tell({ event: 'command', func: 'setSphericalProperties', args: [next] }) }
  // Press and hold keeps turning
  const hold = useRef(null)
  const stopHold = () => { clearInterval(hold.current); hold.current = null }
  const startHold = (dYaw, dPitch) => (e) => {
    e.preventDefault(); stopHold(); look(dYaw, dPitch)
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* pointer already gone */ }
    // Turning starts after a short pause, so a plain click is one step; it can never outlast the press (see below)
    const t0 = Date.now()
    hold.current = setInterval(() => { const dt = Date.now() - t0; if (dt > 15000) stopHold(); else if (dt > 350) look(dYaw / 3, dPitch / 3) }, 60)
  }
  // The press ending anywhere (off the button, outside the window, the tab losing focus) stops the turning
  useEffect(() => {
    window.addEventListener('pointerup', stopHold); window.addEventListener('pointercancel', stopHold); window.addEventListener('blur', stopHold)
    return () => { stopHold(); window.removeEventListener('pointerup', stopHold); window.removeEventListener('pointercancel', stopHold); window.removeEventListener('blur', stopHold) }
  }, [])
  const btn = (label, dYaw, dPitch, rot) => (
    <button type="button" aria-label={label} title={label} onPointerDown={startHold(dYaw, dPitch)} onPointerUp={stopHold} onPointerCancel={stopHold} onLostPointerCapture={stopHold}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); look(dYaw, dPitch) } }}>
      <svg viewBox="-12 -12 24 24" width="22" height="22" aria-hidden="true" style={{ transform: `rotate(${rot}deg)` }}><path d="M-6 4 L0 -4 L6 4" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></svg>
    </button>
  )
  const stop = (e) => e.stopPropagation()
  return (
    <div className={s.dive} style={{ '--rise': `${rise}ms` }} onPointerDown={stop} onPointerMove={stop} onPointerUp={stop} onWheel={stop}>
      {/* The waterline: a rolling edge riding the top of the rising water */}
      <svg className={s.diveWave} viewBox="0 0 1200 60" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 34 C100 6 200 58 300 32 C400 6 500 58 600 32 C700 6 800 58 900 32 C1000 6 1100 58 1200 34 V60 H0 Z" fill="#0e7490" />
        <path d="M0 34 C100 6 200 58 300 32 C400 6 500 58 600 32 C700 6 800 58 900 32 C1000 6 1100 58 1200 34" fill="none" stroke="#ecfeff" strokeWidth="5" strokeOpacity="0.9" />
        <path d="M0 44 C120 22 220 60 340 42 C460 24 560 60 680 44 C800 28 900 60 1020 44 C1100 34 1160 48 1200 44" fill="none" stroke="#a5f3fc" strokeWidth="2.5" strokeOpacity="0.6" />
      </svg>
      <div className={s.diveBubbles} aria-hidden="true">
        {bubbles.map((b) => <i key={b.i} style={{ left: `${b.x}%`, width: b.d, height: b.d, animationDelay: `${b.delay}s`, animationDuration: `${b.dur}s` }} />)}
      </div>
      <div className={s.diveBar}>
        <svg viewBox="-36 -27 72 40" width="40" height="22" aria-hidden="true"><Dome color={site.color} on /></svg>
        <div className={s.diveTitle}>
          <small>360° film · {site.title}</small>
          <b>{film.title}</b>
        </div>
        <span className={s.grow} />
        <a className={s.diveSrc} href={film.url} target="_blank" rel="noopener noreferrer">Source: YouTube</a>
        {site.credit?.name && (site.credit.url
          ? <a href={site.credit.url} target="_blank" rel="noopener noreferrer">Film: {site.credit.name} ↗</a>
          : <span>Film: {site.credit.name}</span>)}
        {site.friends && <img className={s.diveLogo} src={FRIENDS_LOGO} srcSet={FRIENDS_LOGO_SRCSET} alt="Friends of the San Juans" />}
        <button type="button" className={s.diveUp} onClick={onClose}>Back to the surface ✕</button>
      </div>
      <div className={s.diveBody}>
        <div className={s.diveSide}>
          {site.films.length > 1 && <>
            <small>{site.films.length} films here</small>
            {site.films.map((f, i) => (
              <button key={f.id} type="button" className={i === at ? s.diveOn : ''} aria-pressed={i === at} onClick={() => setAt(i)}>{f.title}</button>
            ))}
          </>}
          <p>Drag the picture or use the arrows to look around.</p>
        </div>
        <div className={s.diveScreen}>
          {under && <iframe key={film.id} ref={frameRef} src={embedUrl(film.id)} title={film.title} allow="accelerometer; gyroscope; autoplay; encrypted-media; fullscreen; picture-in-picture; xr-spatial-tracking" allowFullScreen />}
          {view && <div className={s.diveDrag} onPointerDown={dragDown} onPointerMove={dragMove} onPointerUp={dragUp} onPointerCancel={() => { grab.current = null }} title="Drag to look around" />}
          {view && (
            <div className={s.diveLook} role="group" aria-label="Look around">
              {btn('Look up', 0, LOOK_STEP / 2, 0)}
              {btn('Look left', LOOK_LEFT * LOOK_STEP, 0, -90)}
              <button type="button" className={s.diveLevel} onClick={level} aria-label="Look straight ahead" title="Look straight ahead"><i /></button>
              {btn('Look right', -LOOK_LEFT * LOOK_STEP, 0, 90)}
              {btn('Look down', 0, -LOOK_STEP / 2, 180)}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
