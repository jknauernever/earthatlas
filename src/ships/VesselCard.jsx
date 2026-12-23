/**
 * The ship card that hangs under the Ships pill: identity over time,
 * ownership, characteristics and unmerged possible matches. Every value
 * carries its evidence class (AIS / Registry / Model) and a link to the exact
 * raw source record (EarthAtlas inline-provenance rule).
 */
import { INCIDENT_TYPE } from './incidentTypes.js'
import { useEffect, useMemo, useState } from 'react'
import { publicLicense } from './publicLicense.js'
import { ViewIn } from './viewIn.jsx'
import styles from './ShipsApp.module.css'
import pick from './ShipPicker.module.css'
import Chevron from './Chevron.jsx'
import ShipEmissions from './ShipEmissions.jsx'
import LivePosition from './LivePosition.jsx'
import { Loading, LoadingInline } from '../components/panel'
import { CERULEAN_APP, matchWords, slickUrl, sourceUrl, slicksForPeriods } from '../../lib/ships/cerulean.js'
import { pickDisplayName } from '../../lib/ships/displayName.js'

// How each evidence class is labelled, so "AIS reported this" never reads as "a registry confirms this".
export const EVIDENCE = {
  ais_self_reported: { label: 'Ship-reported', cls: 'evAis', title: 'What the ship itself broadcast over AIS (self-reported, unverified)' },
  ais_published: { label: 'Ship-reported', cls: 'evAis', title: 'What the ship broadcast over AIS, as published by NOAA MarineCadastre. The Coast Guard corrects some missing or clearly wrong values, and NOAA doesn\'t mark which' },
  verified_report: { label: 'Verified report', cls: 'evReg', title: 'Reported by the ship’s company to a public authority under a legal duty, checked by an accredited verifier and published by that authority (EU MRV). Not a registry fact and not a model' },
  registry: { label: 'Registry', cls: 'evReg', title: 'An official record: a vessel registry (directly, or as processed by Global Fishing Watch) or a flag Administration’s notification to IMO' },
  inferred: { label: 'Estimate', cls: 'evInf', title: 'Estimated by Global Fishing Watch with a computer model (mostly from how the vessel moves). Not reported by the ship or a registry' },
  derived_identity: { label: 'Matched', cls: 'evInf', title: 'Identity match made by a third party' },
  community_curated: { label: 'Community', cls: 'evCom', title: 'Openly edited, community-curated (Wikidata or Wikimedia Commons), not an official registry' },
  unverified: { label: 'Unverified', cls: 'evInf', title: 'Unverified third-party information' },
  self_declared: { label: 'Declared', cls: 'evInf', title: 'Declared to a public authority by the ship’s operator. The authority does not verify it' },
  operator_published: { label: 'Operator', cls: 'evInf', title: 'What the boat\'s own operator says on its website. Not a registry or AIS record, and not independently checked' },
}

const IDENTITY_ROWS = [
  ['name', 'Name'], ['imo', 'IMO number'], ['mmsi', 'MMSI'], ['callsign', 'Call sign'], ['flag', 'Flag'],
]
const ROLE_ROWS = [
  ['registry_owner', 'Owner (as listed by a registry)'], ['owner', 'Owner'], ['registered_owner', 'Registered owner'],
  ['beneficial_owner', 'Beneficial owner'], ['operator', 'Operator'], ['ship_manager', 'Ship manager'],
  ['technical_manager', 'Technical manager'], ['commercial_manager', 'Commercial manager'],
  ['ism_manager', 'ISM manager'], ['bareboat_charterer', 'Bareboat charterer'],
]
const CHAR_ROWS = [['vessel_type', 'What each source calls it'], ['vessel_class', 'Ship class'], ['length_m', 'Length'], ['width_m', 'Width'],
  ['draft_m', 'Draft'], ['tonnage_gt', 'Gross tonnage'], ['max_capacity', 'Capacity (people)'], ['builder', 'Builder'],
  ['year_built', 'Year built'], ['hull_material', 'Hull'], ['propulsion', 'Engines'], ['speed_kn', 'Cruising speed'],
  ['service_entry', 'Entered service'], ['service_retirement', 'Retired'], ['port_of_registry', 'Port of registry'],
  ['gear_type', 'Fishing gear'], ['transceiver', 'AIS transponder'], ['authorization', 'Public authorizations']]
// GFW's documented fishing-gear vocabulary (docs/GFW_VESSELS_API.md reference data).
// For non-fishing ships GFW's gear field just repeats the ship class ("cargo"), so the
// Overview shows gear only when it is a real gear; History keeps every raw value.
const FISHING_GEARS = new Set(['TUNA_PURSE_SEINES', 'DRIFTNETS', 'TROLLERS', 'SET_LONGLINES', 'PURSE_SEINES', 'POTS_AND_TRAPS',
  'OTHER_FISHING', 'DREDGE_FISHING', 'SET_GILLNETS', 'FIXED_GEAR', 'TRAWLERS', 'FISHING', 'SEINERS', 'OTHER_PURSE_SEINES',
  'OTHER_SEINES', 'SQUID_JIGGER', 'POLE_AND_LINE', 'DRIFTING_LONGLINES'])
// Short name for each source's inline link.
const SRC_LABEL = { 'gfw-vessel-identity': 'GFW', 'marinecadastre-ais': 'NOAA', wikidata: 'Wikidata', 'wikimedia-commons': 'Commons' }
// An operator's own website (lib/ships/operatorSite.js) is credited by the operator's name.
const srcLabel = (id, sourcesById) => SRC_LABEL[id] || (String(id).startsWith('operator-site-') && sourcesById[id]?.attribution_text) || 'source'
// How a Wikidata item was tied to this ship (lib/ships/resolve.js v1.3). Name-only is the weakest.
// Match score wording (lib/ships/matchScore.js reasons): "(same call sign, dates fit inside the other record’s; but different flags)".
const matchWhy = (m) => {
  const pro = (m.reasons || []).filter((r) => r.for).map((r) => r.text), con = (m.reasons || []).filter((r) => !r.for).map((r) => r.text)
  return pro.length || con.length ? ` (${[pro.join(', '), con.length ? `${pro.length ? 'but ' : ''}${con.join(', ')}` : ''].filter(Boolean).join('; ')})` : ''
}
// How often this kind of call held up when checked by hand: "7 of 8 checked like this were." (plain words, no bare percentages).
const checkedNote = (m) => (m.checked?.checked ? ` ${m.checked.right} of ${m.checked.checked} pairs like this checked by hand were ${m.band === 'separate' ? 'two ships' : 'the same ship'}.` : '')

const LINK_NOTE = {
  IMO_AIS_NAME: { text: 'matched by name', title: 'Wikidata entry tied to this ship by its IMO number (as broadcast over AIS) plus a matching name only. A weaker match than a registry IMO, MMSI or call sign.' },
  IMO_AIS_CALLSIGN: { text: null, title: 'Tied by IMO number (as broadcast over AIS) and call sign' },
  IMO_AIS_MMSI: { text: null, title: 'Tied by IMO number (as broadcast over AIS) and MMSI' },
  IMO_EXACT: { text: null, title: 'Tied by an IMO number that a vessel registry confirms' },
}

const day = (iso) => (iso ? String(iso).slice(0, 10) : null)
function fmtValue(attr, v) {
  // Registries and operators that publish feet keep their own unit ("40.00 ft"); bare numbers are meters.
  if (attr === 'length_m' || attr === 'width_m' || attr === 'draft_m') return /\s(m|ft)$/.test(String(v)) ? v : `${v} m`
  if (attr === 'transceiver') return v === 'A' ? 'Class A (commercial ships)' : v === 'B' ? 'Class B (small craft)' : v
  // A registry value can carry its measurement note after the number (PSIX: '29447 (Convention (Subpart B), "Long Ton")').
  if (attr === 'tonnage_gt') { const n = parseFloat(String(v)); return Number.isFinite(n) ? `${n.toLocaleString()} GT` : v }
  if (attr === 'max_capacity') return Number(v).toLocaleString()
  if (attr === 'speed_kn') return `${v} knots`
  // Wikidata values carry their item id, e.g. "Holland America Line (Q1624735)": show the name.
  v = String(v).replace(/ \(Q\d+\)$/, '')
  // MarineCadastre types arrive as "37 · Pleasure craft / sailing": show the group, keep the code.
  const coded = attr === 'vessel_type' && /^(\d+) · (.+)$/.exec(String(v))
  if (coded) return `${coded[2]} (AIS code ${coded[1]})`
  if (attr === 'vessel_type' || attr === 'gear_type') return v.replaceAll('_', ' ').toLowerCase()
  return v
}
function fmtPeriod(a) {
  if (a.period_kind === 'unknown') return 'dates unknown'
  // Year-granular sources (GFW classifications) are shown as years, never as invented days.
  if (a.detail?.granularity === 'year') {
    const f = a.from && String(a.from).slice(0, 4), t = a.to && String(a.to).slice(0, 4)
    return f === t ? `in ${f}` : `${f || '?'}–${t || '?'}`
  }
  const f = day(a.from), t = day(a.to)
  const verb = a.period_kind === 'observed' ? 'seen ' : ''
  if (f && t) return f === t ? `${verb}${f}` : `${verb}${f} → ${t}`
  if (f) return `${a.period_kind === 'observed' ? 'seen from' : 'from'} ${f}`
  return `until ${t}`
}
function sourceTitle(a, sourcesById) {
  const src = sourcesById[a.source_id]
  const regs = a.detail?.registries?.length ? ` · registries: ${a.detail.registries.join(', ')}` : ''
  const basis = a.detail?.period_basis ? ` · dates = ${a.detail.period_basis}` : ''
  return `${src?.name || a.source_id}${regs}${basis}${publicLicense(src) ? ` · ${publicLicense(src)}` : ''} — click for the raw source record`
}

/** Collapse identical claims (same value, evidence and dates) that several sub-records repeat. */
function rowsFor(assertions, attr) {
  const seen = new Map()
  for (const a of assertions.filter((x) => x.attribute === attr)) {
    const k = [a.value_norm, a.evidence_class, day(a.from), day(a.to), a.period_kind].join('|')
    if (!seen.has(k)) seen.set(k, a)
  }
  return [...seen.values()].sort((x, y) => String(x.from || '').localeCompare(String(y.from || '')))
}

/**
 * One row per VALUE, not per source: claims that say the same thing (same displayed value)
 * in overlapping or nearby periods merge into one row listing every source that says it.
 * The same value in separate eras (a name dropped and later reused) stays separate.
 */
const MERGE_GAP_MS = 60 * 864e5
// Names are one name when they match ignoring spaces and punctuation (the identity rule, lib/ships/normalize.js normName):
// PALANCA RIO (ship-reported) and PALANCARIO (registry) are one row (Josh 2026-10-09).
const nameKey = (raw) => String(raw ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '')
const dispKey = (attr, a) => attr === 'name' ? nameKey(a.value_raw)
  : String(fmtValue(attr, a.value_raw)).toLowerCase().replace(/\.0( m)?$/, '$1')
// Of spellings of one name, show the most readable: the one with the most word breaks (PALANCA RIO over PALANCARIO; Josh
// 2026-10-09). Same rule on the server: lib/ships/queries.js READABLE_NAME_ORDER. Ties keep the given order.
const breaks = (raw) => (String(raw ?? '').match(/[\s\-\/.]/g) || []).length
const mostReadable = (list) => list.reduce((best, a) => (breaks(a.value_raw) > breaks(best.value_raw) ? a : best), list[0])
function mergedRows(assertions, attr, keep = () => true) {
  const byVal = new Map()
  for (const a of rowsFor(assertions, attr)) {
    if (!keep(a)) continue
    const k = dispKey(attr, a)
    if (!byVal.has(k)) byVal.set(k, [])
    byVal.get(k).push(a)
  }
  const t = (v) => (v ? Date.parse(v) : null)
  const out = []
  for (const list of byVal.values()) {
    const dated = list.filter((a) => a.period_kind !== 'unknown').sort((x, y) => String(x.from || '').localeCompare(String(y.from || '')))
    const undated = list.filter((a) => a.period_kind === 'unknown')
    const clusters = []
    for (const a of dated) {
      const c = clusters[clusters.length - 1]
      const aFrom = t(a.from), cTo = c && c.to ? t(c.to) : null
      if (c && (aFrom == null || cTo == null || aFrom <= cTo + MERGE_GAP_MS)) {
        c.members.push(a)
        if (a.from && (!c.from || a.from < c.from)) c.from = a.from
        if (!a.to || !c.to) c.to = a.to && c.to ? c.to : (c.to && a.to ? c.to : c.to || a.to)
        else if (a.to > c.to) c.to = a.to
      } else clusters.push({ members: [a], from: a.from, to: a.to })
    }
    // Undated claims of the same value join the first era (they can't be placed in time).
    if (undated.length) { if (clusters.length) clusters[0].members.push(...undated); else clusters.push({ members: undated, from: null, to: null }) }
    for (const c of clusters) {
      const d = c.members.filter((a) => a.period_kind !== 'unknown')
      c.period = !d.length ? { period_kind: 'unknown' } : {
        period_kind: d.some((a) => a.period_kind === 'observed') ? 'observed' : 'validity', from: c.from, to: c.to,
        detail: d.every((a) => a.detail?.granularity === 'year') ? { granularity: 'year' } : {},
      }
      c.value = attr === 'name' ? mostReadable(c.members) : c.members[0]
      // one badge + link per source/evidence pair
      const seen = new Map()
      for (const a of c.members) { const k = `${a.evidence_class}|${a.source_id}`; if (!seen.has(k) || String(a.to || '9999') > String(seen.get(k).to || '9999')) seen.set(k, a) }
      c.sources = [...seen.values()]
      out.push(c)
    }
  }
  return out.sort((x, y) => String(x.from || '').localeCompare(String(y.from || '')))
}

export function Ev({ c }) {
  const e = EVIDENCE[c] || EVIDENCE.unverified
  return <span className={`${styles.ev} ${styles[e.cls]}`} title={e.title}>{e.label}</span>
}

// Tab and fold are controlled by the page when it passes them (so the URL can carry them).
// extraTabs: a site's own tabs for this ship, [{ id, label, content }] (/whalewatch: Trips), shown after Overview.
// One lookup shared by every card opened within 15 s (cheap, and a burst of card opens costs one request).
let versionCache = null
function cardVersion() {
  if (versionCache && Date.now() - versionCache.at < 15_000) return versionCache.p
  const p = fetch('/api/ships?op=cardVersion', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((j) => j?.v || null).catch(() => null)
  versionCache = { at: Date.now(), p }
  return p
}

export default function VesselCard({ vesselId, onClose, onSelectVessel, onLoaded, onShowPlace, onShowSlick, getMap, tab: tabProp, onTab, folded: foldedProp, onFold, tracksControl, extraTabs = [] }) {
  const [vessel, setVessel] = useState(null)
  const [foldedOwn, setFoldedOwn] = useState(false) // header only, so the map underneath shows
  const [tabOwn, setTabOwn] = useState('overview')  // overview (what the ship is) · history (identity over time) · matches
  const folded = foldedProp ?? foldedOwn
  const setFolded = (f) => { const v = typeof f === 'function' ? f(folded) : f; onFold ? onFold(v) : setFoldedOwn(v) }
  const tabWanted = tabProp ?? tabOwn
  const setTab = (t) => (onTab ? onTab(t) : setTabOwn(t))
  const [error, setError] = useState(null)

  // rev > 0: re-read in place (no "Loading…" flash) after Commons added claims, e.g. the ship's type.
  const [rev, setRev] = useState(0)
  useEffect(() => { setRev(0) }, [vesselId])
  useEffect(() => {
    const ctl = new AbortController()
    if (!rev) { setVessel(null); setError(null) }
    // The card data's version (api/ships.js op=cardVersion): changes when boats are added or edited through the intake page,
    // so the card skips a cached copy made before that. If the lookup fails, the card loads as before.
    cardVersion().then((k) => fetch(`/api/ships?op=vessel&id=${encodeURIComponent(vesselId)}${k ? `&k=${k}` : ''}`, { signal: ctl.signal }))
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status === 404 ? 'Vessel not found' : `Load failed (${r.status})`))))
      .then((v) => { setVessel(v); onLoaded?.(v) })
      .catch((e) => { if (e.name !== 'AbortError') setError(e.message) })
    return () => ctl.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vesselId, rev])

  const sourcesById = useMemo(() => Object.fromEntries((vessel?.sources || []).map((s) => [s.id, s])), [vessel])
  // Wikimedia Commons photos (Wikidata P18 or the ship's Commons IMO category), licence-checked at import.
  const images = useMemo(() => orderImages(vessel?.assertions || []), [vessel])
  const current = useMemo(() => currentIdentity(vessel), [vessel])
  const slicks = useOilSlicks(vessel)

  // Both directions: another vessel's record may match this one, or this one's record may match another.
  // (`tab` falls back to Overview when this ship has no Matches tab.)
  const candidates = vessel
    ? [...vessel.links.filter((l) => l.status === 'candidate'), ...vessel.outgoing]
        .filter((c) => c.other_vessel && c.other_vessel !== vessel.vessel.id)
        .filter((c, i, all) => all.findIndex((x) => x.other_vessel === c.other_vessel && x.method === c.method) === i)
    : []
  // Candidates still open ("may be the same ship"); ones judged two different ships, or on an MMSI shared by many records
  // (lib/ships/matchRules.js shared_mmsi), are only listed on Matches.
  const openCands = candidates.filter((c) => !['two_ships', 'shared_mmsi'].includes(c.evidence?.verdict))
  const sharedCands = candidates.filter((c) => c.evidence?.verdict === 'shared_mmsi')
  // The banner speaks only of records that may still be this ship (the score's "probably a different ship" ones are on Matches).
  const maybeCands = openCands.filter((c) => c.evidence?.match?.band !== 'separate')
  // Ports of call come from GFW's port-visit events, so only ships with a GFW identity get the tab.
  const hasGfw = !!vessel?.assertions.some((a) => a.source_id === 'gfw-vessel-identity' && a.evidence_class === 'ais_self_reported')
  const tab = (tabWanted === 'matches' && !candidates.length) || (tabWanted === 'ports' && !hasGfw)
    || (tabWanted === 'slicks' && !slicks?.likely.length) ? 'overview' : tabWanted

  const Src = ({ a }) => {
    const note = a.source_id === 'wikidata' ? LINK_NOTE[a.link_method] : null
    return (<>
      <a className={`${styles.sourceLink} ${styles.srcLink}`} href={`/ships/source/${a.last_source_record_id}`} target="_blank" rel="noopener noreferrer"
        title={`${sourceTitle(a, sourcesById)}${note ? ` · ${note.title}` : ''}`}>{srcLabel(a.source_id, sourcesById)}</a>
      {note?.text && <span className={styles.weakMatch} title={note.title}>{note.text}</span>}
    </>)
  }

  // Overview: the latest value each source gives, one line per source (no timelines).
  const latestPerSource = (attr) => {
    const byEv = new Map()
    for (const a of rowsFor(vessel.assertions, attr)) {
      if (attr === 'gear_type' && !FISHING_GEARS.has(String(a.value_norm).toUpperCase())) continue
      const k = `${a.evidence_class}|${a.source_id}`
      const cur = byEv.get(k)
      // Commons files a ship under several type categories: show the most specific (names a sub-type, not "… of <place>").
      const specific = (x) => (x.detail?.type_class ? 2 : 0) + (/ of /.test(x.value_raw || '') ? 0 : 1)
      // An operator's website: what it says about this boat beats how it describes its business (lib/ships/operatorSite.js).
      const boatWords = (x) => x.detail?.stated === 'boat'
      if (!cur || String(a.to || '9999') > String(cur.to || '9999')
        || (a.source_id === 'wikimedia-commons' && specific(a) > specific(cur))
        || (String(a.to || '9999') === String(cur.to || '9999') && boatWords(a) && !boatWords(cur))) byEv.set(k, a)
    }
    const order = ['ais_published', 'ais_self_reported', 'registry', 'community_curated', 'operator_published', 'inferred', 'derived_identity', 'unverified']
    return [...byEv.values()].sort((x, y) => order.indexOf(x.evidence_class) - order.indexOf(y.evidence_class))
  }
  // Each evidence type once, then every source that says it: "AIS  GFW, NOAA".
  const Sources = ({ list, withDates }) => {
    const order = ['ais_published', 'ais_self_reported', 'registry', 'community_curated', 'operator_published', 'inferred', 'derived_identity', 'unverified']
    const byEv = new Map()
    for (const a of list) {
      const k = EVIDENCE[a.evidence_class]?.label || a.evidence_class
      if (!byEv.has(k)) byEv.set(k, [])
      if (!byEv.get(k).some((x) => x.source_id === a.source_id)) byEv.get(k).push(a)
    }
    const groups = [...byEv.values()].sort((x, y) => order.indexOf(x[0].evidence_class) - order.indexOf(y[0].evidence_class))
    return (
      <span className={styles.srcList}>
        {groups.map((g) => (
          // Badge and source say the same word (Wikidata): the badge itself is the link.
          g.length === 1 && EVIDENCE[g[0].evidence_class]?.label === SRC_LABEL[g[0].source_id]
            ? <a key={g[0].id} className={styles.srcPair} href={`/ships/source/${g[0].last_source_record_id}`} target="_blank" rel="noopener noreferrer"
                title={sourceTitle(g[0], sourcesById)}><Ev c={g[0].evidence_class} />{LINK_NOTE[g[0].link_method]?.text && <span className={styles.weakMatch} title={LINK_NOTE[g[0].link_method].title}>{LINK_NOTE[g[0].link_method].text}</span>}</a>
            : <span key={g[0].id} className={styles.srcPair}>
            <Ev c={g[0].evidence_class} />
            <span>{g.map((a, i) => <span key={a.id} title={withDates ? `${srcLabel(a.source_id, sourcesById)}: ${fmtPeriod(a)}` : undefined}>{i > 0 && ', '}<Src a={a} /></span>)}</span>
          </span>
        ))}
      </span>
    )
  }
  // Overview: sources giving the same value share one line.
  const sameValue = (attr, list) => {
    const m = new Map()
    for (const a of list) { const k = dispKey(attr, a); if (!m.has(k)) m.set(k, []); m.get(k).push(a) }
    return [...m.values()]
  }
  const renderOverview = (rows, title) => {
    const present = rows.filter(([attr]) => latestPerSource(attr).length)
    if (!present.length) return null
    return (
      <div className={styles.section}>
        {title && <div className={styles.sectionHead}>{title}</div>}
        {present.map(([attr, label]) => (
          <div key={attr} className={styles.attrBlock}>
            <div className={styles.attrLabel}>{label}</div>
            {sameValue(attr, latestPerSource(attr)).map((g) => (
              <div key={g[0].id} className={styles.valRowShort}>
                <span className={styles.val}>{fmtValue(attr, g[0].value_raw)}</span>
                <Sources list={g} />
              </div>
            ))}
          </div>
        ))}
      </div>
    )
  }

  const renderSection = (rows, title) => {
    const present = rows.filter(([attr]) => mergedRows(vessel.assertions, attr, (a) => attr !== 'gear_type' || FISHING_GEARS.has(String(a.value_norm).toUpperCase())).length)
    if (!present.length) return null
    return (
      <div className={styles.section}>
        <div className={styles.sectionHead}>{title}</div>
        {present.map(([attr, label]) => (
          <div key={attr} className={styles.attrBlock}>
            <div className={styles.attrLabel}>{label}</div>
            {mergedRows(vessel.assertions, attr, (a) => attr !== 'gear_type' || FISHING_GEARS.has(String(a.value_norm).toUpperCase())).map((g) => (
              <div key={g.value.id} className={styles.histRow}>
                <div className={styles.val}>{fmtValue(attr, g.value.value_raw)}{attr === 'imo' && g.value.detail?.checksum_ok === false ? <span className={styles.warn} title="Fails the IMO check digit — likely a typo in the source"> ⚠︎</span> : null}</div>
                <div className={styles.histMeta}>
                  <span className={styles.period}>{fmtPeriod(g.period)}</span>
                  <Sources list={g.sources} withDates />
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
    )
  }

  return (
    <div className={`${pick.card} ${folded ? pick.cardFolded : ''}`} role="dialog" aria-label="Ship card">
      <button type="button" className={pick.fold} onClick={() => setFolded((f) => !f)}
        aria-label={folded ? 'Unfold ship card' : 'Fold ship card'} title={folded ? 'Show the whole card' : 'Fold the card to its name'}><Chevron up={!folded} size={16} /></button>
      <button type="button" className={pick.close} onClick={onClose} aria-label="Close ship card">×</button>
      {error && <div className={styles.errorNote}>{error}</div>}
      {!vessel && !error && <Loading kind="quick" className={styles.loadingNote} />}
      {vessel && (
        <>
          <div className={styles.vesselHead}>
            <div className={styles.vesselName}>{current.name?.value_raw || 'Unnamed vessel'}</div>
            <div className={styles.vesselSub}>
              {current.imo && <>IMO {current.imo.value_raw} · </>}{current.flag && <>{current.flag.value_raw} · </>}
              {current.mmsi && <>MMSI {current.mmsi.value_raw}</>}
            </div>
            {(() => {
              // Owner and operator right under the name (Josh 2026-09-30): the newest claim, preferring a registry's word.
              const pickRole = (attrs) => {
                const all = attrs.flatMap((attr) => latestPerSource(attr))
                const rank = (a) => (a.evidence_class === 'registry' ? 0 : a.evidence_class === 'derived_identity' ? 1 : 2)
                return all.sort((x, y) => rank(x) - rank(y) || String(y.to || '9999').localeCompare(String(x.to || '9999')))[0] || null
              }
              const owner = pickRole(['registered_owner', 'owner', 'registry_owner', 'beneficial_owner'])
              const operator = pickRole(['operator', 'commercial_manager', 'ship_manager'])
              if (!owner && !operator) return null
              return (
                <div className={styles.vesselRoles}>
                  {owner && <span><span className={styles.vesselRoleLabel}>Owner</span> <b>{String(owner.value_raw).replace(/\s*\(Q\d+\)$/, '')}</b> <Src a={owner} /></span>}
                  {operator && <span><span className={styles.vesselRoleLabel}>{operator.attribute === 'operator' ? 'Operator' : operator.attribute === 'commercial_manager' ? 'Commercial manager' : 'Manager'}</span> <b>{String(operator.value_raw).replace(/\s*\(Q\d+\)$/, '')}</b> <Src a={operator} /></span>}
                </div>
              )
            })()}
            {/* An open match is told on the Matches tab, not up here (Josh 2026-10-26: too loud on the card's face). */}
            {vessel.vessel.needs_review && !candidates.length && (
              <div className={styles.review} title="EarthAtlas found evidence that conflicts with this identity. It did not merge anything automatically.">
                Some sources disagree about this ship. EarthAtlas kept them separate rather than guess.
              </div>
            )}
            <div className={styles.idNote} title="EarthAtlas's own id for this vessel. IMO and MMSI can change or be wrong; this id doesn't.">
              EarthAtlas vessel {vessel.vessel.id.slice(0, 8)}
            </div>
            {tracksControl}
            <LivePosition vessel={vessel} getMap={getMap} />
          </div>

          {!folded && <>
          <div className={pick.tabs} role="tablist">
            {[['overview', 'Overview'],
              ...extraTabs.map((x) => [x.id, x.label]),
              ...(hasGfw ? [['ports', 'Ports']] : []),
              ...(current.imo || current.mmsi ? [['emissions', 'Emissions']] : []),
              ...(vessel.incidents?.length ? [['incidents', `Incidents · ${vessel.incidents.length}`]] : []),
              ...(slicks?.likely.length ? [['slicks', `Oil slicks · ${slicks.likely.length}`]] : []),
              ...(candidates.length ? [['matches', `Matches · ${candidates.length}`]] : []),
              ['history', 'History']].map(([id, label]) => ( // History last (Josh 2026-09-30)
              <button key={id} type="button" role="tab" aria-selected={tab === id}
                className={`${pick.tab} ${tab === id ? pick.tabOn : ''}`} onClick={() => setTab(id)}>{label}</button>
            ))}
          </div>

          {extraTabs.find((x) => x.id === tab)?.content}
          {tab === 'overview' && <>
            <Photos key={vessel.vessel.id} images={images} vesselId={vessel.vessel.id} hasImo={!!current.imo} onFetched={() => setRev((n) => n + 1)} />
            <OperatorAbout assertions={vessel.assertions} Src={Src} />
            <TypeLine c={vessel.classification} typeClaims={latestPerSource('vessel_type')} Src={Src} />
            <ScrubberBlock assertions={vessel.assertions} />
            {renderOverview(CHAR_ROWS, null)}
            <EpaPermit assertions={vessel.assertions} />
            {/* Owner and operator now sit under the name; the full ownership & management record is on History. */}
            {!CHAR_ROWS.concat(ROLE_ROWS).some(([attr]) => vessel.assertions.some((a) => a.attribute === attr)) && (
              <div className={styles.legendNoteText}>No characteristics published for this ship yet.</div>
            )}
            <ViewIn mmsi={current.mmsi?.value_norm || current.mmsi?.value_raw}
              imo={current.imo && current.imo.detail?.checksum_ok !== false ? current.imo.value_norm || current.imo.value_raw : null} styles={styles} />
          </>}

          {tab === 'history' && <>
            {renderSection(IDENTITY_ROWS, 'Identity over time')}
            {renderSection(ROLE_ROWS, 'Ownership & management')}
            {renderSection(CHAR_ROWS, 'Characteristics over time')}
          </>}

          {tab === 'ports' && <PortsOfCall vesselId={vessel.vessel.id} onShowPlace={onShowPlace}
            ship={{ name: current.name?.value_raw || null, imo: current.imo?.value_raw || null, mmsi: current.mmsi?.value_raw || null }} />}

          {tab === 'emissions' && <ShipEmissions vessel={vessel} />}

          {tab === 'incidents' && <Incidents list={vessel.incidents || []} />}

          {tab === 'slicks' && slicks?.likely.length > 0 && <OilSlicks slicks={slicks} onShowSlick={onShowSlick} />}

          {tab === 'matches' && candidates.length > 0 && (
            <div className={styles.section}>
              <div className={styles.sectionHead}>Possible matches, not merged</div>
              {/* Say what is actually open (Josh 2026-10-19): most of these are another record with the same MMSI. */}
              {maybeCands.length > 0 && (
                <div className={styles.candRow}>
                  {maybeCands.some((c) => ['probably', 'merge'].includes(c.evidence?.match?.band))
                    ? (() => { const n = maybeCands.filter((c) => ['probably', 'merge'].includes(c.evidence?.match?.band)).length; return `${n === 1 ? 'Another record is' : `${n} other records are`} probably this same ship (they share its MMSI and their details fit).` })()
                    : maybeCands.every((c) => c.method === 'MMSI_TEMPORAL')
                    ? `${maybeCands.length === 1 ? 'Another record shares' : `${maybeCands.length} other records share`} this ship’s MMSI and may be the same ship.`
                    : `${maybeCands.length === 1 ? 'Another record' : `${maybeCands.length} other records`} may be this same ship.`}
                </div>
              )}
              {/* One row for an MMSI many records share (net buoys, lifeboats, a default number): it can't tell which are the same ship. */}
              {sharedCands.length > 0 && (
                <div className={styles.candRow}>
                  {sharedCands[0].evidence?.rule === 'gear'
                    ? `Other records on MMSI ${sharedCands[0].evidence?.mmsi} are AIS-equipped fishing gear (net buoys whose names carry a battery level, often a boat’s own nets), not ships: `
                    : `MMSI ${sharedCands[0].evidence?.mmsi} is shared by ${Math.max(sharedCands[0].evidence?.records_on_mmsi ?? 0, sharedCands.length + 1)} records (often numbered net buoys, lifeboats or a default number), so it says nothing about which are the same ship: `}
                  {sharedCands.map((c, i) => <span key={c.other_vessel}>{i ? ', ' : ''}<button className={styles.inlineLink} onClick={() => onSelectVessel(c.other_vessel)}>{c.other_vessel.slice(0, 8)}</button></span>)}
                </div>
              )}
              {candidates.filter((c) => c.evidence?.verdict !== 'shared_mmsi').map((c, i) => {
                // Match score (lib/ships/matchScore.js): a judgement, never a merge; it says why and how often it held when checked by hand.
                const band = c.evidence?.match?.band, other = c.evidence?.verdict === 'two_ships' || band === 'separate', same = band === 'probably' || band === 'merge'
                return (
                  <div key={i} className={styles.candRow}>
                    {/* Judged two different ships (lib/ships/matchRules.js): say so, with the reason. */}
                    {c.evidence?.verdict === 'two_ships' ? `A different ship has also used MMSI ${c.evidence?.mmsi} (${c.evidence?.why || 'its records conflict'}): see`
                      : same ? `Probably the same ship: shares MMSI ${c.evidence?.mmsi}${matchWhy(c.evidence.match)}. Not merged.${checkedNote(c.evidence.match)} See`
                      : band === 'separate' ? `Probably a different ship has also used MMSI ${c.evidence?.mmsi}${matchWhy(c.evidence.match)}.${checkedNote(c.evidence.match)} See`
                      : c.method === 'MMSI_TEMPORAL' ? `Shares MMSI ${c.evidence?.mmsi} during overlapping dates`
                      : c.source_id === 'wikidata' ? `A Wikidata entry (IMO ${c.evidence?.imo ?? '?'}, not confirmed by a second identifier) may also match`
                      : `Shares IMO ${c.evidence?.imo} (${c.evidence?.basis === 'registry' ? 'registry' : 'AIS-reported'})`}
                    {other || same ? ' ' : ' with '}<button className={styles.inlineLink} onClick={() => onSelectVessel(c.other_vessel)}>{other ? 'the other ship' : same ? 'the other record' : 'another vessel'} ({c.other_vessel.slice(0, 8)})</button>
                  </div>
                )
              })}
              <div className={styles.legendNoteText}>EarthAtlas keeps these separate until the evidence is strong enough. MMSIs get reused and mistyped, so a shared MMSI alone never merges two ships.</div>
            </div>
          )}
          {/* Every source this card draws on, with its licence (from ships.sources). */}
          <div className={styles.attribution}>
            {/* The two MEP Alliance lists share one attribution and permission: one entry, linking the voyage list. */}
            {vessel.sources.filter((src, _, all) => src.id !== 'mep-alliance-fitted-ships' || !all.some((x) => x.id === 'mep-alliance-voyages')).map((src, i) => (
              <span key={src.id}>{i > 0 && ' · '}
                <a className={styles.sourceLink} href={src.attribution_url || src.homepage_url} target="_blank" rel="noopener noreferrer">{src.attribution_text}</a>
                {publicLicense(src) && publicLicense(src) !== src.attribution_text && <>{' '}<a className={styles.sourceLink} href={src.license_url || src.homepage_url} target="_blank" rel="noopener noreferrer">{publicLicense(src)}</a></>}
              </span>
            ))}
          </div>
          </>}
        </>
      )}
    </div>
  )
}

/**
 * MARPOL Annex VI Reg. 4.2 notifications to IMO (IMO GISIS, lib/ships/gisis.js; docs/IMO_GISIS.md). One line per distinct
 * notification, newest first: "Scrubber: <maker model> · <loop as the row states it, or 'loop type not stated'> · notified to
 * IMO by <flag>, <date> [IMO]". Rows whose text doesn't say EGCS / scrubber are shown as what they are (a Reg. 4.2
 * equivalent), never called a scrubber. No line when nothing was notified: that is NOT "no scrubber" (flags notify unevenly).
 */
function Reg42Lines({ assertions }) {
  const seen = new Map()
  for (const a of assertions || []) {
    if (a.source_id !== 'imo-gisis-scrubbers' || !['scrubber', 'equivalent_compliance'].includes(a.attribute)) continue
    const d = a.detail || {}
    const k = [a.attribute, a.value_norm, d.flag, d.submitted].join('|')
    if (!seen.has(k)) seen.set(k, a)
  }
  const lines = [...seen.values()].sort((x, y) => String(y.detail?.submitted || '').localeCompare(String(x.detail?.submitted || '')))
  if (!lines.length) return null
  const loopText = (d) => (d.loop?.length ? `${d.loop.join(' / ')} loop` : 'loop type not stated')
  return (
    <>
      {lines.map((a) => {
        const d = a.detail || {}
        const by = `Filed with the IMO by ${d.flag || 'the ship’s flag country'}${d.flag ? ', where the ship is registered' : ''}${d.submitted ? ` · ${d.submitted}` : ''}`
        const title = `MARPOL Annex VI Regulation 4.2 notification (IMO GISIS), as the flag Administration filed it${d.type_raw ? ` · type: ${d.type_raw}` : ''}`
          + ` · ${d.loop?.length ? 'loop type as written in the notification' : 'the notification does not say open, closed or hybrid'}`
          + ' · a notification says equipment was accepted as an equivalent; it gives no install or removal date — click for the record'
        return (
          <div key={a.id} className={styles.scrubRow}>
            <div className={styles.scrubSrc} title="Under the international ship-pollution rules (MARPOL Annex VI, Regulation 4), the country a ship is registered in must tell the International Maritime Organization when it approves a scrubber">Official filing</div>
            <div>
              <strong>{by}</strong>
              {' '}<a className={`${styles.sourceLink} ${styles.srcLink}`} href={`/ships/source/${a.last_source_record_id}`} target="_blank" rel="noopener noreferrer" title={title}>IMO</a>
              <div className={styles.scrubMeta}>
                {a.attribute === 'scrubber'
                  ? <>Equipment: {a.value_raw} · {loopText(d)}</>
                  : <span title="The notification doesn’t say this is a scrubber (exhaust gas cleaning system)">Approved equivalent{d.type_raw ? ` (${d.type_raw})` : ''}: {a.value_raw}</span>}
              </div>
            </div>
          </div>
        )
      })}
    </>
  )
}

// How a MEP Alliance list row was tied to this ship (lib/ships/resolve.js v1.9 decideMep). Name matches are weaker than an IMO.
const MEP_MATCH = {
  IMO_EXACT: { text: null, title: 'The list gives this ship\'s IMO number, and a vessel registry confirms it' },
  MEP_NAME_CORROBORATED: { text: 'matched by name', title: 'The list has no IMO number. Tied to this ship by its name, the only ship we hold with that name, plus a second fact that agrees (owner or charterer company, build year, or the list\'s own IMO for that name)' },
  MEP_NAME_SALISH_SIZE: { text: 'matched by name (inferred)', title: 'The list has no IMO number. EarthAtlas INFERRED the match: this is the only large ship with this name that we have seen in the Salish Sea. Nothing else confirms it' },
}
const MEP_REPORTED = 'Reported by MEP Alliance, an advocacy group: a list of reported facts, not a registry record or a flag Administration’s notification to IMO'
const BENEFIT_TEXT = { owner: 'owner', charterer: 'charterer', shared: 'owner and charterer' }

/**
 * MEP Alliance scrubber lists (lib/ships/mepAlliance.js). Shown beside the IMO GISIS notifications, never merged with them:
 *   "Scrubber: fitted (MEP Alliance list, reported <date>)" for the voyage list (newest report; owner and charterer as the list
 *   names the companies, never a person's contact details), and "Scrubber: fitted or pending (MEP Alliance list: <type>)" for the
 *   vessel-type list. Each value carries its own source link; a name-only match says so.
 */
function MepLines({ assertions }) {
  const mine = (assertions || []).filter((a) => a.attribute === 'scrubber' && ['mep-alliance-voyages', 'mep-alliance-fitted-ships'].includes(a.source_id))
  if (!mine.length) return null
  const reports = mine.filter((a) => a.detail?.list === 'voyages').sort((x, y) => String(y.detail?.reported || '').localeCompare(String(x.detail?.reported || '')))
  const listed = mine.filter((a) => a.detail?.list === 'fitted')
  const Badge = () => <span className={`${styles.ev} ${styles.evInf}`} title={MEP_REPORTED}>Reported</span>
  const Match = ({ a }) => (MEP_MATCH[a.link_method]?.text
    ? <span className={styles.weakMatch} title={MEP_MATCH[a.link_method].title}>{MEP_MATCH[a.link_method].text}</span> : null)
  const Src = ({ a, what }) => (
    <a className={`${styles.sourceLink} ${styles.srcLink}`} href={`/ships/source/${a.last_source_record_id}`} target="_blank" rel="noopener noreferrer"
      title={`${what}: MEP Alliance, “${a.detail?.list_title || 'scrubber list'}”, as listed${a.detail?.reported_raw ? ` (reported ${a.detail.reported_raw})` : ''}. ${MEP_REPORTED}. ${MEP_MATCH[a.link_method]?.title || ''} Click for the record.`}>MEP</a>)
  const top = reports[0]
  const d = top?.detail || {}
  const dates = reports.map((a) => a.detail?.reported).filter(Boolean)
  return (
    <>
      {top && (
        <div className={styles.scrubRow}>
          <div className={styles.scrubSrc}>MEP Alliance</div>
          <div>
          <strong>{reports.length > 1 ? `Reported ${reports.length} times, ${dates.at(-1)} to ${dates[0]}` : `Reported ${d.reported || d.reported_raw || 'undated'}`}</strong>{' '}
          <Badge /> <Src a={top} what="Scrubber-fitted" /> <Match a={top} />
        {(d.owner || d.charterer || d.owner_withheld || d.charterer_withheld) && (
          <div className={styles.scrubMeta}>
            {(d.owner || d.owner_withheld) && <>Owner (as listed): {d.owner || <span title="The list gives a person's name here that EarthAtlas could not separate from the company name, so it isn't shown. See the source.">not shown</span>} <Src a={top} what="Owner" /></>}
            {(d.owner || d.owner_withheld) && (d.charterer || d.charterer_withheld) && ' · '}
            {(d.charterer || d.charterer_withheld) && <>Charterer (as listed): {d.charterer || <span title="The list gives a person's name here that EarthAtlas could not separate from the company name, so it isn't shown. See the source.">not shown</span>} <Src a={top} what="Charterer (customer leasing the ship)" /></>}
            {(d.owner_benefit || d.charterer_benefit) && <> · fuel saving goes to the {BENEFIT_TEXT[d.charterer_benefit || d.owner_benefit]} (as listed)</>}
          </div>
        )}
          </div>
        </div>
      )}
      {listed.slice(0, 1).map((a) => (
        <div key={a.id} className={styles.scrubRow}>
          <div className={styles.scrubSrc}>{top ? '' : 'MEP Alliance'}</div>
          <div>
            <strong>Fitted or pending</strong> (list of {listed.map((x) => x.detail?.category).filter((c, i, all) => c && all.indexOf(c) === i).join(', ')}; undated){' '}
            <Badge /> <Src a={a} what="Scrubber-fitted or pending" /> <Match a={a} />
            {a.detail?.controller && <div className={styles.scrubMeta}>Controller (as listed): {a.detail.controller}</div>}
          </div>
        </div>
      ))}
    </>
  )
}

/**
 * The Scrubber block (Josh 2026-09-30: "bold and top level, well designed"): right under Kind of ship, same heading style.
 * Heading = what the evidence says ("Fitted", plus the loop type when an IMO notification states it); below it one labelled
 * row per source (IMO notification, MEP Alliance), each with its own badge and link. Sources are shown side by side, never
 * merged. No block when no source mentions a scrubber: that is NOT "no scrubber" (flags notify unevenly, lists are partial).
 */
function ScrubberBlock({ assertions }) {
  const all = assertions || []
  const imoScrub = all.filter((a) => a.source_id === 'imo-gisis-scrubbers' && a.attribute === 'scrubber')
  const imoEquiv = all.filter((a) => a.source_id === 'imo-gisis-scrubbers' && a.attribute === 'equivalent_compliance')
  const mep = all.filter((a) => a.attribute === 'scrubber' && ['mep-alliance-voyages', 'mep-alliance-fitted-ships'].includes(a.source_id))
  const epa = epaPermits(all).current?.claims.scrubber
  if (!imoScrub.length && !imoEquiv.length && !mep.length && !epa) return null
  const loops = [...new Set(imoScrub.flatMap((a) => a.detail?.loop || []))]
  const head = imoScrub.length || mep.length || epa
    ? `Fitted${loops.length ? ` · ${loops.join(' / ')} loop` : ''}`
    : 'Approved equivalent (not stated as a scrubber)'
  return (
    <div className={`${styles.typeLine} ${styles.scrubBox}`}>
      <div className={`${styles.attrLabel} ${styles.scrubLabel}`}>Scrubber (exhaust gas cleaning system)</div>
      <div className={styles.typeHead} title={loops.length ? 'Loop type as written in the IMO notification' : 'No source here states open, closed or hybrid loop'}>{head}</div>
      <div className={styles.scrubRows}>
        <Reg42Lines assertions={all} />
        <MepLines assertions={all} />
        {epa && (
          <div className={styles.scrubRow}>
            <div className={styles.scrubSrc}>EPA permit</div>
            <div>
              <strong>Declared to EPA by the operator, {epa.detail.filed}</strong>{' '}<EpaSrc a={epa} what="Exhaust gas scrubber effluent, listed as a treated discharge" />
              <div className={styles.scrubMeta}>Scrubber effluent listed as a discharge to be treated</div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

const EPA_SOURCE = 'epa-vgp-noi'
/** A ship's EPA Vessel General Permit filings (lib/ships/epaVgp.js): the newest one not terminated, and all of them, newest first. */
function epaPermits(assertions) {
  const by = new Map()
  for (const a of assertions || []) {
    if (a.source_id !== EPA_SOURCE) continue
    const k = `${a.entity_key}|${a.sub_record_ref}`
    const f = by.get(k) || by.set(k, { key: k, permit: a.detail.permit, filed: a.detail.filed, ended: a.detail.ended, claims: {} }).get(k)
    f.claims[a.attribute] = a
  }
  const all = [...by.values()].sort((x, y) => String(y.filed).localeCompare(String(x.filed)))
  return { all, current: all.find((f) => !f.ended) || null }
}
const EpaSrc = ({ a, what }) => (
  <a className={`${styles.sourceLink} ${styles.srcLink}`} href={`/ships/source/${a.last_source_record_id}`} target="_blank" rel="noopener noreferrer"
    title={`${what}: declared to EPA by the operator in Vessel General Permit filing ${a.detail.permit}, ${a.detail.filed}. EPA does not verify it.${EPA_MATCH[a.link_method] ? ` ${EPA_MATCH[a.link_method]}.` : ''} Click for the record.`}>EPA</a>)
const EPA_MATCH = {
  IMO_EXACT: 'Tied to this ship by an IMO number a vessel registry confirms',
  IMO_AIS_CALLSIGN: 'Tied to this ship by the IMO number and call sign it broadcasts over AIS',
  IMO_AIS_NAME: 'Tied to this ship by the IMO number and name it broadcasts over AIS',
}

/**
 * The ship's EPA discharge permit (Josh 2026-12-23): the newest filing without a termination date. A terminated permit is only ever
 * listed as ended. Ports are the ones the operator expected to visit, never calls.
 */
function EpaPermit({ assertions }) {
  const [open, setOpen] = useState(false)
  const { all, current } = epaPermits(assertions)
  if (!all.length) return null
  const c = current?.claims || {}
  const Row = ({ label, a, children }) => (a ? (
    <div className={styles.scrubRow}>
      <div className={styles.scrubSrc}>{label}</div>
      <div>{children} <EpaSrc a={a} what={label} /></div>
    </div>
  ) : null)
  const any = Object.values(c)[0]
  const list = (a) => (a.detail.list || []).join(', ')
  const others = all.filter((f) => f !== current)
  return (
    <div className={styles.typeLine}>
      <div className={styles.attrLabel}>EPA discharge permit</div>
      {current ? <>
        <div className={styles.typeNote}>Declared to EPA by the operator. EPA does not verify it.</div>
        <div className={styles.scrubRows}>
          <Row label="Filed" a={any}><strong>{current.filed}</strong> · permit {current.permit}</Row>
          <Row label="Operator" a={c.permit_operator}>{c.permit_operator?.value_raw}</Row>
          <Row label="Ballast tanks" a={c.ballast_capacity_m3}>{Math.round(c.ballast_capacity_m3?.detail.m3).toLocaleString()} m³
            {c.ballast_capacity_m3?.detail.unit === 'gallons' && <> ({Number(c.ballast_capacity_m3.detail.value).toLocaleString()} gallons as filed)</>}</Row>
          <Row label="Hull coating" a={c.hull_coating}>{c.hull_coating?.value_raw}{c.hull_coating?.detail.products && <>: {c.hull_coating.detail.products}</>}</Row>
          {open && <>
            <Row label="Discharges" a={c.permit_discharges}>{c.permit_discharges && list(c.permit_discharges)}</Row>
            <Row label="Treated" a={c.permit_discharges_treated}>{c.permit_discharges_treated && list(c.permit_discharges_treated)}</Row>
            <Row label="Monitored" a={c.permit_discharges_monitored}>{c.permit_discharges_monitored && list(c.permit_discharges_monitored)}</Row>
            <Row label="Ports expected" a={c.permit_ports}>
              {c.permit_ports && list(c.permit_ports)}
              <div className={styles.scrubMeta}>Ports the operator expected to visit, not recorded calls</div>
            </Row>
          </>}
        </div>
      </> : <div className={styles.typeNote}>No active permit in this file.</div>}
      {(open || !current) && others.map((f) => (
        <div key={f.key} className={styles.typeNote}>{f.ended ? 'Ended permit' : 'Earlier filing'} {f.permit}: filed {f.filed}{f.ended && <>, ended {f.ended}</>}
          {' '}<EpaSrc a={Object.values(f.claims)[0]} what="Permit dates" /></div>
      ))}
      {current && <button type="button" className={styles.inlineLink} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {open ? 'Show less' : 'Discharges and ports'}</button>}
    </div>
  )
}

/**
 * Photo claims in display order: Wikidata's own P18 choice first (a `preferred` one before
 * the rest), then the Commons IMO-category photos in the import's order (main photo first;
 * docs/COMMONS_PHOTOS.md). One entry per file.
 */
function orderImages(assertions) {
  const seen = new Set()
  // Operator-site photos (lib/ships/operatorSite.js) come after every openly licensed photo, except one picked on the
  // intake page as the ship's main photo (`featured`), which comes first.
  const key = (a) => (a.detail?.featured ? -1 : a.detail?.via === 'operator_site' ? 1e6 + (a.detail.photo_order ?? 0)
    : a.detail?.via === 'commons_imo_category' ? 2 + (a.detail.photo_order ?? 0) : a.detail?.rank === 'preferred' ? 0 : 1)
  return assertions.filter((a) => a.attribute === 'image' && a.detail?.thumb_url)
    .sort((x, y) => key(x) - key(y))
    .filter((a) => !seen.has(a.value_norm) && seen.add(a.value_norm))
}

/**
 * Photo from Wikimedia Commons with its credit and licence (each file's own licence, stored at import).
 * A ship with an IMO asks the server (op=photos), which looks the IMO up on Commons when it is due
 * (commonsPlan) and returns whatever it saved. Commons also carries the ship's type categories, so a
 * fresh fetch re-reads the card (onFetched) and the type line picks them up.
 */
function Photos({ images: own, vesselId, hasImo, onFetched }) {
  const [i, setI] = useState(0)
  const [fetched, setFetched] = useState(null)
  useEffect(() => {
    if (!hasImo) return
    const ctl = new AbortController()
    fetch(`/api/ships?op=photos&id=${encodeURIComponent(vesselId)}`, { signal: ctl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => {
        if (b?.images?.length) setFetched(orderImages(b.images))
        if (b?.status === 'fetched') onFetched?.()
      })
      .catch(() => {})
    return () => ctl.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasImo, vesselId])
  const images = own.length ? own : fetched || []
  if (!images.length) return null
  const img = images[i % images.length], d = img.detail
  const next = images.length > 1 && <button type="button" className={styles.inlineLink} onClick={() => setI((n) => n + 1)}
    title="Next photo">{` · ${(i % images.length) + 1}/${images.length} ›`}</button>
  // The operator's own photo, loaded from its website with a credit linking to the page it is on (Josh 2026-10-19).
  if (d.via === 'operator_site') return (
    <figure className={styles.photo}>
      <a href={d.file_page_url || d.page_url} target="_blank" rel="noopener noreferrer" title={`Open the page this photo is from`}>
        <img src={d.thumb_url} alt={d.caption || `Photo by ${d.credit}`} loading="lazy" referrerPolicy="no-referrer"
          onError={(e) => { e.currentTarget.closest('figure').style.display = 'none' }} />
      </a>
      <figcaption>
        Photo: {d.file_page_url
          ? <a className={styles.sourceLink} href={d.file_page_url} target="_blank" rel="noopener noreferrer" title={`© ${d.credit}`}>{d.credit}</a>
          : d.credit}{d.rights === 'all rights reserved (operator)' ? ' (operator\'s website)' : ''}{next}
      </figcaption>
    </figure>
  )
  const artist = d.artist || d.credit || 'unknown author'
  return (
    <figure className={styles.photo}>
      <a href={d.file_page_url} target="_blank" rel="noopener noreferrer" title="Open the photo on Wikimedia Commons">
        <img src={d.thumb_url} alt={`Photo: ${String(img.value_raw).replace(/\.[a-z]+$/i, '')}`} loading="lazy"
          width={d.thumb_width || undefined} height={d.thumb_height || undefined} />
      </a>
      <figcaption>
        Photo: <a className={styles.sourceLink} href={d.file_page_url} target="_blank" rel="noopener noreferrer"
          title={`${artist} · open the file page on Wikimedia Commons`}>{artist.length > 60 ? `${artist.slice(0, 57)}…` : artist}</a>
        {', '}<a className={styles.sourceLink} href={d.license_url || d.file_page_url} target="_blank" rel="noopener noreferrer"
          title={d.usage_terms || d.license_short_name}>{d.license_short_name}</a>
        {' ('}<a className={styles.sourceLink} href={d.file_page_url} target="_blank" rel="noopener noreferrer"
          title={d.via === 'commons_imo_category' ? `Filed on Wikimedia Commons under ${d.imo_category}, this ship's IMO number` : 'Chosen as this ship\'s image on Wikidata'}>Wikimedia Commons</a>{')'}
        {next}
      </figcaption>
    </figure>
  )
}

/**
 * The operator's own description of the boat, as published on its website (lib/ships/operatorSite.js), credited inline.
 * Three lines, then "more".
 */
function OperatorAbout({ assertions, Src }) {
  const [open, setOpen] = useState(false)
  const list = assertions.filter((a) => a.attribute === 'description' && a.evidence_class === 'operator_published')
    .sort((x, y) => String(y.to || '').localeCompare(String(x.to || '')))
  if (!list.length) return null
  const a = list[0]
  return (
    <div className={styles.operatorAbout}>
      <div className={styles.legendNoteText}>From the operator, <Src a={a} /></div>
      <p className={open ? undefined : styles.operatorAboutClamp}>{a.value_raw}</p>
      <button type="button" className={styles.inlineLink} onClick={() => setOpen((o) => !o)}>{open ? 'less' : 'more'}</button>
    </div>
  )
}

/**
 * EarthAtlas's reading of what kind of ship this is (docs/SHIP_CLASSIFICATION.md): group ·
 * sub-group from the sources' own claims, which are listed right under it with their links.
 * GFW's model ranks lower: when it disagrees it's shown as a lower-ranked view, not a conflict.
 */
function TypeLine({ c, typeClaims, Src }) {
  if (!c) return null
  const known = c.class && !String(c.class).endsWith('_unspecified')
  const label = c.conflict && !c.group ? 'Sources disagree on the kind of ship'
    : c.group === 'unknown' ? 'Kind of ship not known'
    : known ? `${c.groupLabel} · ${c.classLabel}` : `${c.groupLabel} · type not known`
  const aisHaz = typeClaims.find((a) => a.source_id === 'marinecadastre-ais')
  return (
    <div className={styles.typeLine}>
      <div className={styles.attrLabel}>Kind of ship</div>
      <div className={styles.typeHead} title="EarthAtlas's reading of the sources below (AIS, registries, Wikidata and Wikimedia Commons decide; Global Fishing Watch's model counts only when they're silent)">{label}</div>
      {c.conflict && c.group && <div className={styles.typeNote}>Sources name different sub-groups: {c.classes.join(', ').replaceAll('_', ' ')}.</div>}
      {c.refinedBy?.length > 0 && <div className={styles.typeNote}>
        {c.refinedBy.every((id) => String(id).startsWith('operator-site-')) ? 'Sub-type from the operator\'s own website, below.' : 'Sub-type from the registry record below.'}</div>}
      {/* A kind picked on review from EarthAtlas's list (intake page, Josh 2026-10-19) decides; other sources are listed below it. */}
      {c.basis === 'reviewed' && <div className={styles.typeNote}>
        Set when this boat was reviewed from its operator’s website{c.dissent?.length > 0 ? `; other sources say ${[...new Set(c.dissent.map((d) => (d.class || d.group).replaceAll('_', ' ')))].join(' / ')} (below)` : ''}.
      </div>}
      {c.basis !== 'reviewed' && c.dissent?.length > 0 && <div className={styles.typeNote}>
        Global Fishing Watch's model says {[...new Set(c.dissent.map((d) => (d.class || d.group).replaceAll('_', ' ')))].join(' / ')} (ranked lower than what the ship and registries report).
      </div>}
      {c.hazardous_cargo?.length > 0 && <div className={styles.hazard}>
        ⚠︎ Carries hazardous cargo (self-declared, category {c.hazardous_cargo.join(', ')}) {aisHaz && <Src a={aisHaz} />}
      </div>}
    </div>
  )
}

// ─── Incidents tab (Josh, 2026-09-26) ─────────────────────────────────────────
// Official records linked to this ship (lib/ships/incidents*.js). Privacy rules from the import:
// injuries/deaths as counts only; narratives and people's names are never returned.
const INCIDENT_SOURCE = {
  'uscg-cgmix-iir': 'USCG investigation',
  'uscg-psix': 'USCG port-state inspection',
  'wa-ecology-spills': 'WA Ecology spill report',
  'uscg-nrc': 'National Response Center report',
  'noaa-incidentnews': 'NOAA IncidentNews',
}
const incidentTitle = (e) => (e.event_types?.length ? e.event_types.map((t) => INCIDENT_TYPE[t] || t.replaceAll('_', ' ')).join(' · ') : (e.event_type_raw || 'Other record'))
const plural = (n, w) => `${n} ${n === 1 ? w : /[^aeiou]y$/.test(w) ? `${w.slice(0, -1)}ies` : `${w}s`}`

// Human labels for the structured detail the import keeps (lib/ships/incidentsPublic.js INCIDENT_DETAIL_KEYS).
const DETAIL_LABEL = {
  classification: 'Classification', involves: 'Involves', subtypes: 'Incident type', level_of_investigation: 'Investigation',
  vessel_damage_status: 'Vessel damage', imo_incident_type: 'IMO incident type', serious_marine_incident: 'Serious marine incident',
  marine_board: 'Marine board of investigation', people_at_risk: 'People at risk', port_state_control_exam: 'Port-state control exam',
  detention_action_code: 'Detention action', source_category: 'Source category', cause: 'Cause', activity: 'Activity', impact: 'Impact',
  regulated: 'Regulated', products: 'Products', quantity_note: 'Quantity', initial_report: 'Initial report', materials: 'Materials',
  max_potential_release_gallons: 'Maximum potential release (gallons)', caveat: 'Caveat',
}
const fmtVal = (v) => (Array.isArray(v) ? v.join(', ') : v === true ? 'Yes' : v === false ? 'No' : String(v))
// Source times keep their raw offset; show them as written (see time_note), date and hh:mm only.
const fmtRawTime = (t) => (t ? String(t).replace('T', ' ').slice(0, 16) : null)

/**
 * The official record itself, opened in the card (Josh, 2026-09-26): CGMIX and PSIX have no
 * per-report web address, so we show what the Coast Guard's public web service returned
 * (structured fields; narratives withheld because they can name people), with the raw reply.
 */
function IncidentRecord({ e }) {
  const [open, setOpen] = useState(false)
  const [data, setData] = useState(null)
  const [err, setErr] = useState(false)
  useEffect(() => {
    if (!open || data) return
    fetch(`/api/ships?op=incident&id=${e.id}`).then((r) => (r.ok ? r.json() : Promise.reject())).then(setData).catch(() => setErr(true))
  }, [open, data, e.id])
  const d = data?.incident?.detail || e.detail || {}
  const rows = Object.entries(DETAIL_LABEL).filter(([k]) => d[k] != null && d[k] !== '' && !(Array.isArray(d[k]) && !d[k].length))
  return (
    <div>
      <button type="button" className={styles.recordToggle} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        {open ? 'Hide the record' : 'Show the record'} <Chevron up={open} size={13} />
      </button>
      {open && (
        <div className={styles.record}>
          {err && <div className={styles.incidentMeta}>Couldn’t load this record right now.</div>}
          {rows.map(([k, label]) => (
            <div key={k} className={styles.recordRow}><span className={styles.recordK}>{label}</span><span>{fmtVal(d[k])}</span></div>
          ))}
          {Array.isArray(d.deficiencies) && d.deficiencies.length > 0 && (<>
            <div className={styles.recordSub}>Deficiencies</div>
            {d.deficiencies.map((x, i) => (
              <div key={i} className={styles.recordItem}>
                <div>{x.system}{x.component ? ` · ${x.component}` : ''}</div>
                <div className={styles.incidentMeta}>{[x.cause, x.action, x.resolved ? 'Resolved' : 'Not resolved'].filter(Boolean).join(' · ')}</div>
              </div>
            ))}
          </>)}
          {Array.isArray(d.controls) && d.controls.length > 0 && (<>
            <div className={styles.recordSub}>Coast Guard controls</div>
            {d.controls.map((x, i) => (
              <div key={i} className={styles.recordItem}>
                <div>{x.type}</div>
                <div className={styles.incidentMeta}>{[x.reason, x.category, x.unit, x.imposed_raw && `imposed ${fmtRawTime(x.imposed_raw)}`,
                  x.removed_raw ? `removed ${fmtRawTime(x.removed_raw)}` : 'not yet removed'].filter(Boolean).join(' · ')}</div>
              </div>
            ))}
          </>)}
          {data?.source && (
            <div className={styles.incidentMeta} style={{ marginTop: 6 }}>
              As received from the {data.source.name}{data.source.publisher ? ` (${data.source.publisher})` : ''} public web service
              {data.record?.first_retrieved_at ? ` on ${String(data.record.first_retrieved_at).slice(0, 10)}` : ''}.
              Free-text narratives are withheld here because they can name people.{' '}
              {data.record && <a className={styles.sourceLink} href={`/ships/source/${data.record.id}`} target="_blank" rel="noopener noreferrer">Source record</a>}
              {e.report_url && <>{' · '}<a className={styles.sourceLink} href={e.report_url} target="_blank" rel="noopener noreferrer">{INCIDENT_SOURCE[e.source_id] || 'source'} website</a></>}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function Incidents({ list }) {
  if (!list.length) return null
  // Summary line: what kinds of records, most common first.
  const counts = new Map()
  for (const e of list) for (const t of (e.event_types?.length ? e.event_types : ['other'])) counts.set(t, (counts.get(t) || 0) + 1)
  const summary = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 5)
    .map(([t, n]) => `${n} ${(INCIDENT_TYPE[t] || (t === 'other' ? 'other' : t.replaceAll('_', ' '))).toLowerCase()}`).join(', ')
  return (
    <div className={styles.section}>
      <div className={styles.legendNoteText}>{plural(list.length, 'official record')}: {summary}.</div>
      {list.map((e) => {
        const people = [e.deaths && plural(e.deaths, 'death'), e.injuries && plural(e.injuries, 'injury'),
          e.missing && `${e.missing} missing`].filter(Boolean).join(', ')
        const spill = e.material ? `${e.material}${e.quantity != null ? `, ${e.quantity} ${e.quantity_unit || ''}`.trimEnd() : ''}` : null
        const defs = e.detail?.count ? `${plural(e.detail.count, 'deficiency')}${e.detail.unresolved ? ` (${e.detail.unresolved} unresolved)` : ''}` : null
        return (
          <div key={e.id} className={styles.incident}>
            <div className={styles.incidentHead}>
              <span className={styles.incidentTitle}>{incidentTitle(e)}</span>
              <span className={styles.period}>{e.from ? String(e.from).slice(0, 10) : 'date unknown'}</span>
            </div>
            {e.event_types?.length > 0 && e.event_type_raw && <div className={styles.incidentMeta}>{e.event_type_raw}</div>}
            {[people, spill, defs, e.severity_raw].filter(Boolean).length > 0 && (
              <div className={styles.incidentMeta}>{[people, spill, defs, e.severity_raw].filter(Boolean).join(' · ')}</div>
            )}
            {e.location_text && <div className={styles.incidentMeta}>{e.location_text}</div>}
            <div className={styles.incidentMeta}>
              <span className={`${styles.ev} ${styles.evReg}`} title="An official government record">Official record</span>{' '}
              <span>{INCIDENT_SOURCE[e.source_id] || e.source_id}</span>
              {e.report_ref && <span className={styles.period}> · {e.report_ref}</span>}
            </div>
            <IncidentRecord e={e} />
          </div>
        )
      })}
      <div className={styles.legendNoteText}>Records are linked to this ship by official number, IMO or an MMSI it held at the time; name-only matches aren’t shown. Injuries appear as counts only.</div>
    </div>
  )
}

// ─── Oil slicks tab (SkyTruth Cerulean; Josh 2026-10-14) ──────────────────────
// Slicks SkyTruth's model links to an MMSI this ship held at the slick's time (lib/ships/cerulean.js slicksForPeriods).
// Read live through /api/cerulean; nothing is stored. The tab shows only when there's a likely match (score > 0,
// SkyTruth's own threshold); weaker candidates are counted and left to Cerulean.
function useOilSlicks(vessel) {
  const [out, setOut] = useState(null)
  const periods = useMemo(() => (vessel ? rowsFor(vessel.assertions, 'mmsi').filter((a) => /^\d{9}$/.test(a.value_norm))
    .map((a) => ({ mmsi: a.value_norm, from: a.period_kind === 'unknown' ? null : a.from, to: a.period_kind === 'unknown' ? null : a.to })) : []), [vessel])
  const mmsis = [...new Set(periods.map((p) => p.mmsi))].slice(0, 5).join(',')
  useEffect(() => {
    setOut(null)
    if (!mmsis) return
    const ctl = new AbortController()
    fetch(`/api/cerulean?op=vessel&mmsi=${mmsis}`, { signal: ctl.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d) => {
        const held = slicksForPeriods(d.rows || [], periods)
        const likely = held.filter((r) => Number(r.score) > 0).sort((a, b) => String(b.slick_timestamp).localeCompare(String(a.slick_timestamp)))
        setOut({ likely, weaker: held.length - likely.length, outside: (d.rows || []).length - held.length, mmsis: mmsis.split(',') })
      })
      .catch(() => {})
    return () => ctl.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mmsis])
  return out
}

function OilSlicks({ slicks, onShowSlick }) {
  const { likely, weaker, outside, mmsis } = slicks
  const when = (t) => `${new Date(`${t}Z`).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' })}, ${String(t).slice(11, 16)} UTC`
  const area = (m2) => (m2 == null ? null : `${(m2 / 1e6).toFixed(m2 >= 1e7 ? 0 : 1)} km²`)
  return (
    <div className={styles.section}>
      <div className={styles.legendNoteText}>
        {likely.length === 1 ? 'One oil slick' : `${likely.length} oil slicks`} seen by satellite radar that SkyTruth’s model links to this ship,
        newest first. A model’s match is a lead, not proof of who spilled.
      </div>
      {likely.map((r) => (
        <div key={`${r.slick_id}-${r.mmsi}`} className={styles.incident}>
          <div className={styles.incidentHead}>
            <span className={styles.incidentTitle}>{matchWords(r.score)}{r.rank ? ` · #${r.rank} likely source` : ''}</span>
            <span className={styles.period}>{when(r.slick_timestamp)}</span>
          </div>
          <div className={styles.incidentMeta}>
            {[area(r.area), r.hitl_cls_name && `Reviewed by SkyTruth: ${r.hitl_cls_name}`].filter(Boolean).join(' · ')}
          </div>
          <div className={styles.incidentMeta}>
            <span className={`${styles.ev} ${styles.evInf}`} title="Matched by SkyTruth’s computer model from the ship’s AIS track near the slick. Not a finding by an authority">Model match</span>{' '}
            SkyTruth score {Number(r.score).toFixed(2)} on −5 to +5 · MMSI {r.mmsi}
          </div>
          <div className={styles.incidentMeta}>
            {r.centroid && onShowSlick && <><button type="button" className={styles.inlineLink} onClick={() => onShowSlick(r)}>Show on map</button>{' · '}</>}
            <a className={styles.sourceLink} href={slickUrl(r.slick_id)} target="_blank" rel="noopener noreferrer">Radar image and nearby ships on SkyTruth Cerulean</a>
          </div>
        </div>
      ))}
      <div className={styles.legendNoteText}>
        {weaker > 0 && <>{weaker === 1 ? 'One weaker match isn’t' : `${weaker} weaker matches aren’t`} listed. </>}
        {outside > 0 && <>{outside === 1 ? 'One slick linked' : `${outside} slicks linked`} to {mmsis.length === 1 ? 'this MMSI' : 'these MMSIs'} at
          times this ship didn’t hold {mmsis.length === 1 ? 'it' : 'them'} {outside === 1 ? 'is' : 'are'} left out. </>}
        All of this ship’s slicks on SkyTruth Cerulean:{' '}
        {mmsis.map((m, i) => <span key={m}>{i > 0 && ', '}<a className={styles.sourceLink} href={sourceUrl(m)} target="_blank" rel="noopener noreferrer">MMSI {m}</a></span>)}.
        {' '}Data: <a className={styles.sourceLink} href={CERULEAN_APP} target="_blank" rel="noopener noreferrer">SkyTruth Cerulean</a>; contains modified Copernicus Sentinel data.
      </div>
    </div>
  )
}

// ─── Ports of call tab (Josh, 2026-09-26; Phase 3 step 1) ─────────────────────
// Global Fishing Watch port-visit events for this ship's own AIS identity (lib/ships/portVisits.js).
// The first look asks GFW through our server (token never in the browser); visits are saved to our
// database and later opens read them from there. Port names (step 2, lib/ships/ports.js): World Port
// Index first, then GFW's anchorage names (Josh, 2026-09-26); each name links to the record it came from.
// Country names: GeoNames. Every row links to the GFW event exactly as received.
const PAGE = 100
const utcDay = (t) => (t ? new Date(t).toISOString().slice(0, 10) : null)
const utcTime = (t) => (t ? new Date(t).toISOString().replace('T', ' ').slice(0, 16) : null)
const monthYear = (t) => new Date(t).toLocaleString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' })
const titleCase = (s) => String(s).toLowerCase().replace(/(^|[\s\-'/(])([a-z])/g, (_, p, c) => p + c.toUpperCase())
/** Length of stay in plain words: "45 minutes", "9 hours", "3.5 days". */
export function stayWords(h) {
  if (h == null || !Number.isFinite(Number(h))) return 'length unknown'
  const m = Math.round(Number(h) * 60)
  if (m < 60) return m <= 1 ? 'about a minute' : `${m} minutes`
  if (h < 36) { const r = Math.round(h); return r === 1 ? '1 hour' : `${r} hours` }
  const d = h / 24
  return `${d < 10 ? String(Math.round(d * 10) / 10) : Math.round(d).toLocaleString()} days`
}
const CONFIDENCE = {
  3: { text: 'medium confidence', title: 'GFW saw the ship arrive or leave, plus a stop, but not both ends of the visit (confidence 3 of 4). Recent visits often show this until the departure is processed.' },
  2: { text: 'low confidence', title: 'GFW saw only a stop or a gap in the signal near the port (confidence 2 of 4). May be a false visit caused by noisy AIS.' },
}
const NAME_SOURCE = { 'nga-wpi': 'WPI', 'gfw-anchorage-overrides': 'GFW anchorages', 'gfw-port-visits': 'GFW' }
const HARBOR = { L: 'large', M: 'medium', S: 'small', V: 'very small' }
/** Why this name: the matching method in plain words (lib/ships/ports.js matchLabel). */
function nameWhy(p) {
  const km = p.name_distance_km != null ? `${Number(p.name_distance_km).toFixed(1)} km` : null
  const lbl = p.port_label ? ` (GFW port ${p.port_label})` : ''
  switch (p.name_method) {
    case 'wpi_within_4km': return `World Port Index port${p.harbor_size ? ` (${HARBOR[p.harbor_size] || p.harbor_size} harbour)` : ''}, ${km} from the anchorage Global Fishing Watch places this port at${lbl}. NGA Pub 150, public domain — click for the WPI record`
    case 'wpi_nearest_clear': return `Nearest of several World Port Index ports within 4 km (${km}, less than half the next one's distance)${lbl}. NGA Pub 150, public domain — click for the WPI record`
    case 'gfw_override_label': case 'gfw_override_label_majority': return `No World Port Index port within 4 km. Name from Global Fishing Watch's reviewed anchorage-name list (pipe-anchorages, Apache-2.0) for this anchorage${lbl} — click for that row`
    case 'gfw_event_name': return `No World Port Index port within 4 km and no reviewed anchorage name. Name Global Fishing Watch gives this anchorage in its port-visit events${lbl} — click for an event carrying it`
    case 'gfw_override_nearest': return `No World Port Index port and no reviewed name for this exact anchorage. Name of the nearest entry (within 4 km) in Global Fishing Watch's reviewed anchorage-name list, as GFW itself applies it${lbl} — click for that row`
    case 'gfw_override_label_over_wpi_facility': case 'gfw_override_label_majority_over_wpi_facility': case 'gfw_override_nearest_over_wpi_facility': case 'gfw_event_name_over_wpi_facility':
      return `The World Port Index port here names a facility (terminal, refinery…), so Global Fishing Watch's name for the place is shown instead${lbl}`
    case 'wpi_near_approx': return `Approximate: nothing names this exact spot, so this is the nearest World Port Index port, ${km} away${lbl}. The place is near it, not necessarily in it — click for the WPI record`
    default: return null
  }
}
/**
 * Our port's name with its inline source (WPI / GFW anchorages / GFW), or GFW's internal label when no source
 * names it (never an invented name). WPI names are shown as WPI writes them; GFW's upper-case names in title case.
 */
function PortName({ p }) {
  if (!p.port_name) {
    return <span className={styles.unnamedPort} title={`No World Port Index port within 4 km and no Global Fishing Watch name for this port; this is GFW's internal label${p.gfw_name ? ` (GFW names it “${p.gfw_name}”, which is a code)` : ''}.`}>{p.port_label || 'unnamed port'}</span>
  }
  const base = p.name_source_id === 'nga-wpi' ? p.port_name : titleCase(p.port_name)
  // Approximate names say so: "near Cherry Point · 7 km" (Josh 2026-09-26) — unless the ships stopping here
  // themselves broadcast that place as their destination (GFW topDestination), which confirms the place.
  const confirmed = p.name_method === 'wpi_near_approx' && sameName(p.top_destination, p.port_name)
  const shown = p.name_method === 'wpi_near_approx' && !confirmed
    ? `near ${base}${p.name_distance_km != null ? ` · ${Math.round(Number(p.name_distance_km))} km` : ''}` : base
  const tag = NAME_SOURCE[p.name_source_id] || p.name_source_id
  return (
    <>
      {shown}{' '}
      {p.name_source_record_id
        ? <a className={`${styles.sourceLink} ${styles.srcLink}`} href={`/ships/source/${p.name_source_record_id}`} target="_blank" rel="noopener noreferrer" title={nameWhy(p) || undefined}>{tag}</a>
        : <span className={styles.srcLink} title={nameWhy(p) || undefined}>{tag}</span>}
      {confirmed && <span className={styles.weakMatch} title={`Ships stopping here most often broadcast “${p.top_destination}” as their AIS destination (Global Fishing Watch), which matches this nearby World Port Index port`}>ships' destination</span>}
    </>
  )
}
/** The port name as plain text (for the map popup), same rules as PortName. */
function plainPortName(p) {
  if (!p.port_name) return p.port_label || 'unnamed port'
  const base = p.name_source_id === 'nga-wpi' ? p.port_name : titleCase(p.port_name)
  if (p.name_method !== 'wpi_near_approx' || sameName(p.top_destination, p.port_name)) return base
  return `near ${base}${p.name_distance_km != null ? ` · ${Math.round(Number(p.name_distance_km))} km` : ''}`
}
const normPlace = (s) => String(s || '').toUpperCase().replace(/[^A-Z]/g, '')
const sameName = (a, b) => !!a && !!b && normPlace(a).length >= 4 && normPlace(a) === normPlace(b)

// Kind of stop (Josh 2026-09-27), from GFW's dock flag and distance from shore (whole km) on the event.
const STOP_KIND = {
  docked: { text: 'Docked', title: 'Global Fishing Watch marks this anchorage as a dock: a port call alongside a berth' },
  anchor: { text: 'At anchor', title: 'Not at a dock, and 1 km or more from shore (Global Fishing Watch): the ship waited at anchor' },
  alongside: { text: 'Alongside, not a known dock', title: 'Not at a dock by Global Fishing Watch’s list, but within 1 km of shore: often an industrial pier (e.g. a refinery pier) or anchoring close in' },
}
// Official anchorage areas (lib/ships/anchorages.js; Josh 2026-09-27): the area a stop's position lies in, or is
// within 500 m of. Decided at read time from the stop's position; GFW's own classification above is not changed.
const ANCHORAGE_SRC = { 'noaa-mc-anchorages': 'USCG/NOAA', 'dfo-pacific-commercial-anchorages': 'DFO', 'uscg-vts-ps-nondesignated': '82 FR 10313' }
const ANCHORAGE_SOURCE_IDS = Object.keys(ANCHORAGE_SRC).concat('ecfr-part110-versions')
function anchorageWhat(a) {
  if (a.legal_status === 'designated') return `${a.name}, a ${a.kind ? `${a.kind} ` : ''}anchorage designated in ${a.citation || '33 CFR'}${a.location ? ` (${a.location})` : ''}`
  if (a.legal_status === 'active_listed') return `${a.name}${a.alternate_name ? ` (“${a.alternate_name}”)` : ''}, an active commercial shipping anchorage on Fisheries and Oceans Canada’s Pacific list${a.location ? ` (${a.location})` : ''}; the area is ${a.boundary_note}`
  return `${a.name}, a Puget Sound anchorage the Coast Guard’s Vessel Traffic Service uses but that is NOT designated in law; its boundary is ${a.citation}`
}
function AnchorageSource({ a }) {
  const what = a.source_id === 'noaa-mc-anchorages' ? 'MarineCadastre “Anchorages” polygon (NOAA Office for Coastal Management and U.S. Coast Guard, from 33 CFR; public domain)'
    : a.source_id === 'dfo-pacific-commercial-anchorages' ? `DFO “Active Commercial Shipping Anchorages in Pacific Canada” point (OGL-Canada 2.0); the circle of its ${a.radius_m} m swing radius is built by EarthAtlas`
      : `the proposed-rule paragraph 33 CFR 110.230${a.paragraph || ''} in 82 FR 10313 (2017), withdrawn 2018 (US Government work)`
  return <a className={`${styles.sourceLink} ${styles.srcLink}`} href={`/ships/source/${a.source_record_id}`} target="_blank" rel="noopener noreferrer"
    title={`Anchorage area from ${what}, exactly as received — click for the raw record`}>{ANCHORAGE_SRC[a.source_id] || a.source_id}</a>
}
function AnchorageMarkers({ a }) {
  return <>
    {a.legal_status === 'non_designated' && <span className={styles.weakMatch}
      title={`Not a designated anchorage. The Coast Guard’s Puget Sound Vessel Traffic Service lists it among its “non-designated anchorages”; the only published boundary is in a 2017 proposed rule (82 FR 10313) that was withdrawn on 2018-04-27 (83 FR 18491) and never took effect. ${a.boundary_note || ''}`}>non-designated</span>}
    {a.source_id === 'noaa-mc-anchorages' && a.boundary_note && (a.amendment_record_id
      ? <a className={styles.weakMatch} href={`/ships/source/${a.amendment_record_id}`} target="_blank" rel="noopener noreferrer"
          title={`${a.boundary_note}. The boundary in force today may differ — click for the eCFR amendment list`}>older boundary</a>
      : <span className={styles.weakMatch} title={a.boundary_note}>older boundary</span>)}
  </>
}
/** A stop inside an area where anchoring is not allowed (non-anchorage area, safety/security zone): said, never "at anchor". */
function NoAnchorZone({ v }) {
  const z = v.no_anchor_zone
  if (!z) return null
  return <><span className={styles.stopKind} title={`The stop’s position (Global Fishing Watch’s anchorage point, about 0.5 km across) lies inside ${z.name}${z.citation ? ` (${z.citation})` : ''}, an area where anchoring is not allowed. Ships may pass or berth there; this does not say the ship broke a rule.`}>in no-anchoring area · {z.name}</span>{' '}<AnchorageSource a={z} /></>
}
/** "At anchor · Elliott Bay East" (inside), or the GFW stop kind plus "near …" (≤ 500 m) / "in …" (docked). */
function StopKind({ v }) {
  const k = STOP_KIND[v.stop_kind], a = v.anchorage, n = !a && v.anchorage_near
  const also = v.anchorage_also?.length ? ` It also lies inside ${v.anchorage_also.join(', ')}.` : ''
  if (a && v.stop_kind !== 'docked') {
    const why = v.stop_kind === 'alongside'
      ? ' Global Fishing Watch puts this stop within 1 km of shore, which alone would read “alongside”; because its position is inside this anchorage area it is shown as at anchor.'
      : v.stop_kind === 'unknown' ? ' Global Fishing Watch gives no distance from shore for this stop.' : ''
    return <>
      <span className={styles.stopKind} title={`The stop’s position (Global Fishing Watch’s intermediate anchorage point, about 0.5 km across) lies inside ${anchorageWhat(a)}.${why}${also}`}>At anchor · {a.name}</span>
      <AnchorageMarkers a={a} />{' '}<AnchorageSource a={a} />
    </>
  }
  return <>
    {k && <span className={styles.stopKind} title={k.title}>{k.text}</span>}
    {a && <><span className={styles.stopKind} title={`Global Fishing Watch marks the start or end of this visit at a dock, so it stays “Docked”; the stop’s position (its intermediate anchorage point) lies inside ${anchorageWhat(a)}, so the visit may include time waiting there.${also}`}>in {a.name}</span>
      <AnchorageMarkers a={a} />{' '}<AnchorageSource a={a} /></>}
    <NoAnchorZone v={v} />
    {n && <><span className={styles.stopKind} title={`Not inside any official anchorage area, but ${n.distance_m} m from the edge of ${anchorageWhat(n)}. The stop’s position is Global Fishing Watch’s anchorage point (about 0.5 km across), so it may have been in it.`}>near {n.name} · {n.distance_m} m</span>
      <AnchorageMarkers a={n} />{' '}<AnchorageSource a={n} /></>}
  </>
}
/** Country of the port: GFW's ISO3, named by GeoNames (link = the GeoNames row). */
function PortCountry({ v }) {
  if (!v.iso3) return null
  if (!v.country_name) return <span className={styles.portCountry} title="Country of the port (ISO 3166 alpha-3), as Global Fishing Watch gives it">{v.iso3}</span>
  return (
    <a className={styles.portCountry} href={v.country_record_id ? `/ships/source/${v.country_record_id}` : 'https://www.geonames.org'} target="_blank" rel="noopener noreferrer"
      title={`Country of the port: Global Fishing Watch gives ${v.iso3}; the English name is from GeoNames (CC BY 4.0) — click for the GeoNames row`}>{v.country_name}</a>
  )
}

function PortsOfCall({ vesselId, onShowPlace, ship }) {
  const [data, setData] = useState(null)
  const [visits, setVisits] = useState([])
  const [err, setErr] = useState(null)
  const [more, setMore] = useState(false)
  useEffect(() => {
    const ctl = new AbortController()
    setData(null); setVisits([]); setErr(null)
    fetch(`/api/ships?op=ports&id=${encodeURIComponent(vesselId)}&limit=${PAGE}`, { signal: ctl.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`Load failed (${r.status})`))))
      .then((d) => { setData(d); setVisits(d.visits || []) })
      .catch((e) => { if (e.name !== 'AbortError') setErr(e.message) })
    return () => ctl.abort()
  }, [vesselId])
  const loadMore = () => {
    setMore(true)
    const w = data.window
    fetch(`/api/ships?op=ports&id=${encodeURIComponent(vesselId)}&from=${w.from}&to=${w.to}&limit=${PAGE}&offset=${visits.length}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error())))
      .then((d) => setVisits((v) => [...v, ...(d.visits || [])]))
      .catch(() => setErr('Couldn’t load older visits right now.'))
      .finally(() => setMore(false))
  }
  if (err && !data) return <div className={styles.errorNote}>{err}</div>
  if (!data) return <Loading kind="slow" className={styles.loadingNote} />
  const src = data.source
  const since = data.since ? monthYear(data.since) : null
  const top = (data.topPorts || []).slice(0, 3)
  const anch = data.anchorages
  const anchOfficial = anch ? anch.inside.designated + anch.inside.active_listed : 0
  const anchSources = (data.nameSources || []).filter((x) => ANCHORAGE_SOURCE_IDS.includes(x.id))
  const skippedNames = [...new Set((data.skipped || []).map((x) => x.name).filter(Boolean))].slice(0, 3)
  const skippedMmsis = [...new Set((data.skipped || []).map((x) => x.mmsi).filter(Boolean))].sort()
  return (
    <div className={styles.section}>
      {data.total > 0 ? (
        <div className={styles.portSummary}>
          {data.total.toLocaleString()} {data.total === 1 ? 'stop' : 'stops'}{since && ` since ${since}`}
          {data.stopKinds && <>: {[['docked', 'docked'], ['anchor', 'at anchor'], ['alongside', 'alongside']]
            .filter(([k]) => data.stopKinds[k]).map(([k, w]) => `${data.stopKinds[k].toLocaleString()} ${w}`).join(', ')}</>}
          {anch && (anchOfficial + anch.inside.non_designated + anch.near) > 0 && <> · <span title={`Where each stop’s position lies: inside an anchorage designated in 33 CFR or on Fisheries and Oceans Canada’s active commercial list${anch.inside.non_designated ? ', inside a Puget Sound non-designated anchorage (boundary from a withdrawn 2017 proposed rule)' : ''}${anch.near ? `, or within ${anch.near_m} m of one` : ''}. Sources at the bottom.`}>
            {[anchOfficial && `${anchOfficial.toLocaleString()} in official anchorages`, anch.inside.non_designated && `${anch.inside.non_designated.toLocaleString()} in non-designated anchorages`,
              anch.near && `${anch.near.toLocaleString()} near one`].filter(Boolean).join(', ')}</span></>}
          {top.length > 0 && <> · most often: {top.map((p, i) => (
            <span key={p.key || p.port_label || i}>{i > 0 && ', '}<PortName p={p} /> ({p.n.toLocaleString()})</span>
          ))}</>}
        </div>
      ) : (
        <div className={styles.legendNoteText}>
          {data.fetch?.status === 'failed' || data.fetch?.status === 'stale_no_gfw'
            ? 'Couldn’t reach Global Fishing Watch right now, and no port visits are stored for this ship yet.'
            : `Global Fishing Watch has no port visits for this ship between ${data.window.from} and ${utcDay(Date.parse(`${data.window.to}T00:00:00Z`) - 864e5)}.`}
        </div>
      )}
      {data.total > 0 && (data.fetch?.status === 'failed' || data.fetch?.status === 'stale_no_gfw') && (
        <div className={styles.capNote}>Couldn’t refresh from Global Fishing Watch right now; showing the visits saved {data.fetchedAt ? `on ${utcDay(data.fetchedAt)}` : 'earlier'}.</div>
      )}
      {visits.map((v) => {
        const conf = CONFIDENCE[v.confidence]
        const arrive = utcDay(v.start_at), leave = utcDay(v.end_at)
        return (
          <div key={v.id} className={styles.incident}>
            <div className={styles.incidentHead}>
              <span className={styles.incidentTitle}>
                <PortName p={v} />
                <PortCountry v={v} />
              </span>
              <span className={styles.period}>{stayWords(v.duration_hrs)}</span>
            </div>
            <div className={styles.incidentMeta}>
              <span className={styles.period} title={`Arrived ${utcTime(v.start_at)} UTC · left ${v.end_at ? `${utcTime(v.end_at)} UTC` : 'unknown'}`}>
                {arrive}{leave && leave !== arrive ? ` → ${leave}` : ''} UTC
              </span>
              <StopKind v={v} />
              {conf && <span className={styles.weakMatch} title={conf.title}>{conf.text}</span>}
              {onShowPlace && Number.isFinite(v.lat) && Number.isFinite(v.lon) && <>{' · '}
                <button type="button" className={styles.inlineLink} onClick={() => onShowPlace({ ...v, title: plainPortName(v), stop_kind_text: STOP_KIND[v.stop_kind]?.text, ship })} title={`Show this stop on the map (${v.lat.toFixed(4)}, ${v.lon.toFixed(4)})`}>map</button></>}
              {' · '}
              <a className={`${styles.sourceLink} ${styles.srcLink}`} href={`/ships/source/${v.last_source_record_id}`} target="_blank" rel="noopener noreferrer"
                title={`Global Fishing Watch port-visit event ${v.event_id} (${v.dataset_version || 'public-global-port-visits-events'}), exactly as received · ${publicLicense(src) || 'CC BY-NC 4.0'} — click for the raw record`}>GFW</a>
            </div>
          </div>
        )
      })}
      {visits.length < data.total && (
        <button type="button" className={styles.recordToggle} onClick={loadMore} disabled={more}>
          {more ? <LoadingInline kind="more" /> : `Show older visits (${(data.total - visits.length).toLocaleString()} more)`} <Chevron size={13} />
        </button>
      )}
      {err && data && <div className={styles.incidentMeta}>{err}</div>}
      <div className={styles.legendNoteText}>
        A stop is Global Fishing Watch’s reading of the ship’s AIS signal: it came within 3 km of a known anchorage, stopped, and left beyond 4 km.
        Docked = GFW marks the spot as a dock; at anchor = not a dock and 1 km or more offshore; alongside = not a known dock but within 1 km of shore (often an industrial pier).
        Dates are UTC. Port names come from the World Port Index when one of its ports lies within 4 km of the anchorage, otherwise from Global Fishing Watch’s anchorage names; where neither names it, GFW’s internal label is shown.
        {anch && <> “At anchor · name” = the stop’s position lies inside an official anchorage area (US: 33 CFR as digitised by NOAA and the Coast Guard; Canada: Fisheries and Oceans Canada’s list, as circles of each anchorage’s swing radius);
          “near” = within {anch.near_m} m of one. Non-designated = a Puget Sound anchorage the Coast Guard uses but never designated (boundary from a withdrawn 2017 proposal); older boundary = that regulation was amended after the map was made.</>}
        {skippedMmsis.length > 0 && <> Not counted: {plural(data.skipped.length, 'other AIS identity')} that Global Fishing Watch groups with this ship
          {skippedNames.length > 0 && <> (broadcasting as {skippedNames.join(', ')})</>} on MMSI {skippedMmsis.join(', ')}; these are usually its tenders or lifeboats.</>}
        {data.fetchedAt && <> Checked with Global Fishing Watch {utcTime(data.fetchedAt)} UTC.</>}
      </div>
      {src && (
        <div className={styles.legendNoteText}>
          Source: <a className={styles.sourceLink} href={src.homepage_url} target="_blank" rel="noopener noreferrer">Global Fishing Watch port-visit events</a>{' · '}
          {publicLicense(src) && <><a className={styles.sourceLink} href={src.license_url || src.homepage_url} target="_blank" rel="noopener noreferrer">{publicLicense(src)}</a>{' · '}</>}
          <a className={styles.sourceLink} href={src.attribution_url} target="_blank" rel="noopener noreferrer">{src.attribution_text}</a>
        </div>
      )}
      {anchSources.length > 0 && (
        <div className={styles.legendNoteText}>
          Anchorage areas: {anchSources.sort((a, b) => ANCHORAGE_SOURCE_IDS.indexOf(a.id) - ANCHORAGE_SOURCE_IDS.indexOf(b.id)).map((x, i) => (
            <span key={x.id}>{i > 0 && ' · '}<a className={styles.sourceLink} href={x.homepage_url} target="_blank" rel="noopener noreferrer" title={`${x.name}${publicLicense(x) ? ` — ${publicLicense(x)}` : ''}`}>{x.attribution_text}</a></span>
          ))}
        </div>
      )}
      {(data.nameSources || []).filter((x) => x.id !== 'gfw-port-visits' && !ANCHORAGE_SOURCE_IDS.includes(x.id)).length > 0 && (
        <div className={styles.legendNoteText}>
          Names: {(data.nameSources || []).filter((x) => x.id !== 'gfw-port-visits' && !ANCHORAGE_SOURCE_IDS.includes(x.id)).sort((a, b) => ['nga-wpi', 'gfw-anchorage-overrides', 'geonames-countries'].indexOf(a.id) - ['nga-wpi', 'gfw-anchorage-overrides', 'geonames-countries'].indexOf(b.id)).map((x, i) => (
            <span key={x.id}>{i > 0 && ' · '}<a className={styles.sourceLink} href={x.homepage_url} target="_blank" rel="noopener noreferrer" title={`${x.name}${publicLicense(x) ? ` — ${publicLicense(x)}` : ''}`}>{x.attribution_text}</a></span>
          ))}
        </div>
      )}
    </div>
  )
}

/** Latest name/flag/MMSI and the registry IMO, for headers and the pill. */
export function currentIdentity(vessel) {
  if (!vessel) return {}
  // Registry first (same rule as the search summaries in lib/ships/queries.js), then the latest from any source.
  const latest = (attr) => rowsFor(vessel.assertions, attr).sort((x, y) =>
    (y.evidence_class === 'registry') - (x.evidence_class === 'registry') || String(y.to || '9999').localeCompare(String(x.to || '9999')))[0]
  // The title: lib/ships/displayName.js (AIS padding cut, generic "US GOV VESSEL" labels after real names, one-letter typos
  // resolved), the same rule as search results.
  const name = pickDisplayName(rowsFor(vessel.assertions, 'name'))
  return { name, flag: latest('flag'), mmsi: latest('mmsi'),
    imo: rowsFor(vessel.assertions, 'imo').find((a) => a.evidence_class === 'registry') || latest('imo') }
}
