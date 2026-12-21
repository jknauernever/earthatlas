/**
 * Add or edit one collection entry (docs/COLLECTIONS_PLAN.md §2–3), inside the "Edit this map" dialog (EditDialog.jsx).
 *   title · collection · description (light formatting + preview) · details · photos (prepared in the browser by
 *   photoPrep.js: caption, credit, day taken, order, remove) · videos by web address (YouTube, Vimeo, .mp4 / .webm;
 *   lib/content/videoUrl.js), in the same list as the photos with the same caption, credit, order and remove · location (LocationPicker.jsx: search, click, or move
 *   its own small map; latitude / longitude follow and can be typed) · history (every saved version, restorable) ·
 *   Remove (to the Trash).
 *
 * Saving runs the server's writes in order, each carrying the entry's version so two editors can't overwrite each
 * other: entry fields → photo fields → new photos → removed photos → photo order. The server checks every one.
 * onSaved(entryId, { reopen, error }): close; with reopen, open the editor again on the saved entry (after a restore,
 * or when a new entry saved but a photo upload failed).
 * start = { center: [lon, lat], zoom }: where the location map opens for a new entry (the page map's view).
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { preparePhoto } from './photoPrep.js'
import { parseVideoUrl } from '../../lib/content/videoUrl.js'
import { renderLightMarkdown } from './lightMarkdown.js'
import n from '../components/panel/NavAdmin.module.css'
import s from './Collections.module.css'
import d from './EditDialog.module.css'
import LocationPicker from './LocationPicker.jsx'

const MAX_PHOTOS = 12
const fmtDay = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
const fmtWhen = (iso) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
const round = (v) => Math.round(v * 1e6) / 1e6
let tmp = 0

function photoFromServer(p) {
  return { key: `p${p.id}`, id: p.id, kind: p.kind || 'photo', poster: p.poster || '', url: p.url, caption: p.caption || '', credit: p.credit || '', creditHref: p.creditHref || '', takenOn: p.takenOn || '', orig: p }
}

/** Detail lines as saved: trimmed, empty ones dropped. */
const cleanDetails = (list) => list.map((d) => ({ label: d.label.trim(), value: d.value.trim() })).filter((d) => d.label || d.value)

export default function EntryEditor({ ed, tree, site, start, searchPlaceholder, entry, collectionId, initialError = null, onClose, onSaved }) {
  const isNew = !entry
  const choices = useMemo(() => [...tree.byId.values()].filter((c) => c.canEditEntries && c.homeSite === site), [tree, site])
  const [collId, setCollId] = useState(entry?.collectionId ?? collectionId ?? choices[0]?.id ?? '')
  const [title, setTitle] = useState(entry?.title || '')
  const [desc, setDesc] = useState(entry?.descriptionMd || '')
  const [details, setDetails] = useState(() => (entry?.details || []).map((d) => ({ ...d })))
  const [loc, setLoc] = useState(entry ? { lon: entry.lon, lat: entry.lat } : null)
  const [latText, setLatText] = useState(entry ? String(entry.lat) : ''), [lonText, setLonText] = useState(entry ? String(entry.lon) : '')
  const [photos, setPhotos] = useState(() => (entry?.photos || []).map(photoFromServer))
  const [gone, setGone] = useState([])          // saved photos the editor removed (applied on Save)
  const [offer, setOffer] = useState(null)      // { lon, lat } from a new photo's camera data
  const [preview, setPreview] = useState(false)
  const [busy, setBusy] = useState(false), [err, setErr] = useState(initialError), [step, setStep] = useState('')
  const [hist, setHist] = useState(null)
  const [drag, setDrag] = useState(false)
  const [webUrl, setWebUrl] = useState('')
  const [videoUrl, setVideoUrl] = useState('')
  const fileRef = useRef(null)
  const coll = tree.byId.get(Number(collId))

  // ---- location: the picker's map and the typed numbers stay in step ----
  const place = (l) => { setLoc(l); setLatText(String(l.lat)); setLonText(String(l.lon)) }
  const typed = (lat, lon) => {
    setLatText(lat); setLonText(lon)
    const la = Number(lat), lo = Number(lon)
    if (lat.trim() && lon.trim() && Number.isFinite(la) && Number.isFinite(lo) && Math.abs(la) <= 90 && Math.abs(lo) <= 180) setLoc({ lat: round(la), lon: round(lo) })
  }
  useEffect(() => () => photos.forEach((p) => p.prepared && URL.revokeObjectURL(p.prepared.previewUrl)), []) // eslint-disable-line react-hooks/exhaustive-deps

  const myLocation = () => {
    if (!navigator.geolocation) { setErr('This browser can’t share its location.'); return }
    navigator.geolocation.getCurrentPosition(
      (pos) => place({ lon: round(pos.coords.longitude), lat: round(pos.coords.latitude) }),
      () => setErr('Couldn’t get your location (the browser may have blocked it).'), { enableHighAccuracy: true, timeout: 10000 })
  }

  // ---- photos ----
  const addFiles = async (files, { credit = '' } = {}) => {
    setErr(null)
    const list = [...files].filter((f) => /^image\//.test(f.type) || /\.(heic|heif|jpe?g|png|webp)$/i.test(f.name))
    const room = MAX_PHOTOS - photos.length
    if (list.length > room) setErr(`An entry holds at most ${MAX_PHOTOS} photos; ${list.length - room} not added.`)
    setBusy(true)
    try {
      for (const f of list.slice(0, Math.max(0, room))) {
        setStep(`Preparing ${f.name}…`)
        try {
          const prepared = await preparePhoto(f)
          setPhotos((ps) => [...ps, { key: `n${++tmp}`, prepared, url: prepared.previewUrl, caption: '', credit, creditHref: '', takenOn: prepared.takenOn || '' }])
          if (prepared.gps) setOffer((o) => o || prepared.gps)
        } catch (e) { setErr(e.message) }
      }
    } finally { setBusy(false); setStep('') }
  }
  // A photo from a public web address: the server fetches it (browsers can't read other sites' images), then it is
  // prepared and stored like a chosen file. The credit starts as the website's name; the editor can change it.
  const addFromWeb = async () => {
    const url = webUrl.trim()
    if (!url) return
    if (!collId) { setErr('Choose a collection first.'); return }
    setErr(null); setBusy(true); setStep('Getting the photo…')
    let got = null
    try { got = await ed.webPhoto(Number(collId), url) } catch (e) { setErr(e.message) } finally { setBusy(false); setStep('') }
    if (got) { await addFiles([got.file], { credit: got.host }); setWebUrl('') }
  }
  // A video by web address: only the link is kept (nothing is uploaded). The link is read here first so a wrong one
  // is refused at once, then the server checks it with the video's host (exists, may play on other sites).
  const addVideo = async () => {
    const raw = videoUrl.trim()
    if (!raw) return
    if (!collId) { setErr('Choose a collection first.'); return }
    if (photos.length >= MAX_PHOTOS) { setErr(`An entry holds at most ${MAX_PHOTOS} photos and videos.`); return }
    let v
    try { v = parseVideoUrl(raw) } catch (e) { setErr(e.message); return }
    if (photos.some((p) => p.kind === 'video' && p.url === v.url)) { setErr('That video is already on this entry.'); return }
    setErr(null); setBusy(true); setStep('Checking the video…')
    try {
      const { video } = await ed.act('checkVideo', { collectionId: Number(collId), url: v.url }, { reload: false })
      setPhotos((ps) => [...ps, { key: `n${++tmp}`, kind: 'video', url: video.url, poster: video.poster || '', caption: '', credit: video.author || video.label, creditHref: '', takenOn: '' }])
      setVideoUrl('')
    } catch (e) { setErr(e.message) } finally { setBusy(false); setStep('') }
  }
  const setPhoto = (key, k, v) => setPhotos((ps) => ps.map((p) => (p.key === key ? { ...p, [k]: v } : p)))
  const movePhoto = (i, d) => setPhotos((ps) => { const a = ps.slice(); [a[i], a[i + d]] = [a[i + d], a[i]]; return a })
  const dropPhoto = (p) => {
    setPhotos((ps) => ps.filter((x) => x.key !== p.key))
    if (p.id) setGone((g) => [...g, p.id]); else if (p.prepared) URL.revokeObjectURL(p.prepared.previewUrl)
  }

  // ---- save ----
  const save = async () => {
    setErr(null)
    if (!title.trim()) { setErr('Give the entry a title.'); return }
    if (!loc) { setErr('Choose the location: search for a place, click the map, or move the map under the pin.'); return }
    if (!collId) { setErr('Choose a collection.'); return }
    if (photos.some((p) => p.creditHref.trim() && !/^https?:\/\/\S+$/i.test(p.creditHref.trim()))) { setErr('A credit link must be a full web address, starting with https://'); return }
    setBusy(true)
    let id = entry?.id, version = entry?.version
    try {
      if (isNew) {
        setStep('Saving the entry…')
        const r = await ed.act('createEntry', { collectionId: Number(collId), title: title.trim(), lon: loc.lon, lat: loc.lat, descriptionMd: desc, details: cleanDetails(details) }, { reload: false })
        id = r.id; version = r.version
      } else {
        const body = {}
        if (title.trim() !== entry.title) body.title = title.trim()
        if (desc !== (entry.descriptionMd || '')) body.descriptionMd = desc
        if (JSON.stringify(cleanDetails(details)) !== JSON.stringify(entry.details || [])) body.details = cleanDetails(details)
        if (loc.lon !== entry.lon || loc.lat !== entry.lat) { body.lon = loc.lon; body.lat = loc.lat }
        if (Number(collId) !== entry.collectionId) body.collectionId = Number(collId)
        if (Object.keys(body).length) { setStep('Saving the entry…'); version = (await ed.act('updateEntry', { id, version, ...body }, { reload: false })).version }
        for (const p of photos.filter((x) => x.id)) {
          const o = p.orig, body2 = {}
          if (p.caption !== (o.caption || '')) body2.caption = p.caption
          if (p.credit !== (o.credit || '')) body2.credit = p.credit
          if (p.creditHref.trim() !== (o.creditHref || '')) body2.creditHref = p.creditHref.trim()
          if (p.takenOn !== (o.takenOn || '')) body2.takenOn = p.takenOn || null
          if (Object.keys(body2).length) { setStep('Saving photo details…'); version = (await ed.act('updatePhoto', { id: p.id, version, ...body2 }, { reload: false })).version }
        }
      }
      const fresh = photos.filter((x) => !x.id)   // new photos and new videos, in the order shown
      const newIds = new Map()
      for (let i = 0; i < fresh.length; i++) {
        const p = fresh[i]
        setStep(p.kind === 'video' ? 'Adding the video…' : `Uploading photo ${i + 1} of ${fresh.length}…`)
        const r = p.kind === 'video'
          ? await ed.act('addVideo', { entryId: id, url: p.url, caption: p.caption, credit: p.credit, creditHref: p.creditHref.trim(), version }, { reload: false })
          : await ed.uploadPhoto(id, p.prepared, { caption: p.caption, credit: p.credit, creditHref: p.creditHref.trim(), takenOn: p.takenOn, version })
        newIds.set(p.key, r.photoId); version = r.version
      }
      for (const pid of gone) { setStep('Removing photos…'); version = (await ed.act('removePhoto', { id: pid, version }, { reload: false })).version }
      const order = photos.map((p) => p.id || newIds.get(p.key))
      const now = [...(entry?.photos || []).filter((p) => !gone.includes(p.id)).map((p) => p.id), ...fresh.map((p) => newIds.get(p.key))]
      if (order.length > 1 && order.some((x, i) => x !== now[i])) { setStep('Saving photo order…'); await ed.act('reorderPhotos', { entryId: id, ids: order, version }, { reload: false }) }
      await ed.reload()
      onSaved(id)
    } catch (e) {
      // A new entry that got saved but whose photos failed: keep editing it as an existing entry.
      // A new entry that got saved but whose photos didn't: reopen it as a saved entry, saying so.
      if (id && isNew) { await ed.reload().catch(() => {}); onSaved(id, { reopen: true, error: `${e.message} The entry itself was saved; add the remaining photos again.` }) }
      else setErr(e.message)
    } finally { setBusy(false); setStep('') }
  }

  const remove = async () => {
    if (!window.confirm(`Move “${entry.title}” to the Trash? You can restore it from there.`)) return
    setBusy(true); setErr(null)
    try { await ed.act('removeEntry', { id: entry.id }); onClose() } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  const loadHistory = async () => { setErr(null); try { setHist(await ed.history(entry.id)) } catch (e) { setErr(e.message) } }
  const restoreVersion = async (v) => {
    if (!window.confirm(`Put this entry back the way it was in version ${v}? The current version stays in the history.`)) return
    setBusy(true); setErr(null)
    try { await ed.act('restoreRevision', { entryId: entry.id, version: v, currentVersion: entry.version }); onSaved(entry.id, { reopen: true }) } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }

  const fields = (
    <div className={d.entryCol}>
      <label className={n.field}>Title<input className={n.input} maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} autoFocus={isNew} /></label>

      {choices.length > 1 && (
        <label className={n.field}>Collection
          <select className={n.input} value={collId} onChange={(e) => setCollId(e.target.value)}>
            {choices.map((c) => <option key={c.id} value={c.id}>{c.path.join(' › ')}</option>)}
          </select>
        </label>
      )}

      <label className={n.field}>Description
        <textarea className={n.input} rows={4} maxLength={4000} value={desc} onChange={(e) => setDesc(e.target.value)} />
        <span className={s.mdHelp}>**bold**, *italic*, [link text](https://…), “- ” starts a bullet. <button type="button" className={n.link} onClick={() => setPreview(!preview)}>{preview ? 'Hide preview' : 'Preview'}</button></span>
        {preview && <div className={s.mdPreview} dangerouslySetInnerHTML={{ __html: renderLightMarkdown(desc) || '<p><i>Nothing yet</i></p>' }} />}
      </label>

      <div className={n.field}>Photos and videos {photos.length > 0 && <span className={n.note}>(first one shows first)</span>}
        <div className={s.photoGrid}>
          {photos.map((p, i) => (
            <div key={p.key} className={s.photoRow}>
              {p.kind === 'video'
                ? <span className={s.videoThumb} title="Video">{p.poster && <img src={p.poster} alt="" referrerPolicy="no-referrer" />}<i aria-hidden="true" /></span>
                : <img src={p.url} alt="" />}
              <div className={s.photoFields}>
                <input className={n.input} placeholder="Caption (optional)" maxLength={300} value={p.caption} onChange={(e) => setPhoto(p.key, 'caption', e.target.value)} />
                <input className={n.input} placeholder="Credit (defaults to your name)" maxLength={120} value={p.credit} onChange={(e) => setPhoto(p.key, 'credit', e.target.value)} />
                <input className={n.input} type="url" inputMode="url" placeholder="Credit link (https://…, optional)" aria-label="Credit link" maxLength={500} value={p.creditHref} onChange={(e) => setPhoto(p.key, 'creditHref', e.target.value)} />
                {p.kind === 'video'
                  ? <span className={n.note}>Video: <a className={n.link} href={p.url} target="_blank" rel="noopener noreferrer">{p.url.replace(/^https:\/\/(www\.)?/, '')}</a></span>
                  : <label className={n.note}>Taken <input className={n.input} type="date" value={p.takenOn} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setPhoto(p.key, 'takenOn', e.target.value)} style={{ padding: '2px 4px' }} />
                  {p.prepared?.takenOn && p.takenOn === p.prepared.takenOn && ' (from the photo)'}</label>}
              </div>
              <div className={s.photoBtns}>
                <button type="button" className={n.icon} disabled={i === 0} onClick={() => movePhoto(i, -1)} aria-label={`Move ${p.kind === 'video' ? 'video' : 'photo'} earlier`} title="Earlier">↑</button>
                <button type="button" className={n.icon} disabled={i === photos.length - 1} onClick={() => movePhoto(i, 1)} aria-label={`Move ${p.kind === 'video' ? 'video' : 'photo'} later`} title="Later">↓</button>
                <button type="button" className={n.icon} onClick={() => dropPhoto(p)} aria-label={`Remove ${p.kind === 'video' ? 'video' : 'photo'}`} title="Remove">✕</button>
              </div>
            </div>
          ))}
        </div>
        {photos.length < MAX_PHOTOS && (
          <label className={`${s.drop} ${drag ? s.dropOn : ''}`}
            onDragOver={(e) => { e.preventDefault(); setDrag(true) }} onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); addFiles(e.dataTransfer.files) }}>
            <input ref={fileRef} type="file" accept="image/*" multiple onChange={(e) => { addFiles(e.target.files); e.target.value = '' }} />
            {photos.length ? 'Add more photos' : 'Add photos'}: choose or drop them here
            <div className={n.note}>Resized here before upload; camera and location details are taken out.</div>
          </label>
        )}
        {photos.length < MAX_PHOTOS && (
          <div className={s.webPhoto}>
            <input className={n.input} type="url" inputMode="url" aria-label="Web address of a photo" placeholder="Or paste a photo’s web address (https://…)" value={webUrl} disabled={busy}
              onChange={(e) => setWebUrl(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addFromWeb() } }} />
            <button type="button" className={n.small} disabled={busy || !webUrl.trim()} onClick={addFromWeb}>Add photo</button>
          </div>
        )}
        {photos.length < MAX_PHOTOS && (
          <div className={s.webPhoto}>
            <input className={n.input} type="url" inputMode="url" aria-label="Web address of a video" placeholder="Or paste a video link (YouTube, Vimeo, .mp4 or .webm)" value={videoUrl} disabled={busy}
              onChange={(e) => setVideoUrl(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addVideo() } }} />
            <button type="button" className={n.small} disabled={busy || !videoUrl.trim()} onClick={addVideo}>Add video</button>
          </div>
        )}
        {!photos.length && !tree.byId.get(Number(collId))?.photoFree && <span className={s.warn}>Visitors see an entry once it has a photo or video.</span>}
      </div>

      <div className={n.field}>Details <span className={n.note}>(label · value lines under “Details” in the popup)</span>
        {details.map((x, i) => (
          <div key={i} className={s.detailRow}>
            <input className={n.input} aria-label={`Detail ${i + 1} label`} placeholder="Label" maxLength={60} value={x.label} onChange={(e) => setDetails(details.map((y, j) => j === i ? { ...y, label: e.target.value } : y))} />
            <input className={n.input} aria-label={`Detail ${i + 1} value`} placeholder="Value" maxLength={500} value={x.value} onChange={(e) => setDetails(details.map((y, j) => j === i ? { ...y, value: e.target.value } : y))} />
            <button type="button" className={n.icon} aria-label={`Remove detail ${x.label || i + 1}`} title="Remove" onClick={() => setDetails(details.filter((_, j) => j !== i))}>✕</button>
          </div>
        ))}
        {details.length < 20 && <button type="button" className={n.small} style={{ alignSelf: 'flex-start' }} onClick={() => setDetails([...details, { label: '', value: '' }])}>+ Add a detail line</button>}
      </div>
    </div>
  )

  const location = (
    <div className={d.entryCol}>
      <div className={n.field}>Location
        <LocationPicker value={loc} onChange={place} start={start} color={coll?.pin.color} placeholder={searchPlaceholder} />
      </div>
      <div className={d.latlon}>
        <label className={n.field}>Latitude<input className={n.input} inputMode="decimal" value={latText} onChange={(e) => typed(e.target.value, lonText)} /></label>
        <label className={n.field}>Longitude<input className={n.input} inputMode="decimal" value={lonText} onChange={(e) => typed(latText, e.target.value)} /></label>
      </div>
      <div className={n.toolRow}><button type="button" className={n.small} onClick={myLocation}>Use my location</button></div>
      {offer && (!loc || Math.abs(offer.lat - loc.lat) + Math.abs(offer.lon - loc.lon) > 1e-5) && (
        <div className={s.offer}>
          <span>A photo was taken at {offer.lat.toFixed(5)}, {offer.lon.toFixed(5)}.</span>
          <button type="button" className={n.small} onClick={() => { place(offer); setOffer(null) }}>Use that spot</button>
          <button type="button" className={n.link} onClick={() => setOffer(null)}>No thanks</button>
        </div>
      )}
    </div>
  )

  return (
    <div className="ph-no-capture" role="group" aria-label={isNew ? 'Add an entry' : `Edit ${entry.title}`}>
      <button type="button" className={d.back} disabled={busy} onClick={onClose}>← {coll ? coll.path.join(' › ') : 'Back'}</button>
      <div className={d.paneHead}><h3 className={d.paneTitle}>{isNew ? 'Add an entry' : 'Edit entry'}</h3></div>
      <div className={d.entryGrid}>{fields}{location}</div>

      {err && <div className={n.err} role="alert">{err}</div>}
      <div className={d.formFoot}>
        <button type="button" className={n.btn} disabled={busy} onClick={save}>{busy && step ? step : isNew ? 'Save entry' : 'Save changes'}</button>
        <button type="button" className={n.small} disabled={busy} onClick={onClose}>Cancel</button>
        <span className={d.spacer} />
        {!isNew && entry.addedAt && <span className={n.note}>Added {fmtDay(entry.addedAt.slice(0, 10))}{entry.addedBy ? ` by ${entry.addedBy}` : ''}</span>}
        {!isNew && <button type="button" className={`${n.small} ${d.danger}`} disabled={busy} onClick={remove}>Remove</button>}
      </div>

      {!isNew && (
        <details className={s.history} style={{ marginTop: 12 }} onToggle={(e) => { if (e.currentTarget.open && !hist) loadHistory() }}>
          <summary className={n.note} style={{ cursor: 'pointer' }}>History</summary>
          {!hist ? <div className={n.note}>Loading…</div> : !hist.revisions.length ? <div className={n.note}>No earlier versions yet.</div> : (
            <ul style={{ listStyle: 'none', margin: '4px 0 0', padding: 0 }}>
              {hist.revisions.map((r) => (
                <li key={r.version}>
                  <span>Version {r.version} · {fmtWhen(r.savedAt)}{r.savedBy ? ` · ${r.savedBy}` : ''}<br />
                    <span className={n.note}>“{r.snapshot.title}”, {r.snapshot.photos?.length || 0} photo{r.snapshot.photos?.length === 1 ? '' : 's'}</span></span>
                  <button type="button" className={n.small} disabled={busy} onClick={() => restoreVersion(r.version)}>Restore</button>
                </li>
              ))}
            </ul>
          )}
        </details>
      )}
    </div>
  )
}
