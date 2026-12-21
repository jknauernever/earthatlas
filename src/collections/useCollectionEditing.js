/**
 * Editing collections on a subsite (docs/COLLECTIONS_PLAN.md §5), for people with a role there.
 * Server: lib/content/collections.js via /api/auth/ea/collections/* and /api/auth/ea/roles.
 *
 *   standing   { level: 'none'|'editor'|'site_admin'|'admin', state: 'signed-out'|'ok'|'needs-2fa'|'locked' } or null
 *              (asked only when this browser is signed in: visitors never call it)
 *   manage     the editing view (collections incl. hidden ones, entries incl. ones with no photo yet, Trash, people)
 *   act(action, body, { reload })   one write, then a fresh `manage` (reload: false for a run of writes; call reload() after)
 *   uploadPhoto(entryId, prepared, fields)   one photo (photoPrep.js output) → { photoId, version }
 *   history(entryId), unlock(code), reload()
 */
import { useCallback, useEffect, useRef, useState } from 'react'

const API = '/api/auth/ea/collections'
async function json(r) {
  const j = await r.json().catch(() => ({}))
  if (!r.ok) { const e = new Error(j.message || 'Something went wrong. Please try again.'); e.code = j.code; e.status = r.status; throw e }
  return j
}
const signedInHere = () => typeof document !== 'undefined' && /(?:^|;\s*)earthatlas\.signed_in=1/.test(document.cookie)

export function useCollectionEditing(site, { active }) {
  const [standing, setStanding] = useState(null)
  const [manage, setManage] = useState(null)
  const [error, setError] = useState(null)
  const siteRef = useRef(site)
  siteRef.current = site

  const loadStanding = useCallback(async () => {
    if (!signedInHere()) { setStanding(null); return null }
    const st = await fetch(`/api/auth/ea/roles?site=${encodeURIComponent(siteRef.current)}`, { credentials: 'same-origin' }).then(json).catch(() => null)
    setStanding(st && st.level !== 'none' ? st : null)
    return st
  }, [])
  useEffect(() => { loadStanding() }, [loadStanding, site])

  const reload = useCallback(async () => {
    try {
      setManage(await fetch(`${API}/manage?site=${encodeURIComponent(siteRef.current)}`, { credentials: 'same-origin' }).then(json))
      setError(null)
    } catch (e) { setError(e.message) }
  }, [])
  const canWork = standing?.state === 'ok'
  useEffect(() => { if (active && canWork) reload(); if (!active) setManage(null) }, [active, canWork, reload])

  const act = useCallback(async (action, body = {}, { reload: again = true } = {}) => {
    const r = await fetch(`${API}/action`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, ...body }) }).then(json)
    if (again) await reload()
    return r
  }, [reload])

  const uploadPhoto = useCallback(async (entryId, p, { caption, credit, creditHref, takenOn, version } = {}) => {
    const qs = new URLSearchParams({ entry: String(entryId), width: String(p.width), height: String(p.height) })
    if (caption) qs.set('caption', caption)
    if (credit) qs.set('credit', credit)
    if (creditHref) qs.set('creditHref', creditHref)
    if (takenOn) qs.set('takenOn', takenOn)
    if (version) qs.set('version', String(version))
    return fetch(`${API}/photo?${qs}`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': p.type }, body: p.blob }).then(json)
  }, [])

  /** A photo from a public web address, as a File the editor prepares like any chosen one. → { file, host } */
  const webPhoto = useCallback(async (collectionId, url) => {
    const r = await fetch(`${API}/web-photo`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ collectionId, url }) })
    if (!r.ok) throw new Error((await r.json().catch(() => null))?.message || 'Couldn’t get that photo. Please try again.')
    const blob = await r.blob()
    let name = 'photo'
    try { name = decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() || 'photo') } catch {}
    return { file: new File([blob], name, { type: blob.type }), host: r.headers.get('x-photo-host') || '' }
  }, [])

  const history = useCallback((entryId) => fetch(`${API}/history?entry=${entryId}`, { credentials: 'same-origin' }).then(json), [])

  const unlock = useCallback(async (code) => {
    await fetch('/api/auth/ea/admin/unlock', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }) }).then(json)
    return loadStanding()
  }, [loadStanding])

  return { standing, manage, error, act, uploadPhoto, webPhoto, history, unlock, reload, refreshStanding: loadStanding }
}
