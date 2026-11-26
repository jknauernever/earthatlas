/**
 * The monthly IMO scrubber list, on /ships/intake (admin only). A person downloads the file from GISIS (its sign-in has
 * a CAPTCHA) and chooses it here; the server checks and imports it in steps (lib/ships/gisisUpload.js, op=intakeGisis).
 * Replaces the watcher on Josh's Mac (2026-11-26). The file goes only to our own server: IMO exports are not
 * redistributable, so it is never put anywhere public.
 */
import { useEffect, useRef, useState } from 'react'
import c from './IntakePage.module.css'

const n = (v) => Number(v || 0).toLocaleString('en-US')
const day = (t) => (t ? new Date(t).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }) : '')

async function step(file, text, { offset = 0, runId = null, force = false }) {
  const q = `&name=${encodeURIComponent(file.name)}&offset=${offset}${runId ? `&runId=${runId}` : ''}${force ? '&force=1' : ''}`
  const r = await fetch(`/api/ships?op=intakeGisis${q}`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'text/csv' }, body: text })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw Object.assign(new Error(j.error || `HTTP ${r.status}`), { refused: r.status === 422 })
  return j
}

export default function GisisUpload() {
  const [last, setLast] = useState(undefined)
  const [busy, setBusy] = useState(null), [done, setDone] = useState(null), [err, setErr] = useState(null)
  const [refused, setRefused] = useState(null)   // { file, text }: a refusal the person may override
  const input = useRef(null)
  const loadLast = () => fetch('/api/ships?op=intakeGisisLast', { credentials: 'same-origin' }).then((r) => r.json()).then((j) => setLast(j.last || null)).catch(() => setLast(null))
  useEffect(() => { loadLast() }, [])

  const run = async (file, text, force = false) => {
    setErr(null); setDone(null); setRefused(null); setBusy('Checking the file…')
    try {
      let r = await step(file, text, { force })
      // A dropped connection mid-import: the same step again is safe, so try a few times before giving up.
      for (let fails = 0; r.done === false;) {
        setBusy(`Importing… ${n(r.next)} of ${n(r.total)} ships`)
        try { r = await step(file, text, { offset: r.next, runId: r.runId }); fails = 0 }
        catch (e) { if (e.refused || ++fails >= 3) throw e; await new Promise((ok) => setTimeout(ok, 3000)) }
      }
      setDone(r); loadLast()
    } catch (e) {
      setErr(e.message)
      if (e.refused && /not newer|cut-off/.test(e.message)) setRefused({ file, text })
    } finally { setBusy(null); if (input.current) input.current.value = '' }
  }
  const choose = async (e) => { const f = e.target.files?.[0]; if (f) run(f, await f.text()) }

  return (
    <>
      <h2 className={c.h2}>Monthly IMO scrubber list</h2>
      <div className={c.box}>
        <p className={c.note}>
          Sign in at <a href="https://gisis.imo.org/Public/Default.aspx" target="_blank" rel="noreferrer">gisis.imo.org</a>, open MARPOL Annex VI → Regulation 4.2,
          click <b>Download all data</b>, then choose the downloaded file (<code>IMO-….csv</code>) here. It is checked first; a file that is not newer, or looks cut off, changes nothing.
        </p>
        <div className={c.row}>
          <input ref={input} type="file" accept=".csv,text/csv" onChange={choose} disabled={!!busy} />
          {busy && <span className={c.note}>{busy} Keep this page open.</span>}
        </div>
        {last !== undefined && !busy && !done && <p className={c.note}>{last ? `Last imported: ${last.file}${last.rows ? ` (${n(last.rows)} rows)` : ''} on ${day(last.at)}.` : 'Nothing imported from this page yet.'}</p>}
        {done?.already && <p className={c.note}>That exact file is already imported. Nothing to do.</p>}
        {done?.done && <p className={c.note}>
          <b>Imported {done.file}</b>: {n(done.rows)} rows{done.previous?.rows ? ` (last time ${n(done.previous.rows)})` : ''}. {n(done.stats.claimsCreated)} new or changed entries,
          {' '}{n(done.stats.goneFromExport)} no longer listed by IMO. The site shows it straight away.
        </p>}
        {err && <div className={c.error}>{err}</div>}
        {refused && !busy && <div className={c.row}>
          <button type="button" className={c.secondary} onClick={() => run(refused.file, refused.text, true)}>Import it anyway</button>
          <span className={c.note}>Only if you are sure this is the right file.</span>
        </div>}
      </div>
    </>
  )
}
