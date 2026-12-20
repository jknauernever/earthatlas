/**
 * Import a map-data file into a collection (design: docs/mockups/collections-import.html). Subsite Admins only.
 *   1 File            pick the file; when it holds several layers, tick the ones to import (Josh 2026-11-17: all or
 *                     some at once) and say whether each becomes its own collection inside this one
 *   2 Match fields    per layer (their columns differ), where each column goes: title, description, a Details line, the sub-collection, or left out;
 *                     the points show on a small preview map beside the form while matching
 * It lives inside the "Edit this map" dialog (EditDialog.jsx) and draws nothing on the page's own map.
 *   3 Check           what will happen, in words, plus anything that needs a look (same names, rows skipped); Import
 * After: everything is hidden until published, and "Undo this import" moves it all to the Trash in one step.
 * Reading happens in the browser (src/collections/importFile.js); only the finished rows are sent.
 * Every wait shows the shared spinner with the step in words; a bar only where the count is known (layers read of
 * layers ticked). The save is one request, so it gets the spinner alone, never a made-up percentage.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import mapboxgl from 'mapbox-gl'
import 'mapbox-gl/dist/mapbox-gl.css'
import { mapboxToken } from '../lib/mapboxToken.js'
import { ACCEPT, openFile, guessColumns, buildRows, meters } from './importFile.js'
import Spinner from '../components/panel/Spinner.jsx'
import n from '../components/panel/NavAdmin.module.css'
import s from './Collections.module.css'
import d from './EditDialog.module.css'

const PREVIEW = 'ea-import-preview'
const GROUP_COLORS = ['#fde68a', '#a7f3d0', '#bfdbfe', '#fbcfe8', '#ddd6fe', '#fed7aa']
const TO = [['title', 'Title'], ['description', 'Description'], ['detail', 'Detail line'], ['group', 'Sub-collection'], ['skip', 'Leave out']]

function usePreview(map, rows, groups) {
  useEffect(() => {
    if (!map || !rows) return
    const color = ['match', ['get', 'g'], ...groups.flatMap((g, i) => [g, GROUP_COLORS[i % GROUP_COLORS.length]]), GROUP_COLORS[0]]
    const data = { type: 'FeatureCollection', features: rows.map((r) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [r.lon, r.lat] }, properties: { g: r.group || '', warn: r.warn ? 1 : 0 } })) }
    if (map.getSource(PREVIEW)) map.getSource(PREVIEW).setData(data)
    else {
      map.addSource(PREVIEW, { type: 'geojson', data })
      map.addLayer({ id: PREVIEW, type: 'circle', source: PREVIEW, paint: {
        'circle-radius': 9, 'circle-color': groups.length ? color : GROUP_COLORS[0], 'circle-opacity': 0.25,
        'circle-stroke-width': ['case', ['==', ['get', 'warn'], 1], 3, 2], 'circle-stroke-color': ['case', ['==', ['get', 'warn'], 1], '#f59e0b', groups.length ? color : GROUP_COLORS[0]] } })
    }
    if (groups.length && map.getLayer(PREVIEW)) { map.setPaintProperty(PREVIEW, 'circle-color', color) }
  }, [map, rows, groups])
  useEffect(() => () => { try { if (map?.getLayer(PREVIEW)) map.removeLayer(PREVIEW); if (map?.getSource(PREVIEW)) map.removeSource(PREVIEW) } catch { /* map gone */ } }, [map])
}

// A layer's name as a collection name: "Friends_In_and_OverWaterProjects" → "In and Over Water Projects" once the
// part every layer starts with ("Friends_") is dropped.
const words = (name) => name.replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').trim()
function collectionNames(layers) {
  const parts = layers.map((l) => l.name.split(/[_-]+/))
  let k = 0
  while (layers.length > 1 && parts.every((p) => p.length > k + 1 && p[k] === parts[0][k])) k++
  return new Map(layers.map((l, i) => [l.id, words(parts[i].slice(k).join('_')).slice(0, 120)]))
}
const countOf = (l) => (l.kind ? `${l.count} ${l.count === 1 ? l.kind.replace(/s$/, '') : l.kind}` : `${l.count} rows, no locations`)

export default function ImportSheet({ ed, tree, collectionId, start, onClose }) {
  const c = tree.byId.get(collectionId)
  const [step, setStep] = useState(1)
  const [file, setFile] = useState(null), [opened, setOpened] = useState(null)
  const [picks, setPicks] = useState({})              // layer id → { on, name }: ticked, and the collection it goes into
  const [mode, setMode] = useState('own')             // several layers: 'own' = each its own collection · 'direct' = all into this one
  const [sets, setSets] = useState([])                // the layers being imported, read: { id, name, kind, features, cols }
  const [activeId, setActiveId] = useState(null)      // the layer whose fields step 2 shows
  const [tidyText, setTidyText] = useState(true)
  const [status, setStatus] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const [renames, setRenames] = useState({})          // row index → new title (from the "same name" check)
  const [leftOut, setLeftOut] = useState({})          // row index → its label, for rows the user chose to leave out
  const [done, setDone] = useState(null)              // the server's answer after importing
  const [prog, setProg] = useState(null)              // reading several layers: { done, total, name }
  const showBusy = (el) => el?.scrollIntoView({ block: 'nearest' })   // a long layer list must not hide the indicator below the fold
  const busyRef = useRef(false)                       // one job at a time, even for a double click before the buttons gray out
  const canNest = c && c.path.length < 3
  const usable = useMemo(() => opened?.layers.filter((l) => l.kind && l.count > 0) || [], [opened])
  const several = usable.length > 1
  const own = several && mode === 'own' && canNest    // each layer becomes a collection inside this one
  const canGroup = c && c.path.length < (own ? 2 : 3) // room for sub-collections under where the entries land
  const collName = (id) => (picks[id]?.name || '').replace(/\s+/g, ' ').trim()

  // Where sub-collections can't go (too deep), a column guessed as one becomes a detail line instead
  const fit = (cols) => (canGroup ? cols : cols.map((x) => (x.to === 'group' ? { ...x, to: 'detail' } : x)))
  const built = useMemo(() => sets.map((l) => buildRows(l.features, fit(l.cols), { tidyText })), [sets, tidyText, canGroup]) // eslint-disable-line react-hooks/exhaustive-deps
  // Titles that repeat inside a layer get a number each ("… 1", "… 2"), so every entry is distinct without retyping
  // (Josh 2026-11-17). The check step shows them, numbered, ready to edit; an edit there wins.
  const rows = useMemo(() => {
    let i = 0
    const all = sets.flatMap((l, k) => built[k].rows.map((r) => ({ ...r, i: i++, layer: l.id, layerName: l.name, ...(own ? { into: collName(l.id) } : {}) }))).filter((r) => !leftOut[r.i])
    const same = new Map()
    for (const r of all) { if (!r.title) { r.blank = true; continue } const key = `${r.layer}\u0000${r.title.toLowerCase()}`; same.set(key, [...(same.get(key) || []), r]) }
    for (const g of same.values()) {
      if (g.length < 2) continue
      g.forEach((r, k) => { r.orig = r.title; r.auto = `${r.title.slice(0, 119 - String(k + 1).length)} ${k + 1}`; r.sameAs = g })
    }
    for (const r of all) r.title = (renames[r.i] || '').trim().slice(0, 120) || r.auto || r.title
    return all
  }, [sets, built, renames, leftOut, own, picks]) // eslint-disable-line react-hooks/exhaustive-deps
  // Rows with a location but nothing in the title column: the check step asks for a title (or to leave the row out)
  const blankRows = useMemo(() => rows.filter((r) => r.blank), [rows])
  const untitledRows = blankRows.filter((r) => !r.title)
  const dupes = useMemo(() => [...new Set(rows.map((r) => r.sameAs).filter(Boolean))], [rows])
  const active = sets.find((l) => l.id === activeId) || sets[0] || null
  // Step 2 previews the layer being matched; step 3 everything that will be imported
  const seen = useMemo(() => (step === 2 && active ? rows.filter((r) => r.layer === active.id) : rows), [rows, step, active])
  const groups = useMemo(() => [...new Set(seen.map((r) => r.group).filter(Boolean))], [seen])
  const shown = useMemo(() => seen.map((r) => ({ ...r, warn: !!r.sameAs })), [seen])
  const skipped = sets.flatMap((l, k) => built[k].skipped.map((x) => ({ ...x, layer: l.name })))
  // The preview map: made when step 2 first shows it, kept until the importer closes (one Mapbox map load per import)
  const showMap = step > 1 && !done
  const boxRef = useRef(null)
  const [map, setMap] = useState(null)
  useEffect(() => {
    if (!showMap || !boxRef.current || !mapboxToken) return
    mapboxgl.accessToken = mapboxToken
    const m = new mapboxgl.Map({ container: boxRef.current, style: 'mapbox://styles/mapbox/satellite-streets-v12', center: start?.center || [-123.0, 48.55], zoom: start?.zoom ?? 9,
      attributionControl: false, dragRotate: false, pitchWithRotate: false })
    m.addControl(new mapboxgl.AttributionControl({ compact: true }), 'bottom-right')
    m.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'top-right')
    m.on('load', () => setMap(m))
    return () => { setMap(null); m.remove() }
  }, [showMap]) // eslint-disable-line react-hooks/exhaustive-deps
  usePreview(showMap ? map : null, showMap ? shown : null, groups)

  useEffect(() => {   // fit the map to the points on show: the layer being matched, then all of them at the check
    if (!map || !seen.length) return
    const xs = seen.map((r) => r.lon), ys = seen.map((r) => r.lat)
    map.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], { padding: 40, maxZoom: 14, duration: 0 })
  }, [sets, map, active?.id, step]) // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (fn, label = '') => {
    if (busyRef.current) return
    busyRef.current = true; setBusy(true); setErr(''); setStatus(label)
    try { await fn() } catch (e) { setErr(e.message || 'Something went wrong.') } finally { busyRef.current = false; setBusy(false); setStatus(''); setProg(null) }
  }
  // Read the chosen layers (one already read keeps its field matches) and go on to matching
  const readLayers = async (o, list) => {
    const out = []
    for (const [k, l] of list.entries()) {
      if (list.length > 1) setProg({ done: k, total: list.length, name: l.name })
      const had = sets.find((x) => x.id === l.id && o === opened)
      if (had) { out.push(had); continue }
      const f = await o.read(l.id)
      if (!f.length) throw new Error(`The layer ${l.name} is empty.`)
      out.push({ id: l.id, name: l.name, kind: l.kind, features: f, cols: guessColumns(f) })
    }
    if (list.length > 1) setProg({ done: list.length, total: list.length, name: '' })
    setSets(out); setRenames({}); setLeftOut({})
    setActiveId((out.find((l) => !l.cols.some((x) => x.to === 'title')) || out[0]).id)
    setStep(2)
  }
  const pickFile = (f) => run(async () => {
    setFile(f); setOpened(null); setSets([]); setPicks({})
    const o = await openFile(f, setStatus)
    const ok = o.layers.filter((l) => l.kind && l.count > 0)
    if (!ok.length) throw new Error('That file has no layers with locations.')
    const names = collectionNames(ok)
    setPicks(Object.fromEntries(ok.map((l) => [l.id, { on: false, name: names.get(l.id) }])))
    setMode(canNest ? 'own' : 'direct')
    setOpened(o)
    if (ok.length === 1) await readLayers(o, ok)
  }, 'Reading the file…')
  // Dropping a file on the box does the same as choosing it (same rule as the photo box in EntryEditor)
  const [drag, setDrag] = useState(false)
  const dropFile = (e) => {
    e.preventDefault(); setDrag(false)
    const f = e.dataTransfer.files?.[0]
    if (!f || busy) return
    if (!ACCEPT.split(',').some((x) => f.name.toLowerCase().endsWith(x))) return run(async () => { throw new Error(`${f.name} is not a file type the importer reads.`) })
    pickFile(f)
  }
  const ticked = usable.filter((l) => picks[l.id]?.on)
  const namesOk = !own || ticked.every((l) => collName(l.id))
  const setPick = (id, patch) => setPicks((p) => ({ ...p, [id]: { ...p[id], ...patch } }))
  const tickAll = (on) => setPicks((p) => Object.fromEntries(Object.entries(p).map(([id, x]) => [id, { ...x, on }])))
  const setCol = (key, patch) => setSets(sets.map((l) => l.id !== active.id ? l : { ...l, cols: l.cols.map((x) => x.key === key ? { ...x, ...patch, auto: false } : x) }))
  const titled = (l) => l.cols.some((x) => x.to === 'title')
  const untitled = sets.filter((l) => !titled(l))
  const doImport = () => run(async () => {
    // One request saves every row (all or nothing on the server), then the editing view is fetched again
    const r = await ed.act('importEntries', { collectionId, fileName: file.name, rows: rows.map(({ i, row, layer, layerName, orig, auto, sameAs, blank, ...x }) => x) }, { reload: false })
    setStatus('Saved. Updating the map…')
    await ed.reload()
    setDone(r)
  }, `Saving ${entriesWord(rows.length)}…`)
  const undo = () => run(async () => { await ed.act('undoImport', { batch: done.batch }); onClose() }, 'Moving the import to the Trash…')

  const cols = fit(active?.cols || [])
  const detailCount = Math.max(0, ...sets.map((l) => l.cols.filter((x) => x.to === 'detail').length))
  const subGroups = [...new Set(rows.filter((r) => r.group).map((r) => (r.into ? `${r.into} › ${r.group}` : r.group)))]
  const entriesWord = (k) => `${k} ${k === 1 ? 'entry' : 'entries'}`
  return (
    <div role="group" aria-label="Import entries">
      <button type="button" className={d.back} disabled={busy} onClick={onClose}>← {c?.path.join(' › ')}</button>
      <div className={d.paneHead}><h3 className={d.paneTitle}>Import entries <span className={n.note}>into {c?.path.join(' › ')}</span></h3></div>
      <div className={showMap ? d.importGrid : undefined}>
      <div className={d.importCol}>
      {!done && (
        <ol className={s.steps}>
          {[several ? 'File and layers' : 'File', 'Match fields', 'Check and import'].map((t, i) => <li key={t} className={i + 1 < step ? s.stepDone : i + 1 === step ? s.stepOn : ''} aria-current={i + 1 === step ? 'step' : undefined}>{i + 1} · {t}</li>)}
        </ol>
      )}

      {done ? (
        <>
          <div className={s.importDone}>
            <strong>Imported {entriesWord(done.entries)}</strong> into {c?.name}
            {done.newCollections.length > 0 && <>, with {done.newCollections.length} new sub-collection{done.newCollections.length > 1 ? 's' : ''} ({done.newCollections.join(', ')})</>}.
            <span className={n.note} style={{ display: 'block', marginTop: 6 }}>{c?.hidden ? 'They stay hidden until you press Publish on the collection.' : (c?.photoFree ? 'New sub-collections stay hidden until you publish them.' : 'New sub-collections stay hidden until you publish them; entries in an already-published collection show once they have a photo.')}{c?.photoFree ? '' : ' Entries without a photo show “needs a photo” in the Entries list.'}</span>
          </div>
          <div className={s.importBtns}>
            <button type="button" className={n.small} disabled={busy} onClick={() => { if (window.confirm(`Move all ${done.entries} imported entries${done.newCollections.length ? ' and the new sub-collections' : ''} to the Trash?`)) undo() }}>Undo this import</button>
            <button type="button" className={n.btn} onClick={onClose}>Done</button>
          </div>
        </>
      ) : step === 1 ? (
        <>
          <label className={`${s.dropZone} ${drag ? s.dropOn : ''}`}
            onDragOver={(e) => { e.preventDefault(); setDrag(true) }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDrag(false) }}
            onDrop={dropFile}>
            <input type="file" accept={ACCEPT} onChange={(e) => e.target.files[0] && pickFile(e.target.files[0])} disabled={busy} />
            <strong>{file ? file.name : 'Choose a file, or drop it here'}</strong>
            <span className={n.note}>A zipped ArcGIS geodatabase or shapefile, KML/KMZ, GeoPackage, GeoJSON, or a CSV with latitude and longitude columns. The file is read here in your browser; only the entries you import are saved.</span>
          </label>
          {opened && several && (
            <>
              <div className={d.layerHead}><strong>Which layers?</strong>
                <button type="button" className={n.link} disabled={busy} onClick={() => tickAll(true)}>Select all {usable.length} with locations</button>
                <button type="button" className={n.link} disabled={busy || !ticked.length} onClick={() => tickAll(false)}>Clear</button>
              </div>
              <div className={d.layerTable} role="group" aria-label="Layers in the file">
                <div className={`${d.layerRow} ${d.layerCols}`}><span>Layer in the file</span>{own && <span>Goes into a collection named</span>}</div>
                {opened.layers.map((l) => {
                  const ok = !!l.kind && l.count > 0, on = !!picks[l.id]?.on
                  return (
                    <div key={l.id} className={`${d.layerRow} ${ok ? '' : d.layerOff}`}>
                      <label className={s.layerPick}>
                        <input type="checkbox" disabled={!ok || busy} checked={on} onChange={(e) => setPick(l.id, { on: e.target.checked })} />
                        <span>{l.name} <span className={n.note}>{countOf(l)}</span></span>
                      </label>
                      {own && (ok
                        ? <input className={n.input} aria-label={`Collection name for ${l.name}`} maxLength={120} disabled={!on || busy} value={picks[l.id]?.name || ''} onChange={(e) => setPick(l.id, { name: e.target.value })} />
                        : <span className={n.note}>can’t be imported: no locations</span>)}
                    </div>
                  )
                })}
              </div>
              <div className={n.field} role="radiogroup" aria-label="Where the layers go"><strong>Where do they go?</strong>
                <label className={s.layerPick}><input type="radio" name="ea-import-mode" disabled={!canNest || busy} checked={own} onChange={() => setMode('own')} />
                  <span>Each layer becomes its own collection inside <b>{c?.name}</b>{!canNest && <span className={n.note}> (not here: collections nest at most 3 levels deep)</span>}</span></label>
                <label className={s.layerPick}><input type="radio" name="ea-import-mode" disabled={busy} checked={!own} onChange={() => setMode('direct')} />
                  <span>Put all the entries straight into <b>{c?.name}</b></span></label>
              </div>
              {own && ticked.length > 0 && !namesOk && <div className={n.err}>Give every ticked layer a collection name.</div>}
              <div className={s.importBtns}><span />
                <button type="button" className={n.btn} disabled={busy || !ticked.length || !namesOk} onClick={() => run(() => readLayers(opened, ticked), 'Reading the layers…')}>
                  {busy ? 'Reading…' : ticked.length ? `Next: match fields for ${ticked.length} layer${ticked.length > 1 ? 's' : ''}` : 'Tick at least one layer'}</button>
              </div>
            </>
          )}
        </>
      ) : step === 2 ? (
        <>
          <div className={s.fileLine}><span><strong>{file.name}</strong>{several ? ` › ${sets.length} layer${sets.length > 1 ? 's' : ''}` : ''}</span>
            <button type="button" className={n.link} onClick={() => setStep(1)}>{several ? 'Choose layers' : 'Choose another'}</button></div>
          {sets.length > 1 && (
            <div className={d.layerTabs} role="tablist" aria-label="Layers to match">
              {sets.map((l) => (
                <button key={l.id} type="button" role="tab" aria-selected={l.id === active.id} className={`${d.layerTab} ${l.id === active.id ? d.layerTabOn : ''}`} onClick={() => setActiveId(l.id)}>
                  <span className={d.layerTabName}>{own ? collName(l.id) : l.name}</span>
                  <span className={titled(l) ? d.layerTabOk : d.layerTabWarn}>{titled(l) ? '✓ ' : '● '}{l.features.length} {l.features.length === 1 ? l.kind.replace(/s$/, '') : l.kind} · {titled(l) ? 'fields matched' : 'needs a title'}</span>
                </button>
              ))}
            </div>
          )}
          <div><strong>{own ? collName(active.id) : active.name}</strong> <span className={n.note}>{own ? `${active.name} · ` : ''}{active.features.length} {active.features.length === 1 ? active.kind.replace(/s$/, '') : active.kind} · {cols.length} columns{active.kind !== 'points' ? ' · each placed at the middle of its shape' : ''}</span></div>
          <div className={n.note}>Where each column goes. We matched the obvious ones; check them. A <b>Detail line</b> shows under “Details” in the popup, with the label you give it.</div>
          <div className={s.mapTable}>
            <div className={s.mapHead}><span>Column</span><span>First value</span><span>Goes to</span></div>
            {cols.map((x) => (
              <div key={x.key} className={s.mapRow}>
                <span className={s.colKey} title={x.key}>{x.key}</span>
                <span className={s.colSample} title={x.sample}>{x.empty ? <i>empty in all {active.features.length}</i> : x.sample}</span>
                <span className={s.colTo}>
                  <select className={n.input} aria-label={`Where ${x.key} goes`} value={x.to} onChange={(e) => setCol(x.key, { to: e.target.value })}>
                    {TO.filter(([k]) => k !== 'group' || canGroup).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
                  </select>
                  {x.to === 'detail' && <input className={n.input} aria-label={`Label for ${x.key}`} maxLength={60} value={x.label} onChange={(e) => setCol(x.key, { label: e.target.value })} />}
                  {x.auto && <span className={s.autoNote}>matched by name</span>}
                </span>
              </div>
            ))}
          </div>
          <label className={s.layerPick}><input type="checkbox" checked={tidyText} onChange={(e) => setTidyText(e.target.checked)} /> Tidy text: trim stray spaces, and write sub-collection names like “Tidal marsh restoration”</label>
          {!titled(active) && <div className={n.err}>{sets.length > 1 ? 'This layer has no column matched as the title. ' : ''}Pick the column that holds each entry’s title.</div>}
          <div className={s.importBtns}>
            <button type="button" className={n.small} onClick={() => setStep(1)}>Back</button>
            <span className={d.rowBtns}>
              {sets.length > 1 && untitled.length > 0 && <span className={n.note}>{untitled.length} of {sets.length} layers still need{untitled.length === 1 ? 's' : ''} a title</span>}
              <button type="button" className={n.btn} disabled={untitled.length > 0 || !rows.length} onClick={() => setStep(3)}>{untitled.length ? 'Next: check the entries' : `Next: check ${entriesWord(rows.length)}`}</button>
            </span>
          </div>
        </>
      ) : (
        <>
          <div className={s.checkBox}>
            <strong>What happens</strong>
            <span>✓ {rows.length} new {rows.length === 1 ? 'entry' : 'entries'}{sets.length > 1 ? ` from ${sets.length} layers` : ''}{detailCount ? `, each with up to ${detailCount} detail line${detailCount > 1 ? 's' : ''}` : ''}</span>
            {own && <span>✓ One collection per layer inside <b>{c.name}</b>. Any that don’t exist yet are made, hidden.</span>}
            {subGroups.length > 0 && <span>✓ Sorted into {subGroups.length} sub-collection{subGroups.length > 1 ? 's' : ''}{own ? '' : <> inside <b>{c.name}</b></>}: {subGroups.map((g) => `${g} (${rows.filter((r) => (r.into ? `${r.into} › ${r.group}` : r.group) === g).length})`).join(', ')}. Any that don’t exist yet are made, hidden.</span>}
            <span>✓ {c.hidden ? 'Everything stays hidden until you press Publish' : 'New sub-collections stay hidden until you publish them'}</span>
            <span>✓ Undo moves the whole import{sets.length > 1 ? `, all ${sets.length} layers,` : ''} to the Trash in one step</span>
          </div>
          {own && (
            <div className={d.layerTable}>
              <div className={`${d.sumRow} ${d.layerCols}`}><span>Collection</span><span>From layer</span><span>Entries</span></div>
              {sets.map((l) => <div key={l.id} className={d.sumRow}><strong>{collName(l.id)}</strong><span className={n.note}>{l.name}</span><span>{rows.filter((r) => r.layer === l.id).length}</span></div>)}
            </div>
          )}
          {blankRows.length > 0 && (
            <div className={s.warnBox}>
              <span><b>{blankRows.length === 1 ? 'One row has' : `${blankRows.length} rows have`} no title in the file.</b> Type a title for each, or leave the row out:</span>
              {blankRows.map((r) => (
                <div key={r.i} className={d.needTitle}>
                  <span className={d.needTitleAbout}>{sets.length > 1 ? `${r.layerName} ` : ''}row {r.row}{[r.group, ...r.details.map((x) => `${x.label}: ${x.value}`)].filter(Boolean).length ? ` · ${[r.group, ...r.details.map((x) => `${x.label}: ${x.value}`)].filter(Boolean).join(' · ')}` : ''}</span>
                  <span className={d.needTitleRow}>
                    <input className={n.input} aria-label={`Title for ${r.layerName} row ${r.row}`} placeholder="Title" maxLength={120} value={renames[r.i] ?? ''} onChange={(e) => setRenames((x) => ({ ...x, [r.i]: e.target.value }))} />
                    <button type="button" className={n.small} onClick={() => setLeftOut((x) => ({ ...x, [r.i]: `${sets.length > 1 ? `${r.layerName} ` : ''}row ${r.row}` }))}>Leave out</button>
                  </span>
                </div>
              ))}
            </div>
          )}
          {Object.keys(leftOut).length > 0 && <div className={n.note}>Left out by you: {Object.values(leftOut).join(', ')}. <button type="button" className={n.link} onClick={() => setLeftOut({})}>Put back</button></div>}
          {dupes.map((g) => {
            const far = Math.round(meters(g[0], g[1]))
            return (
              <div key={g[0].i} className={s.warnBox}>
                <span><b>Same name {g.length === 2 ? 'twice' : `${g.length} times`}: “{g[0].orig}”.</b> {g.length === 2 ? `Two points ${far < 1000 ? `${far} m` : `${(far / 1000).toFixed(1)} km`} apart` : 'Several points'}{g.every((r) => r.group) ? ` (${g.map((r) => r.group.toLowerCase()).join(', ')})` : ''}. Each gets a number so they stay apart. Leave them, or edit any title:</span>
                {g.map((r, k) => (
                  <input key={r.i} className={n.input} aria-label={`Title for ${r.orig}, number ${k + 1}${r.group ? ` (${r.group})` : ''}`} maxLength={120} value={renames[r.i] ?? r.auto}
                    onChange={(e) => setRenames((x) => ({ ...x, [r.i]: e.target.value }))}
                    onBlur={(e) => { if (!e.target.value.trim()) setRenames(({ [r.i]: _gone, ...x }) => x) }} />))}
              </div>
            )
          })}
          {skipped.length > 0 && <div className={s.warnBox}>{skipped.length} row{skipped.length > 1 ? 's' : ''} won’t be imported: {skipped.slice(0, 6).map((x) => `${sets.length > 1 ? `${x.layer} ` : ''}row ${x.row} (${x.why})`).join(', ')}{skipped.length > 6 ? '…' : ''}.</div>}
          {!own && (
            <div className={s.checkList}>
              {rows.slice(0, 8).map((r, i) => <div key={i}><span>{r.title}</span>{r.group && <span className={s.groupChip}>{r.group}</span>}</div>)}
              {rows.length > 8 && <div className={n.note}>…and {rows.length - 8} more</div>}
            </div>
          )}
          <div className={n.note}>{c.photoFree ? 'This collection shows entries without a photo, so visitors see these once the collection they land in is published.' : 'Entries need a photo before visitors see them; until then they show “needs a photo” in the Entries list. To show them without photos, change “Entries without a photo” in this collection’s settings.'}</div>
          <div className={s.importBtns}>
            <button type="button" className={n.small} disabled={busy} onClick={() => setStep(2)}>Back</button>
            <span className={d.rowBtns}>{untitledRows.length > 0 && <span className={n.note}>{untitledRows.length === 1 ? '1 row still needs' : `${untitledRows.length} rows still need`} a title</span>}
              <button type="button" className={n.btn} disabled={busy || untitledRows.length > 0 || !rows.length} onClick={doImport}>{busy ? 'Importing…' : `Import ${entriesWord(rows.length)}`}</button></span>
          </div>
        </>
      )}
      {busy && (
        <div ref={showBusy} className={s.importBusy} role="status" aria-live="polite">
          <Spinner size={16} className={s.importSpin} />
          <span className={s.importBusyText}>
            {prog ? (prog.done < prog.total ? `Reading layer ${prog.done + 1} of ${prog.total}: ${prog.name}…` : 'Matching the fields…') : (status || 'Working…')}
            {prog && <progress className={s.importBar} max={prog.total} value={prog.done} aria-label={`${prog.done} of ${prog.total} layers read`} />}
          </span>
        </div>
      )}
      {err && <div className={n.err} role="alert">{err}</div>}
      </div>
      {showMap && (
        <div className={d.previewWrap}>
          <div ref={boxRef} className={d.previewMap} role="img" aria-label="Preview of the points in the file" />
          <div className={d.pickerHint} style={{ marginTop: 6 }}>Preview of the {seen.length} point{seen.length === 1 ? '' : 's'} {step === 2 && sets.length > 1 ? 'in this layer' : sets.length > 1 ? 'to import' : 'in the file'}{shown.some((r) => r.warn) ? '; orange rings shared a name and are numbered' : ''}.</div>
        </div>
      )}
      </div>
    </div>
  )
}
