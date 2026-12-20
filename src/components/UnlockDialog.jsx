import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import s from './UnlockDialog.module.css'
import { hostKind } from '../accounts/crossSite.js'

/**
 * The authenticator-code step before editing, as a centered dialog (Josh 2026-11-17: the in-panel field "looks
 * terrible and makes no sense"; it blocks all progress, so it belongs in the middle of the screen). Shared by every
 * place that opens editing on a map page (panel editing: NavAdmin.jsx; collections: CollectionsManager.jsx).
 *
 *   <UnlockDialog onUnlock={async (code) => …} onClose={() => …} />
 *
 * onUnlock throws with a message to show (wrong code, locked out). One field for the whole code (GOV.UK pattern),
 * "Not now" / Escape / a click outside close it and leave the map usable.
 */
export default function UnlockDialog({ onUnlock, onClose, title = 'Enter your code to start editing' }) {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const input = useRef(null)
  // The entry is named after the partner domain when two-step was set up from one (lib/accounts/handoff.js fromSite)
  const site = hostKind() === 'partner' ? `${window.location.hostname} or EarthAtlas` : 'EarthAtlas'

  useEffect(() => {
    const key = (e) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [onClose])

  const go = async (e) => {
    e.preventDefault()
    if (busy || code.length !== 6) return
    setBusy(true); setErr(null)
    try { await onUnlock(code) } catch (x) { setErr(x.message || 'That code didn’t work.'); setCode(''); setBusy(false); input.current?.focus() }
  }

  return createPortal(
    <div className={s.scrim} onPointerDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <form className={`${s.card} ph-no-capture`} role="dialog" aria-modal="true" aria-labelledby="ea-unlock-title" onSubmit={go} noValidate>
        <h2 id="ea-unlock-title" className={s.title}>{title}</h2>
        <p className={s.text}>Open your authenticator app and type the 6-digit code for {site}. Editing stays open for 12 hours, then asks again.</p>
        <label className={s.label} htmlFor="ea-unlock-code">6-digit code</label>
        <input id="ea-unlock-code" ref={input} className={`${s.input} ${err ? s.inputErr : ''}`} inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus
          aria-invalid={!!err} aria-describedby={err ? 'ea-unlock-err' : undefined}
          value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
        {err && <div id="ea-unlock-err" className={s.err} role="alert">{err}</div>}
        <div className={s.btns}>
          <button type="button" className={s.cancel} onClick={onClose}>Not now</button>
          <button className={s.primary} disabled={busy || code.length !== 6}>{busy ? 'Checking…' : 'Start editing'}</button>
        </div>
      </form>
    </div>,
    document.body,
  )
}
