/**
 * "Edit this map": all editing for a map page in one centered dialog (Josh 2026-11-17: editing in place in the left
 * panel was confusing; nothing in editing happens on the page's own map any more, placing a pin included).
 *
 *   <EditMapBar sc ed onOpen />     the one button in the panel (EditMapBar.jsx; kept apart so this file loads on demand)
 *   <EditDialog … onClose />        the dialog
 *
 * Sections on the left, each shown only to people who may use it (the server checks every write again):
 *   Collections   a list of this subsite's collections → one collection: its entries (add, edit, import a file) and
 *                 its settings. An entry opens its form here, with its own search + small map for the location.
 *   Map panel     Admins: the built-in datasets of the left panel (order, names, text, colors, icons, zoom, popup
 *                 images, remove / restore). The page passes the rows in (panelNodes) since it knows how to draw them.
 *   People        Subsite Admins: who edits here.
 *   Trash         removed collections, entries and photos, each with Restore.
 *
 * Props: site, siteName, sc (useSiteContent), ed (useCollectionEditing, active while open), tree (collections tree
 * with manage flags), glyphs, kit, panelNodes [{ node, siblings, label, children: [{ node, siblings, label }] }],
 * panelTree, start { center, zoom } (the page map's view: where a new entry's location map opens), searchPlaceholder,
 * open { entryId? } (start on that entry), onClose.
 */
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { NodeTools, RemovedList } from '../components/panel/NavAdmin.jsx'
import Chevron from '../components/panel/Chevron.jsx'
import { CollectionForm, NewCollection, People, Trash, useBusy } from './CollectionsManager.jsx'
import EntryEditor from './EntryEditor.jsx'
import { markerDataUri } from '../lib/markers.js'
import { mixPanelRows } from './collections.js'
import n from '../components/panel/NavAdmin.module.css'
import s from './Collections.module.css'
import d from './EditDialog.module.css'

/** A row's sub-items behind a turndown, closed until asked for (Josh 2026-11-17: less scrolling in Map panel). */
function Fold({ name, count, noun = 'item', children }) {
  const [open, setOpen] = useState(false)
  const label = `${count} ${count === 1 ? noun : `${noun}s`} inside`
  return (
    <div className={d.panelChildren}>
      <button type="button" className={d.fold} aria-expanded={open} aria-label={`${label} ${name}`} onClick={() => setOpen(!open)}>
        <Chevron up={open} size={14} /> {label}
      </button>
      {open && children}
    </div>
  )
}

// The file importer pulls in a map-file reader (GDAL); load it only when someone opens it
const ImportSheet = lazy(() => import('./ImportSheet.jsx'))

/**
 * A list reordered by dragging (Josh 2026-11-17: drag and drop on Map panel, not up/down arrows). Each row has a grip
 * on its left: drag it (mouse, pen or touch) and a line shows where the row will land; the list scrolls when the
 * pointer nears its top or bottom. With the grip focused, the up and down arrow keys move the row one place, so
 * reordering never needs a drag. rows: [{ id, name, body }]; onOrder(ids) saves and returns a promise.
 */
function SortList({ rows, onOrder, small = false }) {
  const [drag, setDrag] = useState(null)   // { from, to } while dragging: `to` = the gap the row would drop into (0..n)
  const [busy, setBusy] = useState(false), [err, setErr] = useState(null)
  const els = useRef([])
  const save = async (ids) => { setBusy(true); setErr(null); try { await onOrder(ids) } catch (e) { setErr(e.message) } finally { setBusy(false) } }
  const moveTo = (from, gap) => {
    const at = gap > from ? gap - 1 : gap
    if (at === from) return
    const ids = rows.map((r) => r.id); const [x] = ids.splice(from, 1); ids.splice(at, 0, x)
    save(ids)
  }
  const gapAt = (y) => els.current.slice(0, rows.length).filter((el) => { if (!el) return false; const r = el.getBoundingClientRect(); return y > r.top + r.height / 2 }).length
  const down = (e, i) => { if (busy || (e.button != null && e.button !== 0)) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); e.currentTarget.focus(); setDrag({ from: i, to: i }) }
  const move = (e) => {
    if (!drag) return
    const pane = e.currentTarget.closest(`.${d.pane}`)
    if (pane) { const r = pane.getBoundingClientRect(); if (e.clientY < r.top + 48) pane.scrollTop -= 16; else if (e.clientY > r.bottom - 48) pane.scrollTop += 16 }
    const to = gapAt(e.clientY)
    if (to !== drag.to) setDrag({ ...drag, to })
  }
  const up = () => { if (!drag) return; const { from, to } = drag; setDrag(null); moveTo(from, to) }
  const key = (e, i) => {
    if (busy || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return
    e.preventDefault()
    const at = i + (e.key === 'ArrowUp' ? -1 : 1)
    if (at >= 0 && at < rows.length) moveTo(i, at > i ? at + 1 : at)
  }
  const lands = drag && drag.to !== drag.from && drag.to !== drag.from + 1 ? drag.to : null
  return (
    <div className={`${d.sort} ${busy ? d.sortBusy : ''}`}>
      {rows.map((r, i) => (
        <div key={r.id} ref={(el) => { els.current[i] = el }} className={`${small ? d.sortRowSmall : d.sortRow} ${drag?.from === i ? d.sortDragging : ''} ${lands === i ? d.sortLandBefore : ''} ${lands === rows.length && i === rows.length - 1 ? d.sortLandAfter : ''}`}>
          <button type="button" className={d.grip} disabled={rows.length < 2} aria-disabled={busy || undefined} aria-label={`Reorder ${r.name}: drag, or press the up and down arrow keys`} title="Drag to reorder"
            onPointerDown={(e) => down(e, i)} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setDrag(null)} onKeyDown={(e) => key(e, i)}>
            <svg width="14" height="18" viewBox="0 0 14 18" fill="currentColor" aria-hidden="true"><circle cx="4" cy="3" r="1.6" /><circle cx="10" cy="3" r="1.6" /><circle cx="4" cy="9" r="1.6" /><circle cx="10" cy="9" r="1.6" /><circle cx="4" cy="15" r="1.6" /><circle cx="10" cy="15" r="1.6" /></svg>
          </button>
          <div className={d.sortBody}>{r.body}</div>
        </div>
      ))}
      {err && <div className={d.err} role="alert">{err}</div>}
    </div>
  )
}

const plural = (k, one, many = `${one}s`) => `${k} ${k === 1 ? one : many}`

function CollectionList({ site, tree, ed, roots, selId, onSelect, canManage, mapZoom }) {
  const row = (c, depth) => (
    <div key={c.id}>
      <button type="button" className={`${d.collRow} ${c.id === selId ? d.collRowOn : ''}`} style={{ paddingLeft: 10 + depth * 18 }} aria-current={c.id === selId ? 'true' : undefined} onClick={() => onSelect(c.id)}>
        <img src={markerDataUri(c.pin)} alt="" height={18} />
        <span className={d.collRowText}>
          <span className={d.collRowName}>{c.name}{c.hidden && <span className={d.hiddenBadge}>Hidden</span>}</span>
          <span className={d.collRowSub} style={{ display: 'block' }}>{plural(c.entries.length, 'entry', 'entries')}{c.children.length ? ` · ${plural(c.children.length, 'collection')} inside` : ''}</span>
        </span>
      </button>
      {c.children.map((k) => row(k, depth + 1))}
    </div>
  )
  return (
    <div className={d.list}>
      <div className={d.listHead}>Collections</div>
      {!roots.length && <div className={d.empty} style={{ padding: '0 10px' }}>{canManage ? 'No collections yet.' : 'No collections you can edit here.'}</div>}
      {roots.map((c) => row(c, 0))}
      {canManage && <div className={d.listFoot}><NewCollection site={site} tree={tree} ed={ed} mapZoom={mapZoom} onCreated={(id) => id && onSelect(id)} /></div>}
    </div>
  )
}

function CollectionPane({ c, siblings, tree, ed, glyphs, mapZoom, onAddEntry, onOpenEntry, onImport }) {
  const [sub, setSub] = useState('entries')
  const b = useBusy()
  const i = siblings.indexOf(c)
  const move = (k) => b.run(() => {
    const ids = siblings.map((x) => x.id); [ids[i], ids[i + k]] = [ids[i + k], ids[i]]
    return ed.act('reorderCollections', { site: c.homeSite, parentId: c.parentId, ids })
  })
  const remove = () => {
    const inside = c.total ? ` and its ${plural(c.total, 'entry', 'entries')}` : ''
    if (window.confirm(`Move “${c.name}”${c.children.length ? ', the collections inside it,' : ''}${inside} to the Trash? You can restore it from there.`)) b.run(() => ed.act('removeCollection', { id: c.id }))
  }
  const entries = c.entries.slice().sort((a, z) => a.title.localeCompare(z.title))
  const showSettings = c.canManage && sub === 'settings'
  return (
    <>
      <div className={d.paneHead}>
        <h3 className={d.paneTitle}>{c.name}{c.hidden && <span className={d.hiddenBadge}>Hidden</span>}</h3>
        {c.canManage && (
          <div className={d.rowBtns}>
            <button type="button" className={n.small} disabled={b.busy || i <= 0} onClick={() => move(-1)}>Move up</button>
            <button type="button" className={n.small} disabled={b.busy || i < 0 || i >= siblings.length - 1} onClick={() => move(1)}>Move down</button>
            <button type="button" className={n.small} disabled={b.busy} onClick={() => b.run(() => ed.act('updateCollection', { id: c.id, hidden: !c.hidden }))}>{c.hidden ? 'Publish' : 'Hide'}</button>
            <button type="button" className={`${n.small} ${d.danger}`} disabled={b.busy} onClick={remove}>Remove</button>
          </div>
        )}
      </div>
      {c.hidden && <div className={d.note} style={{ margin: '-4px 0 10px' }}>Hidden: visitors don’t see this collection, and it is not in the Map panel list, until you publish it.</div>}
      {b.err && <div className={d.err} style={{ margin: '0 0 10px' }}>{b.err}</div>}
      {c.canManage && (
        <div className={d.subTabs} role="tablist">
          <button type="button" role="tab" aria-selected={sub === 'entries'} className={`${d.subTab} ${sub === 'entries' ? d.subTabOn : ''}`} onClick={() => setSub('entries')}>Entries ({entries.length})</button>
          <button type="button" role="tab" aria-selected={sub === 'settings'} className={`${d.subTab} ${sub === 'settings' ? d.subTabOn : ''}`} onClick={() => setSub('settings')}>Name, marker and source</button>
        </div>
      )}
      {showSettings && (
        <div className={d.onMap}>
          <span><strong>{c.hidden ? 'Not on the map' : 'On the map'}</strong><span className={d.note} style={{ display: 'block' }}>{c.hidden
            ? 'Visitors don’t see this collection, and it is not in the Map panel list.'
            : 'Visitors see this collection, and it is in the Map panel list, where you set its place among the datasets.'}</span></span>
          <button type="button" className={c.hidden ? d.primary : d.plain} disabled={b.busy} onClick={() => b.run(() => ed.act('updateCollection', { id: c.id, hidden: !c.hidden }))}>{c.hidden ? 'Add to the map' : 'Take off the map'}</button>
        </div>
      )}
      {showSettings ? <CollectionForm key={c.id} c={c} tree={tree} ed={ed} glyphs={glyphs} mapZoom={mapZoom} /> : !c.canEditEntries ? <div className={d.empty}>You can’t edit this collection’s entries. Pick one of the collections inside it.</div> : (
        <>
          <div className={d.entriesHead}>
            <span>{c.canManage ? '' : `Entries (${entries.length})`}</span>
            {c.canManage && onImport && <button type="button" className={d.plain} onClick={() => onImport(c.id)}>Import a file…</button>}
            <button type="button" className={d.primary} onClick={() => onAddEntry(c.id)}>+ Add entry</button>
          </div>
          {!entries.length ? <div className={d.empty}>No entries yet.</div> : (
            <div className={d.entries}>
              {entries.map((e) => (
                <button key={e.id} type="button" className={d.entryRow} onClick={() => onOpenEntry(e.id)}>
                  <span className={d.entryRowTitle}>{e.title}</span>
                  {e.photos.length ? <span className={d.entryRowMeta}>{[['photo', e.photos.filter((p) => p.kind !== 'video').length], ['video', e.photos.filter((p) => p.kind === 'video').length]].filter(([, k]) => k).map(([w, k]) => plural(k, w)).join(', ')}</span> : <span className={c.photoFree ? d.entryRowMeta : d.entryRowWarn}>{c.photoFree ? 'no photo' : 'needs a photo'}</span>}
                  <span className={d.entryRowEdit}>Edit</span>
                </button>
              ))}
            </div>
          )}
          <div className={d.note} style={{ marginTop: 8 }}>{c.photoFree ? 'Visitors see every entry here, with or without a photo.' : 'Visitors see an entry once it has a photo.'}</div>
        </>
      )}
    </>
  )
}

export default function EditDialog({ site, siteName, sc, ed, tree, glyphs, kit, panelNodes = [], panelTree, start, searchPlaceholder, open, onClose }) {
  const canCollections = ed.standing?.state === 'ok'
  const canPanel = sc.admin?.state === 'unlocked'
  const canManage = ['site_admin', 'admin'].includes(ed.manage?.me.level)
  const [tab, setTab] = useState(canCollections ? 'collections' : 'panel')
  const [selId, setSelId] = useState(null)
  // What the Collections pane shows instead of the collection: an entry's form or the importer
  const [view, setView] = useState(open?.entryId ? { entryId: open.entryId } : null)

  // Only this subsite's own collections are edited here (ones attached from elsewhere are edited on their home subsite)
  const roots = tree.roots.filter((c) => c.homeSite === site && (c.canManage || c.canEditEntries || c.children.length))
  const sel = (selId != null && tree.byId.get(selId)) || null
  useEffect(() => {   // start on the opened entry's collection, else the first collection
    if (sel || !ed.manage) return
    const e = open?.entryId ? tree.entries.get(open.entryId) : null
    const first = e ? e.collectionId : roots[0]?.id
    if (first != null) setSelId(first)
  }, [ed.manage, sel]) // eslint-disable-line react-hooks/exhaustive-deps

  const working = !!view
  const close = () => { if (!working || window.confirm('Close without saving what you have open?')) onClose() }
  useEffect(() => {
    const key = (e) => { if (e.key === 'Escape' && !working && !document.querySelector('[aria-modal="true"][aria-labelledby="ea-unlock-title"]')) onClose() }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [working, onClose])
  const goTab = (t) => { if (!working || window.confirm('Leave without saving what you have open?')) { setView(null); setTab(t) } }

  const tabs = [
    canCollections && ['collections', 'Collections'],
    canPanel && ['panel', 'Map panel'],
    canCollections && canManage && ed.manage?.people && ['people', 'People'],
    canCollections && ed.manage?.trash && ['trash', 'Trash'],
  ].filter(Boolean)

  const entry = view?.entryId ? tree.entries.get(view.entryId) : null
  const shown = (c) => c.children.filter((k) => !k.hidden)   // Map panel lists only what is on the map
  const siblingsOf = (c) => (c.parentId != null && tree.byId.get(c.parentId) ? tree.byId.get(c.parentId).children : roots)

  let body
  if (tab === 'collections') {
    if (ed.error) body = <div className={d.pane}><div className={d.err}>{ed.error}</div></div>
    else if (!ed.manage) body = <div className={d.pane}><div className={d.empty}>Loading collections…</div></div>
    else if (view && (view.newIn != null || entry)) {
      body = (
        <div className={d.pane}>
          <EntryEditor key={`${view.entryId || 'new'}-${view.k || 0}`} ed={ed} tree={tree} site={site} start={start} searchPlaceholder={searchPlaceholder}
            entry={entry} collectionId={view.newIn} initialError={view.error}
            onClose={() => setView(null)}
            onSaved={(id, o = {}) => { const e = tree.entries.get(id); if (e) setSelId(e.collectionId); setView(o.reopen ? { entryId: id, error: o.error, k: Date.now() } : null) }} />
        </div>
      )
    } else if (view?.importInto != null && tree.byId.get(view.importInto)) {
      body = (
        <div className={d.pane}>
          <Suspense fallback={<div className={d.empty}>Loading the importer…</div>}>
            <ImportSheet ed={ed} tree={tree} collectionId={view.importInto} start={start} onClose={() => setView(null)} />
          </Suspense>
        </div>
      )
    } else {
      body = (
        <>
          <CollectionList site={site} tree={tree} ed={ed} roots={roots} selId={sel?.id} onSelect={setSelId} canManage={canManage} mapZoom={start?.zoom} />
          <div className={d.pane}>
            {sel ? <CollectionPane key={sel.id} c={sel} siblings={siblingsOf(sel)} tree={tree} ed={ed} glyphs={glyphs} mapZoom={start?.zoom}
              onAddEntry={(id) => setView({ newIn: id })} onOpenEntry={(id) => setView({ entryId: id })} onImport={(id) => setView({ importInto: id })} />
              : <div className={d.empty}>{roots.length ? 'Choose a collection.' : canManage ? 'Make your first collection with “New collection”.' : 'No collections you can edit here.'}</div>}
          </div>
        </>
      )
    }
  } else if (tab === 'panel') {
    body = (
      <div className={d.pane}>
        <div className={d.paneHead}><h3 className={d.paneTitle}>Map panel</h3></div>
        <div className={d.note} style={{ marginBottom: 6 }}>Everything in the “On the map” panel, datasets and published collections together, in the order visitors see. Drag a row by its grip to reorder.</div>
        <SortList onOrder={async (ids) => { await sc.act('order', { ids }); await ed.reload() }} rows={mixPanelRows(panelNodes.map((p) => p.node), tree.roots.filter((c) => !c.hidden)).map(({ id, node, collection: c }) => {
          // A collection sits among the datasets; its own settings and entries stay on the Collections tab
          if (c) return {
            id, name: c.name,
            body: (
              <>
                <div className={d.panelNodeName}><img src={markerDataUri(c.pin)} alt="" height={18} /> {c.name}{c.hidden && <span className={d.hiddenBadge}>Hidden</span>}</div>
                <div className={d.rowBtns} style={{ marginTop: 6 }}>
                  {roots.includes(c)
                    ? <button type="button" className={n.small} onClick={() => { setSelId(c.id); setTab("collections") }}>Edit</button>
                    : <span className={d.note}>Edited on its home site</span>}
                  <span className={d.note}>Collection · {plural(c.total, 'entry', 'entries')}</span>
                </div>
                {shown(c).length > 0 && (
                  <Fold name={c.name} count={shown(c).length} noun="collection">
                    <SortList small onOrder={(kids) => ed.act('reorderCollections', { site: c.homeSite, parentId: c.id, ids: [...kids, ...c.children.filter((k) => k.hidden).map((k) => k.id)] })} rows={shown(c).map((k) => ({
                      id: k.id, name: k.name,
                      body: (
                        <div className={d.panelChildName}><img src={markerDataUri(k.pin)} alt="" height={15} /> {k.name}{k.hidden && <span className={d.hiddenBadge}>Hidden</span>}
                          <span className={d.note}>{plural(k.total, 'entry', 'entries')}</span>
                          {k.canManage && <button type="button" className={n.small} onClick={() => { setSelId(k.id); setTab("collections") }}>Edit</button>}
                        </div>
                      ),
                    }))} />
                  </Fold>
                )}
              </>
            ),
          }
          const p = panelNodes.find((x) => x.node === node)
          return {
          id: p.node.id, name: p.node.name,
          body: (
            <>
              <div className={d.panelNodeName}>{p.label}</div>
              <NodeTools node={p.node} siblings={p.siblings} sc={sc} kit={kit} arrows={false} />
              {p.children?.length > 0 && (
                <Fold name={p.node.name} count={p.children.length}>
                  <SortList small onOrder={(ids) => sc.act('order', { ids })} rows={p.children.map((c) => ({
                    id: c.node.id, name: c.node.name,
                    body: <><div className={d.panelChildName}>{c.label}</div><NodeTools node={c.node} siblings={c.siblings} sc={sc} kit={kit} compact arrows={false} /></>,
                  }))} />
                </Fold>
              )}
            </>
          ),
          }
        })} />
        {panelTree && <RemovedList tree={panelTree} sc={sc} />}
      </div>
    )
  } else if (tab === 'people') {
    body = <div className={d.pane}><div className={d.paneHead}><h3 className={d.paneTitle}>People</h3></div><People site={site} ed={ed} tree={tree} /></div>
  } else {
    body = <div className={d.pane}><div className={d.paneHead}><h3 className={d.paneTitle}>Trash</h3></div><Trash ed={ed} /></div>
  }

  return createPortal(
    <div className={d.scrim}>
      <div className={`${d.card} ${n.light} ${s.light}`} role="dialog" aria-modal="true" aria-labelledby="ea-edit-title">
        <div className={d.head}>
          <div className={d.headText}>
            <h2 id="ea-edit-title" className={d.title}>Edit this map</h2>
            <div className={d.sub}>{siteName} · changes reach visitors within about a minute</div>
          </div>
          <button type="button" className={d.done} onClick={close}>Done</button>
        </div>
        <div className={d.body}>
          {tabs.length > 1 && (
            <div className={d.tabs} role="tablist" aria-label="What to edit">
              {tabs.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={`${d.tab} ${tab === id ? d.tabOn : ''}`} onClick={() => goTab(id)}>{label}</button>)}
            </div>
          )}
          {body}
        </div>
      </div>
    </div>,
    document.body,
  )
}
