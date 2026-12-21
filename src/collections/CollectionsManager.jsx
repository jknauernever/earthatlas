/**
 * The pieces of collections editing (docs/COLLECTIONS_PLAN.md §5–6), used inside the "Edit this map" dialog
 * (EditDialog.jsx): the collection settings form, "New collection", the Trash and People. What each person sees follows
 * the server's flags (canManage = Subsite Admin / Admin; canEditEntries = an Editor's grant), and the server checks
 * every write again.
 */
import { useState } from 'react'
import MarkerPicker from './MarkerPicker.jsx'
import ZoomField from '../components/panel/ZoomField.jsx'
import { SOURCE_LOGOS } from './sourceLogos.js'
import { renderLightMarkdown } from './lightMarkdown.js'
import n from '../components/panel/NavAdmin.module.css'
import s from './Collections.module.css'

export function useBusy() {
  const [busy, setBusy] = useState(false), [err, setErr] = useState(null)
  const run = async (fn) => { setBusy(true); setErr(null); try { return (await fn()) ?? true } catch (e) { setErr(e.message); return false } finally { setBusy(false) } }
  return { busy, err, run, setErr }
}
const fmt = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

/** Collections this one may be moved inside: same subsite, not itself or its own sub-collections, and room for its depth. */
function parentChoices(tree, c) {
  const height = (x) => (x.children.length ? 1 + Math.max(...x.children.map(height)) : 0)
  const depth = (x) => (x.parentId != null && tree.byId.get(x.parentId) ? 1 + depth(tree.byId.get(x.parentId)) : 1)
  const inside = (x, anc) => { for (let p = x; p; p = p.parentId != null ? tree.byId.get(p.parentId) : null) if (p.id === anc.id) return true; return false }
  const h = c ? height(c) : 0
  return [...tree.byId.values()].filter((x) => x.canManage && (!c || (!inside(x, c) && x.homeSite === c.homeSite)) && depth(x) + 1 + h <= 3)
}

export function CollectionForm({ c, tree, ed, glyphs, mapZoom }) {
  const parent = c.parentId != null ? tree.byId.get(c.parentId) : null
  const [name, setName] = useState(c.name)
  const [desc, setDesc] = useState(c.descriptionMd || '')
  const { photoFree: ownFree, minZoom: ownZoom, ...ownMarker } = c.style || {}
  const [style, setStyle] = useState(ownMarker)                 // the marker's own settings
  const [free, setFree] = useState(typeof ownFree === 'boolean' ? String(ownFree) : '')   // '' = as the collection it's inside
  const [zoom, setZoom] = useState(ownZoom ?? '')               // '' = as the collection it's inside, else every zoom
  const [parentId, setParentId] = useState(c.parentId ?? '')
  // A sub-collection with no source of its own shows the one it gets from the collection it's inside, filled in
  // (Josh 2026-11-17: not empty boxes). It stays inherited until someone changes a value here.
  const blank = { name: '', url: '', logo: '' }
  const asForm = (x) => (x ? { name: x.name || '', url: x.url || '', logo: x.logo || '' } : blank)
  const fromParent = parent?.credit ? asForm(parent.credit) : null
  const [src, setSrc] = useState(c.source ? asForm(c.source) : fromParent || blank)
  const same = (a, z) => a.name.trim() === z.name.trim() && a.url.trim() === z.url.trim() && (a.logo || '') === (z.logo || '')
  const inherited = !!fromParent && same(src, fromParent)
  const [preview, setPreview] = useState(false)
  const [saved, setSaved] = useState(false)
  const b = useBusy()
  const inherit = parent ? { ...parent.pin, fromParent: true } : { ...c.pin, size: 'm' }   // top level: no size of its own = medium
  const save = () => b.run(async () => {
    setSaved(false)
    const body = { id: c.id }
    if (name.trim() !== c.name) body.name = name.trim()
    if ((desc.trim() || null) !== (c.descriptionMd || null)) body.descriptionMd = desc
    const nextStyle = { ...style, ...(free === '' ? {} : { photoFree: free === 'true' }), ...(zoom === '' ? {} : { minZoom: Number(zoom) }) }
    const sorted = (x) => JSON.stringify(Object.entries(x).sort())
    if (sorted(nextStyle) !== sorted(c.style || {})) body.style = nextStyle
    const nextSrc = !inherited && (src.name.trim() || src.url.trim() || src.logo) ? { name: src.name.trim(), url: src.url.trim(), logo: src.logo || null } : null
    const norm = (x) => JSON.stringify(x ? { name: x.name || '', url: x.url || '', logo: x.logo || null } : null)
    if (norm(nextSrc) !== norm(c.source)) body.source = nextSrc
    if (Object.keys(body).length > 1) await ed.act('updateCollection', body)
    if (String(parentId) !== String(c.parentId ?? '')) await ed.act('moveCollection', { id: c.id, parentId: parentId === '' ? null : Number(parentId) })
    setSaved(true)
  })
  const choices = parentChoices(tree, c)
  // Everything nested inside this collection, and which of those carry a marker or source of their own
  const inside = []; (function walk(x) { for (const k of x.children) { inside.push(k); walk(k) } })(c)
  const own = inside.filter((k) => Object.keys(k.style || {}).length || k.source)
  const [applied, setApplied] = useState(null)
  const applyAll = () => {
    if (!window.confirm(`Replace the marker, source, zoom and photo setting of ${own.length === 1 ? `“${own[0].name}”` : `${own.length} sub-collections`} with this collection’s? Their names, descriptions and entries stay as they are.`)) return
    setApplied(null)
    save().then(async (ok) => { if (ok) b.run(async () => { const r = await ed.act('resetSubCollections', { id: c.id }); setApplied(r.changed) }) })
  }
  return (
    <div className={n.form}>
      <label className={n.field}>Name<input className={n.input} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label className={n.field}>Description (shown under (i))
        <textarea className={n.input} rows={3} maxLength={2000} value={desc} onChange={(e) => setDesc(e.target.value)} />
        <span className={s.mdHelp}>**bold**, *italic*, [link text](https://…), “- ” starts a bullet. <button type="button" className={n.link} onClick={() => setPreview(!preview)}>{preview ? 'Hide preview' : 'Preview'}</button></span>
        {preview && <div className={s.mdPreview} dangerouslySetInnerHTML={{ __html: renderLightMarkdown(desc) || '<p><i>Nothing yet</i></p>' }} />}
      </label>
      <fieldset className={s.sourceBox}>
        <legend>Source</legend>
        <label className={n.field}>Who the data comes from
          <input className={n.input} maxLength={120} value={src.name} placeholder="e.g. Friends of the San Juans" onChange={(e) => setSrc({ ...src, name: e.target.value })} />
        </label>
        <label className={n.field}>Link
          <input className={n.input} type="url" maxLength={300} value={src.url} placeholder="https://…" onChange={(e) => setSrc({ ...src, url: e.target.value })} />
        </label>
        <div className={n.field} role="radiogroup" aria-label="Logo">Logo
          <label className={s.logoPick}><input type="radio" name={`logo-${c.id}`} checked={!src.logo} onChange={() => setSrc({ ...src, logo: '' })} /> None</label>
          {Object.entries(SOURCE_LOGOS).map(([k, l]) => (
            <label key={k} className={s.logoPick}><input type="radio" name={`logo-${c.id}`} checked={src.logo === k} onChange={() => setSrc({ ...src, logo: k })} /><img src={l.src} alt="" /> {l.name}</label>
          ))}
        </div>
        <span className={n.note}>Shown at the foot of every entry's popup. {!parent ? 'Collections inside this one use it unless they set their own.'
          : inherited ? `These come from “${parent.name}”, the collection this one is inside, and follow it. Change anything here to give this collection its own source.`
            : parent.credit ? <>This collection has its own source. <button type="button" className={n.link} onClick={() => setSrc(asForm(parent.credit))}>Use the source of “{parent.name}” again</button></>
              : 'Leave it empty to use the source of the collection it’s inside.'}</span>
      </fieldset>
      <label className={n.field}>Inside
        <select className={n.input} value={parentId} onChange={(e) => setParentId(e.target.value)}>
          <option value="">Nothing (top level)</option>
          {choices.map((x) => <option key={x.id} value={x.id}>{x.path.join(' › ')}</option>)}
        </select>
        {c.alsoOn?.length > 0 && <span className={n.note}>Also shown on {c.alsoOn.map((x) => `/${x}`).join(', ')}: take it off there before nesting it.</span>}
      </label>
      <label className={n.field}>Entries without a photo
        <select className={n.input} value={parent ? free : String(free === 'true')} onChange={(e) => setFree(e.target.value)}>
          {parent && <option value="">Same as “{parent.name}” ({parent.photoFree ? 'shown to visitors' : 'hidden from visitors'})</option>}
          <option value="false">Hidden from visitors until they have a photo</option>
          <option value="true">Shown to visitors</option>
        </select>
        <span className={n.note}>For imported records that will never have photos, choose “Shown to visitors”. {parent ? '' : 'Collections inside this one follow it unless they set their own.'}</span>
      </label>
      <div className={n.field}>Marker<MarkerPicker value={style} onChange={setStyle} glyphs={glyphs} inherit={inherit} /></div>
      <ZoomField value={zoom} onChange={setZoom} mapZoom={mapZoom} onClear={() => setZoom('')} clearLabel={parent ? `Same as “${parent.name}”` : 'Show at every zoom'}
        note={zoom !== '' ? null : parent?.minZoom != null ? `same as “${parent.name}” (${parent.minZoom})` : 'every zoom'} />
      <span className={n.note}>Leave it empty to show {parent ? `from the same zoom as “${parent.name}”` : 'at every zoom'}. A bigger number means people zoom in further before the entries appear. {parent ? '' : 'Collections inside this one follow it unless they set their own.'}</span>
      <div className={n.toolRow}>
        <button type="button" className={n.btn} disabled={b.busy || !name.trim()} onClick={save}>{b.busy ? 'Saving…' : 'Save settings'}</button>
        {saved && !b.busy && <span className={n.note} role="status" style={{ color: '#15803d' }}>Saved.</span>}
      </div>
      {b.err && <div className={n.err}>{b.err}</div>}
      {inside.length > 0 && (
        <fieldset className={s.sourceBox}>
          <legend>Sub-collections</legend>
          <span className={n.note}>The {inside.length === 1 ? 'collection' : `${inside.length} collections`} inside this one use{inside.length === 1 ? 's' : ''} its marker, source, zoom and photo setting unless given {inside.length === 1 ? 'its' : 'their'} own.
            {own.length ? ` ${own.length === 1 ? 'One has' : `${own.length} have`} settings of ${own.length === 1 ? 'its' : 'their'} own: ${own.map((x) => x.name).join(', ')}.` : ' None has its own right now.'}</span>
          <div className={n.toolRow}>
            <button type="button" className={n.small} disabled={b.busy || !own.length || !name.trim()} onClick={applyAll}>Apply these settings to all sub-collections</button>
            {applied != null && !b.busy && <span className={n.note} role="status" style={{ color: '#15803d' }}>Applied to {applied}.</span>}
          </div>
        </fieldset>
      )}
    </div>
  )
}

export function NewCollection({ site, tree, ed, onCreated, mapZoom }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState(''), [parentId, setParentId] = useState(''), [zoom, setZoom] = useState('')
  const b = useBusy()
  if (!open) return <button type="button" className={n.small} onClick={() => setOpen(true)}>+ New collection</button>
  const create = (e) => {
    e.preventDefault()
    b.run(async () => { const r = await ed.act('createCollection', { site, name: name.trim(), parentId: parentId || null, ...(zoom === '' ? {} : { style: { minZoom: Number(zoom) } }) }); setName(''); setParentId(''); setZoom(''); setOpen(false); onCreated?.(r?.id) })
  }
  return (
    <form className={`${n.form} ${s.coll}`} onSubmit={create}>
      <label className={n.field}>Name<input className={n.input} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} autoFocus placeholder="e.g. Nurdle Collection Projects" /></label>
      <label className={n.field}>Inside
        <select className={n.input} value={parentId} onChange={(e) => setParentId(e.target.value)}>
          <option value="">Nothing (top level)</option>
          {parentChoices(tree, null).map((x) => <option key={x.id} value={x.id}>{x.path.join(' › ')}</option>)}
        </select>
      </label>
      <ZoomField value={zoom} onChange={setZoom} mapZoom={mapZoom} onClear={() => setZoom('')} note={zoom === '' ? (parentId ? 'same as the collection it’s inside' : 'every zoom') : null} />
      <span className={n.note}>New collections start hidden: add entries, then publish.</span>
      <div className={n.toolRow}>
        <button className={n.btn} disabled={b.busy || !name.trim()}>Create</button>
        <button type="button" className={n.small} onClick={() => setOpen(false)}>Cancel</button>
      </div>
      {b.err && <div className={n.err}>{b.err}</div>}
    </form>
  )
}

export function Trash({ ed }) {
  const t = ed.manage?.trash
  const b = useBusy()
  if (!t) return null
  const count = t.collections.length + t.entries.length + t.photos.length
  const restore = (body) => b.run(() => ed.act('restore', body))
  return (
    <div>
      {count === 0 && <div className={n.note}>Nothing in the Trash.</div>}
      {t.collections.map((x) => (
        <div key={x.batch} className={n.removedRow}>
          <span>{x.label}<span className={n.note}> · collection{x.collections > 1 ? ` + ${x.collections - 1} inside` : ''}{x.entries ? `, ${x.entries} entries` : ''} · removed {fmt(x.removedAt)}{x.removedBy ? ` by ${x.removedBy}` : ''}</span></span>
          <button type="button" className={n.small} disabled={b.busy} onClick={() => restore({ batch: x.batch })}>Restore</button>
        </div>
      ))}
      {t.entries.map((x) => (
        <div key={x.batch} className={n.removedRow}>
          <span>{x.label}<span className={n.note}> · entry · removed {fmt(x.removedAt)}{x.removedBy ? ` by ${x.removedBy}` : ''}</span></span>
          <button type="button" className={n.small} disabled={b.busy} onClick={() => restore({ batch: x.batch })}>Restore</button>
        </div>
      ))}
      {t.photos.map((x) => (
        <div key={x.photoId} className={n.removedRow}>
          {x.kind === 'video'
            ? (x.poster ? <img src={x.poster} alt="" referrerPolicy="no-referrer" className={n.thumb} style={{ width: 48, height: 36 }} /> : <span className={n.thumb} style={{ width: 48, height: 36 }} />)
            : <img src={x.url} alt="" className={n.thumb} style={{ width: 48, height: 36 }} />}
          <span style={{ flex: 1 }}>{x.caption || (x.kind === 'video' ? 'Video' : 'Photo')}<span className={n.note}> · from “{x.entryTitle}” · removed {fmt(x.removedAt)}</span></span>
          <button type="button" className={n.small} disabled={b.busy} onClick={() => restore({ photoId: x.photoId })}>Restore</button>
        </div>
      ))}
      {b.err && <div className={n.err}>{b.err}</div>}
    </div>
  )
}

/** Subsite Admins: who edits here. Editors get a grant on one collection (and what's inside it) or on the whole subsite. */
export function People({ site, ed, tree }) {
  const p = ed.manage?.people
  const [email, setEmail] = useState(''), [scope, setScope] = useState(''), [name, setName] = useState('')
  const [askInvite, setAskInvite] = useState(null)   // the email with no account yet
  const [ok, setOk] = useState(null)
  const b = useBusy()
  if (!p) return null
  const admins = p.members.filter((m) => m.role === 'site_admin')
  const editors = new Map()
  for (const g of p.grants) {
    if (!editors.has(g.userId)) editors.set(g.userId, { userId: g.userId, email: g.email, name: g.name, grants: [] })
    editors.get(g.userId).grants.push(g.collectionId)
  }
  // Editors appointed in /admin/users but not yet given any collection
  for (const m of p.members) if (m.role === 'editor' && !editors.has(m.userId)) editors.set(m.userId, { userId: m.userId, email: m.email, name: m.name, grants: [] })
  const ownColls = [...tree.byId.values()].filter((c) => c.homeSite === site && c.canManage)
  const collName = (cid) => (cid == null ? 'All collections here' : tree.byId.get(cid)?.path.join(' › ') || 'A removed collection')
  const add = (invite) => b.run(async () => {
    setOk(null)
    const who = email.trim()
    try {
      await ed.act('grantEditor', { site, email: who, collectionId: scope === '' ? null : Number(scope), ...(invite ? { invite: true, name: name.trim() } : {}) })
    } catch (e) {
      if (e.code === 'NO_ACCOUNT') { setAskInvite(who); return }
      throw e
    }
    setOk(invite ? `Invite sent to ${who}. They can edit here once they set up their account.` : `${who} can now edit ${scope === '' ? 'every collection here' : `“${collName(Number(scope))}”`}.`)
    setEmail(''); setName(''); setAskInvite(null)
  })
  const revoke = (e, cid) => {
    if (window.confirm(`Stop ${e.name || e.email} editing ${cid == null ? 'all collections here' : `“${collName(cid)}”`}? Their past changes stay.`)) {
      b.run(() => ed.act('revokeEditor', { site, userId: e.userId, collectionId: cid }))
    }
  }
  return (
    <div>
      <div className={n.note} style={{ marginBottom: 4 }}>Subsite Admins (appointed by the EarthAtlas admin)</div>
      {admins.length ? admins.map((m) => <div key={m.userId} className={s.entryLine}>{m.name || m.email}<span className={n.note}>{m.name ? ` · ${m.email}` : ''}</span></div>)
        : <div className={n.note}>None yet.</div>}
      <div className={n.note} style={{ margin: '8px 0 4px' }}>Editors (add, edit and remove entries)</div>
      {!editors.size && <div className={n.note}>None yet.</div>}
      {[...editors.values()].map((e) => (
        <div key={e.userId} style={{ marginBottom: 6 }}>
          <div className={s.entryLine}>{e.name || e.email}<span className={n.note}>{e.name ? ` · ${e.email}` : ''}</span></div>
          <div className={n.toolRow}>
            {!e.grants.length && <span className={n.note}>No collections yet: add them below with their email.</span>}
            {e.grants.map((cid) => (
              <span key={cid ?? 'all'} className={s.chip} style={{ cursor: 'default', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                {collName(cid)}
                <button type="button" className={n.link} style={{ padding: 0, textDecoration: 'none' }} disabled={b.busy} onClick={() => revoke(e, cid)}
                  aria-label={`Remove ${e.email} from ${collName(cid)}`} title="Remove">✕</button>
              </span>
            ))}
          </div>
        </div>
      ))}
      <form className={`${n.form} ph-no-capture`} onSubmit={(ev) => { ev.preventDefault(); add(false) }}>
        <label className={n.field}>Add an Editor
          <input className={n.input} type="email" autoComplete="off" placeholder="their email" value={email} onChange={(ev) => { setEmail(ev.target.value); setAskInvite(null) }} />
        </label>
        <label className={n.field}>Can edit
          <select className={n.input} value={scope} onChange={(ev) => setScope(ev.target.value)}>
            <option value="">All collections here</option>
            {ownColls.map((c) => <option key={c.id} value={c.id}>{c.path.join(' › ')}{c.children.length ? ' (and what’s inside)' : ''}</option>)}
          </select>
        </label>
        {askInvite ? (
          <div className={s.offer}>
            <span>No EarthAtlas account uses {askInvite} yet. Send them an invite? (The EarthAtlas admin is told about each invite.)</span>
            <input className={n.input} placeholder="Their name (optional)" maxLength={80} value={name} onChange={(ev) => setName(ev.target.value)} />
            <button type="button" className={n.small} disabled={b.busy} onClick={() => add(true)}>Send invite</button>
            <button type="button" className={n.link} onClick={() => setAskInvite(null)}>Cancel</button>
          </div>
        ) : <div className={n.toolRow}><button className={n.small} disabled={b.busy || !/\S+@\S+\.\S+/.test(email)}>Add Editor</button></div>}
      </form>
      {ok && <div className={n.note} role="status" style={{ color: '#15803d' }}>{ok}</div>}
      {b.err && <div className={n.err}>{b.err}</div>}
    </div>
  )
}
