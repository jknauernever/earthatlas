/**
 * Hidden live view for /ships (Josh 2026-10-18): earthatlas.org/ships?live=1 shows where every ship our aisstream.io
 * recorder hears in the Salish Sea box is now (its newest AIS report), like /whalewatch's LIVE. No button or link yet.
 *
 * Data: the recorder's snapshot (scripts/ships/aisstream/recorder.mjs → Blob ships/live/salish-v6.json, rewritten every
 * 60 s; one row per MMSI from every live source it records — aisstream.io AIS and Washington State Ferries' own positions —
 * the newest position winning, from the last 24 h, with 60-minute trails for ships under way; ferries carry route,
 * terminals and ETA). Polled every minute
 * while the tab is visible. Shown: ships reported in the last SHOW_H hours, colored by their kind in our ships database
 * (lib/ships/liveBriefs.js, Josh 2026-10-19), else by the AIS ship type they broadcast (the same kinds as the track filter), arrows for ships under way (pointing along heading, or course when no heading),
 * dots for the rest, fainter the older the report. Hover: name, kind, flag, IMO, owner / operator from our records (each with
 * its source), speed, heading, how long ago, source. Click: the
 * ship's card (openShipRef, the track click's opener). Localhost falls back to public/dev-data/aisstream-live.json.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import mapboxgl from 'mapbox-gl'
import { TRACK_KINDS } from './TrackControls.jsx'
import { liveSource, LIVE_AIS_CREDIT_HTML, OPENWATERS_LICENSE_URL } from './liveSources.js'

const LIVE_URL = 'https://fxj3imydg9misw9w.public.blob.vercel-storage.com/ships/live/salish-v6.json'
const LIVE_DEV_URL = '/dev-data/aisstream-live.json'
const AISSTREAM = 'https://aisstream.io'
const WSF = 'https://wsdot.wa.gov/travel/washington-state-ferries'
const POLL_MS = 60_000
const SHOW_H = 2              // ships reported in the last 2 hours ("where ships are now")
const MOVING_KN = 1
const SRC = 'live-ships', TRAILS = 'live-ships-trails', ARROW = 'live-ships-arrow', DOT = 'live-ships-dot', TRAIL = 'live-ships-trail'
// Each recorded position on a trail, as a dot (Josh 2026-10-18: see the observations behind a line that crosses land).
const TRAIL_PTS = 'live-ships-trail-pts', TRAIL_PT = 'live-ships-trail-pt'
// Categorical colors, readable on the satellite basemap.
export const LIVE_KIND_COLOR = { cargo: '#60a5fa', tanker: '#f87171', passenger: '#c084fc', fishing: '#34d399', tug: '#fb923c',
  pleasure: '#f472b6', other: '#e5e7eb', unknown: '#9ca3af' }
const KIND_LABEL = Object.fromEntries(TRACK_KINDS)
// Washington State Ferries (positions from WSF's own feed): their own color, and slightly larger arrows, dots and trails.
export const FERRY_COLOR = '#facc15'
const FERRY_LABEL = 'Washington State Ferries'
// AIS ship & cargo code → kind (scripts/ships/bake-ais/build_tracks.py KIND_SQL).
function kindOf(v) {
  if (!v) return 'unknown'
  if ([30, 1001, 1002].includes(v)) return 'fishing'
  if ([31, 32, 52, 1023, 1025].includes(v)) return 'tug'
  if ([36, 37, 1019].includes(v)) return 'pleasure'
  if ([40, 1012, 1013, 1014, 1015].includes(v) || (v >= 60 && v <= 69)) return 'passenger'
  if ((v >= 70 && v <= 79) || [1003, 1004, 1016].includes(v)) return 'cargo'
  if ((v >= 80 && v <= 89) || [1017, 1024].includes(v)) return 'tanker'
  return 'other'
}
const esc = (x) => String(x ?? '').replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]))
const fmtAgo = (s) => (s < 90 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : `${Math.round(s / 360) / 10} h ago`)
const fmtClock = (ms) => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Los_Angeles', timeZoneName: 'short' })
const pad3 = (d) => String(Math.round(d) % 360).padStart(3, '0')

const fmtT = (ms) => (ms ? new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Los_Angeles' }) : null)
function ferryLine(x) {
  if (!x) return ''
  const leg = x.from && x.to ? `${esc(x.from)} → ${esc(x.to)}` : x.from ? `At ${esc(x.from)}` : ''
  const late = x.schedDep && x.leftDock ? Math.round((x.leftDock - x.schedDep) / 60000) : null
  const bits = [leg, x.eta ? `ETA ${fmtT(x.eta)}` : null, late != null ? (late > 0 ? `left ${late} min late` : 'left on time') : null].filter(Boolean)
  return bits.length ? `<br>${bits.join(' · ')}` : ''
}
// Our records' sources, short enough for a hover (the ship's card has each in full, with links).
const SHORT_SOURCE = { 'fcc-uls-ship': 'FCC', 'gfw-vessel-identity': 'Global Fishing Watch', 'gfw-4wings-ais': 'Global Fishing Watch', 'marinecadastre-ais': 'NOAA AIS', wikidata: 'Wikidata',
  'tc-vessel-registry': 'Transport Canada', 'uscg-psix': 'USCG', 'wikimedia-commons': 'Wikimedia Commons', 'emsa-thetis-mrv': 'EU MRV' }
const srcName = (id, names) => SHORT_SOURCE[id] || names?.[id] || id
const role = (x) => String(x.v).replace(/\s*\(Q\d+\)$/, '')
// What our ships database says about this ship (liveBriefs): its kind, flag, IMO and owner / operator, each with its source.
function recordHTML(b, names) {
  if (!b) return ''
  const f = b.f || {}
  const muted = (t) => `<span style="color:#4b5563">${t}</span>`
  const kind = b.c === 'other_unspecified' ? null : b.cl || b.gl
  const line1 = [kind && `<b>${esc(kind)}</b> ${muted(`(${esc([...new Set(b.ts.map((s) => srcName(s, names)))].join(', '))})`)}`,
    f.flag && `${esc(f.flag.v)} flag ${muted(`(${esc(srcName(f.flag.s, names))})`)}`,
    f.imo && `IMO ${esc(f.imo.v)} ${muted(`(${esc(srcName(f.imo.s, names))})`)}`].filter(Boolean)
  const owner = f.registered_owner || f.registry_owner || f.owner
  const people = [owner && `Owner ${esc(role(owner))} ${muted(`(${esc(srcName(owner.s, names))})`)}`,
    f.operator && `Operator ${esc(role(f.operator))} ${muted(`(${esc(srcName(f.operator.s, names))})`)}`,
    !owner && !f.operator && f.radio_licensee && `Radio licensee ${esc(role(f.radio_licensee))} ${muted(`(${esc(srcName(f.radio_licensee.s, names))})`)}`].filter(Boolean)
  return [line1.join(' · '), ...people].filter(Boolean).join('<br>') + '<br>'
}
// Our records' kind wins (Min Zidell: AIS type 57 "Other", our records: Tug / tow), except a bare "Other, type not known"
// over a more specific broadcast type (Emery Zidell: AIS 80 Tanker; our only kind is GFW's "Other").
const vague = (b) => !b?.k || b.c === 'other_unspecified'
function liveKind(b, vtype) {
  const ais = kindOf(vtype)
  return vague(b) && (ais !== 'unknown' || !b?.k) ? ais : b.k
}
function tipHTML(p, briefs) {
  const b = briefs?.briefs?.[p.mmsi]
  const kind = p.isFerry === 1 ? FERRY_LABEL : KIND_LABEL[kindOf(p.vtype)] || 'Not reported'
  const x = p.ferry ? JSON.parse(p.ferry) : null
  const motion = p.moving ? `${Number(p.sog).toFixed(1)} kn · heading ${pad3(p.dir)}°`
    : `<span style="color:#4b5563">${p.sog != null ? `${Number(p.sog).toFixed(1)} kn` : 'Speed not reported'} (not under way)</span>`
  return `<div style="padding:6px 10px;color:#111827;font-size:12px;line-height:1.45">`
    + `<b>${esc(p.name || 'Name not broadcast')}</b><br>${recordHTML(b, briefs?.sources)}<span style="color:#4b5563">${b ? 'Broadcasts ' : ''}${esc(kind)} (AIS type${p.vtype ? ` ${p.vtype}` : ' not reported'}) · MMSI ${p.mmsi}</span><br>`
    + `<b style="color:#047857">Live</b>, reported ${fmtAgo(p.ageS)} (${fmtClock(p.t * 1000)})${ferryLine(x)}<br>${motion}<br>`
    + `<span style="color:#4b5563">Source: ${liveSource(p.src).name} · click for the ship’s card</span></div>`
}

// A white arrow (pointing north) for an SDF icon, recolored per kind by the layer.
function arrowImage() {
  const s = 48, c = document.createElement('canvas'); c.width = c.height = s
  const g = c.getContext('2d')
  g.fillStyle = '#fff'; g.beginPath(); g.moveTo(s / 2, 3); g.lineTo(s - 9, s - 6); g.lineTo(s / 2, s - 15); g.lineTo(9, s - 6); g.closePath(); g.fill()
  return g.getImageData(0, 0, s, s)
}

export default function LiveShips({ map, mapReady, styleVersion, openShipRef, tipClass, registerPicker }) {
  const tipRef = useRef(null)
  // Clicks go through /ships' What's here list (registerPicker): each live ship under the click, one row per ship.
  useEffect(() => {
    if (!map || !mapReady || !registerPicker) return
    return registerPicker('live', (e) => {
      const layers = [ARROW, DOT].filter((l) => map.getLayer(l))
      if (!layers.length) return []
      const seen = new Set()
      return map.queryRenderedFeatures([[e.point.x - 5, e.point.y - 5], [e.point.x + 5, e.point.y + 5]], { layers })
        .filter((f) => { if (seen.has(f.properties.mmsi)) return false; seen.add(f.properties.mmsi); return true })
        .map((f) => {
          const p = f.properties
          return { layer: f.layer.id, ship: Number(p.mmsi), label: p.name || `MMSI ${p.mmsi}`, color: p.color,
            kind: `Live${p.isFerry === 1 ? `, ${FERRY_LABEL}` : p.kind && KIND_LABEL[p.kind] ? `, ${KIND_LABEL[p.kind].toLowerCase()}` : ''}, reported ${fmtAgo(p.ageS)}`,
            open: () => { tipRef.current?.remove(); openShipRef?.current?.(p.mmsi, p.t, new Date(p.t * 1000).toISOString().slice(0, 7)) } }
        })
    })
  }, [map, mapReady, registerPicker, openShipRef])
  const [snap, setSnap] = useState(null)
  // Our records for the ships on screen (lib/ships/liveBriefs.js), fetched once per MMSI per page view, 500 at a time.
  const [briefs, setBriefs] = useState({ briefs: {}, sources: {} })
  const asked = useRef(new Set())
  const briefsRef = useRef(briefs)
  briefsRef.current = briefs
  useEffect(() => {
    const want = (snap?.ships || []).map((r) => String(r[0])).filter((m) => !asked.current.has(m))
    if (!want.length) return
    for (const m of want) asked.current.add(m)
    for (let i = 0; i < want.length; i += 500) {
      fetch(`${import.meta.env.DEV ? '/__prodread' : ''}/api/ships?op=liveBriefs`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mmsis: want.slice(i, i + 500) }) })
        .then((r) => (r.ok ? r.json() : null))
        .then((r) => { if (r?.briefs) setBriefs((b) => ({ briefs: { ...b.briefs, ...r.briefs }, sources: { ...b.sources, ...r.sources } })) })
        .catch(() => {})
    }
  }, [snap])
  const [nowS, setNowS] = useState(() => Math.floor(Date.now() / 1000))
  useEffect(() => {
    let stop = false
    const load = async () => {
      if (document.hidden) return
      setNowS(Math.floor(Date.now() / 1000))
      let s = await fetch(LIVE_URL).then((r) => (r.ok ? r.json() : null)).catch(() => null)
      if (!s && import.meta.env.DEV) s = await fetch(LIVE_DEV_URL).then((r) => (r.ok ? r.json() : null)).catch(() => null)
      if (!stop && s?.ships) setSnap(s)
    }
    load()
    const id = setInterval(load, POLL_MS)
    const onVis = () => { if (!document.hidden) load() }
    document.addEventListener('visibilitychange', onVis)
    return () => { stop = true; clearInterval(id); document.removeEventListener('visibilitychange', onVis) }
  }, [])

  const data = useMemo(() => {
    const points = [], trails = [], trailPts = [], byKind = {}
    // A ferry by VESSEL, not by row: every MMSI WSF has reported (snapshot fleets.wsf), whichever source has its newest position.
    const wsfFleet = new Set(snap?.fleets?.wsf || [])
    for (const [mmsi, t, lon, lat, sog, cog, heading, , , name, vtype, , src] of snap?.ships || []) {
      const ageS = nowS - t
      if (ageS > SHOW_H * 3600) continue
      const kind = liveKind(briefs.briefs[String(mmsi)], vtype)
      const moving = (sog ?? 0) >= MOVING_KN
      const ferry = src === 'wsf' || wsfFleet.has(mmsi)
      const color = ferry ? FERRY_COLOR : LIVE_KIND_COLOR[kind]
      byKind[ferry ? 'wsf' : kind] = (byKind[ferry ? 'wsf' : kind] || 0) + 1
      points.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] },
        properties: { mmsi, t, sog, dir: heading ?? cog ?? 0, moving: moving ? 1 : 0, kind, color, isFerry: ferry ? 1 : 0, name: name || '', vtype: vtype || 0, ageS,
          src: src || 'aisstream', ...(snap.extras?.[mmsi] ? { ferry: JSON.stringify(snap.extras[mmsi]) } : {}) } })
      const tr = moving ? snap.trails?.[mmsi] : null
      if (tr?.length >= 2) {
        trails.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: tr.map((q) => [q[0], q[1]]) }, properties: { color, isFerry: ferry ? 1 : 0, name: name || `MMSI ${mmsi}`, n: tr.length, t0: tr[0][2] ?? null, t1: tr[tr.length - 1][2] ?? null } })
        tr.forEach((q, i) => trailPts.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [q[0], q[1]] },
          properties: { color, name: name || `MMSI ${mmsi}`, t: q[2] ?? null, i: i + 1, n: tr.length } }))
      }
    }
    return { points, trails, trailPts, byKind }
  }, [snap, nowS, briefs])

  // Layers (re-added after a basemap swap: styleVersion).
  useEffect(() => {
    if (!map || !mapReady) return
    if (!map.getSource(SRC)) {
      if (!map.hasImage('live-arrow')) map.addImage('live-arrow', arrowImage(), { sdf: true, pixelRatio: 2 })
      map.addSource(TRAILS, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      map.addSource(TRAIL_PTS, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      map.addSource(SRC, { type: 'geojson', data: { type: 'FeatureCollection', features: [] },
        attribution: `Live ships: AIS from ${LIVE_AIS_CREDIT_HTML} and ferry positions from <a href="https://wsdot.wa.gov/travel/washington-state-ferries" target="_blank" rel="noopener">Washington State Ferries</a>, recorded by EarthAtlas` })
      const fade = ['interpolate', ['linear'], ['get', 'ageS'], 0, 1, 1800, 0.85, SHOW_H * 3600, 0.4]
      map.addLayer({ id: TRAIL, type: 'line', source: TRAILS, layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 7, ['case', ['==', ['get', 'isFerry'], 1], 1.8, 1], 12, ['case', ['==', ['get', 'isFerry'], 1], 4, 2.5]], 'line-opacity': 0.75 } })
      map.addLayer({ id: TRAIL_PT, type: 'circle', source: TRAIL_PTS, minzoom: 10,
        paint: { 'circle-color': ['get', 'color'], 'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 2, 14, 3.5],
          'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1 } })
      map.addLayer({ id: DOT, type: 'circle', source: SRC, filter: ['!=', ['get', 'moving'], 1],
        paint: { 'circle-color': ['get', 'color'], 'circle-radius': ['interpolate', ['linear'], ['zoom'], 7, ['case', ['==', ['get', 'isFerry'], 1], 3.2, 2.2], 12, ['case', ['==', ['get', 'isFerry'], 1], 6.5, 4.5]],
          'circle-stroke-color': '#0a0e17', 'circle-stroke-width': 1, 'circle-opacity': fade, 'circle-stroke-opacity': fade } })
      map.addLayer({ id: ARROW, type: 'symbol', source: SRC, filter: ['==', ['get', 'moving'], 1],
        layout: { 'icon-image': 'live-arrow', 'icon-rotate': ['get', 'dir'], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true,
          'icon-ignore-placement': true, 'symbol-sort-key': ['get', 'isFerry'],
          'icon-size': ['interpolate', ['linear'], ['zoom'], 7, ['case', ['==', ['get', 'isFerry'], 1], 0.62, 0.45], 12, ['case', ['==', ['get', 'isFerry'], 1], 1.15, 0.85]] },
        paint: { 'icon-color': ['get', 'color'], 'icon-halo-color': '#0a0e17', 'icon-halo-width': 1.2, 'icon-opacity': fade } })
      const tip = new mapboxgl.Popup({ closeButton: false, closeOnClick: false, offset: 10, className: tipClass, maxWidth: '280px' })
      map.on('mousemove', TRAIL_PT, (e) => {
        const f = e.features[0]
        if (!f) return
        const q = f.properties
        tip.setLngLat(f.geometry.coordinates).setHTML(`<div style="padding:6px 10px;color:#111827;font-size:12px;line-height:1.45"><b>${String(q.name).replace(/[<>&]/g, '')}</b>`
          + `<br>Recorded position ${q.i} of ${q.n}${q.t ? ` · ${fmtClock(q.t * 1000)}` : ''}<br><span style="color:#4b5563">${f.geometry.coordinates[1].toFixed(5)}, ${f.geometry.coordinates[0].toFixed(5)} · aisstream.io</span></div>`).addTo(map)
      })
      map.on('mouseleave', TRAIL_PT, () => tip.remove())
      // The trail line itself: whose, and the span it covers (the dots, from zoom 10, give each position)
      map.on('mousemove', TRAIL, (e) => {
        const f = e.features[0]
        if (!f || map.queryRenderedFeatures(e.point, { layers: [TRAIL_PT, ARROW, DOT].filter((l) => map.getLayer(l)) }).length) return
        const q = f.properties
        tip.setLngLat(e.lngLat).setHTML(`<div style="padding:6px 10px;color:#111827;font-size:12px;line-height:1.45"><b>${String(q.name).replace(/[<>&]/g, '')}</b>`
          + `<br>Recent trail · ${q.n} recorded positions${q.t0 && q.t1 ? `<br>${fmtClock(q.t0 * 1000)} – ${fmtClock(q.t1 * 1000)}` : ''}<br><span style="color:#4b5563">Live AIS: aisstream.io and Open Waters AIS</span></div>`).addTo(map)
      })
      map.on('mouseleave', TRAIL, () => tip.remove())
      for (const id of [ARROW, DOT]) {
        map.on('mousemove', id, (e) => {
          map.getCanvas().style.cursor = 'pointer'
          const f = e.features[0]
          if (f) tip.setLngLat(f.geometry.coordinates).setHTML(tipHTML(f.properties, briefsRef.current)).addTo(map)
        })
        map.on('mouseleave', id, () => { map.getCanvas().style.cursor = ''; tip.remove() })
      }
      tipRef.current = tip
    }
    map.getSource(TRAILS).setData({ type: 'FeatureCollection', features: data.trails })
    map.getSource(TRAIL_PTS).setData({ type: 'FeatureCollection', features: data.trailPts })
    map.getSource(SRC).setData({ type: 'FeatureCollection', features: data.points })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, mapReady, styleVersion, data])

  const updated = snap?.generated ? Date.parse(snap.generated) : null
  const narrow = typeof window !== 'undefined' && window.innerWidth < 768
  const kinds = [['wsf', FERRY_LABEL], ...TRACK_KINDS].filter(([k]) => data.byKind[k])
  return (
    // Beside the left panel on desktop (it is ~330 px wide); full width under the top bar on phones.
    <div style={{ position: 'absolute', top: 64, ...(narrow ? { left: 16, right: 16 } : { left: 344, maxWidth: 'min(560px, calc(100vw - 620px))' }), zIndex: 5,
      background: 'rgba(10,14,23,0.88)', color: '#e5e7eb', borderRadius: 10, padding: '8px 12px', fontSize: 12, lineHeight: 1.45,
      boxShadow: '0 2px 10px rgba(0,0,0,0.35)', pointerEvents: 'auto' }}>
      <div>
        <b style={{ color: '#fbbf24', letterSpacing: 0.5 }}>LIVE</b>{' '}
        {snap ? <>{data.points.length.toLocaleString('en-US')} ships reported in the last {SHOW_H} hours · arrows are under way ·{' '}
          <a href={AISSTREAM} target="_blank" rel="noopener noreferrer" style={{ color: '#93c5fd' }}>aisstream.io</a> and{' '}
          <a href={OPENWATERS_LICENSE_URL} target="_blank" rel="noopener noreferrer" style={{ color: '#93c5fd' }}>Open Waters AIS</a> live AIS and{' '}
          <a href={WSF} target="_blank" rel="noopener noreferrer" style={{ color: '#93c5fd' }}>Washington State Ferries</a>, updated {fmtClock(updated)}</>
          : 'Loading live AIS…'}
      </div>
      {kinds.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '2px 10px', marginTop: 4 }}>
          {kinds.map(([k, label]) => (
            <span key={k} style={{ whiteSpace: 'nowrap' }}>
              <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 4, background: k === 'wsf' ? FERRY_COLOR : LIVE_KIND_COLOR[k], marginRight: 4 }} />
              {label} {data.byKind[k]}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}
