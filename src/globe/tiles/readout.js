/**
 * What the layers that are on show at one place: the facts /inmotion puts in its click popup.
 *
 * Every layer in src/systems/layerDefs.js carries its own popup wording (`popup` for a field read at a point,
 * `popupEvent` for a thing that was clicked). This asks each layer that is on, in /inmotion's order, and returns
 * the same sections: { head, big, alt, meta, links: [{ href, label }] }. The value comes from what is drawn:
 * the history frame on screen, the regional grid where it has taken over, the radar where it has.
 *
 * Built here, since they live inside /inmotion's page and not in a file of their own: the wording for named fires,
 * observed gas sources, smoke plumes and the radar reading. They follow SystemsApp.jsx.
 *
 * Not carried over: the AI paragraph, the fire-nearby line on gas layers, Carbon Mapper's plume image and
 * coverage check, the facility card's charts and neighbors.
 */
import popupCss from '../../systems/SystemsApp.module.css'
import { lonLatToVec3 } from '../scene/GlobeScene.js'

const D2R = Math.PI / 180
const src = (def) => ({ href: def.sourceUrl, label: `Source: ${def.sourceName} ↗` })
const short = (name) => (name.length > 13 ? `${name.slice(0, 12)}…` : name)
const day = (ms) => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

export function createReadout({ catalog, isOn, player, flow, points, riders, ground, mapbox, zoomNow }) {
  const cache = new Map()
  const once = (key, make) => { if (!cache.has(key)) cache.set(key, make().catch(() => null)); return cache.get(key) }
  const lib = () => once('lib', () => Promise.all([import('../../systems/windField.js'), import('../../systems/layerDefs.js'), import('../../systems/radarReadout.js'),
    import('../../systems/fireEventsOverlay.js'), import('../../systems/traceData.js')]).then(([wind, defs, radar, fire, trace]) => ({ wind, defs, radar, fire, trace })))
  const _a = lonLatToVec3(0, 0), _b = lonLatToVec3(0, 0)
  const nearest = (list, lon, lat, reachDeg, pos = (e) => [e.lng, e.lat]) => {
    lonLatToVec3(lon, lat, _a)
    let best = null, bestCos = Math.cos(reachDeg * D2R)
    for (const it of list) { const [x, y] = pos(it); const c = lonLatToVec3(x, y, _b).dot(_a); if (c >= bestCos) { bestCos = c; best = it } }
    return best
  }

  /** Sections for everything on at (lon, lat). `reachDeg`: how far from the point a marker may be and still count. */
  async function at(lon, lat, reachDeg = 0.6) {
    const L = await lib()
    if (!L) return []
    const out = []
    const push = (def, sec, links) => { if (sec) out.push({ layer: curName, head: sec.head, big: sec.big, alt: sec.alt, meta: sec.meta, ai: sec.ai, cardHtml: sec.cardHtml, fill: sec.fill, links: links || (sec.link ? [sec.link] : [src(def)]) }) }
    const hit = riders?.near(lon, lat, reachDeg) || null
    let curName = ''
    for (const layer of catalog) {
      if (!isOn(layer.id)) continue
      curName = layer.name
      const def = layer.def
      try {
        if (layer.id === 'hotspots') {
          const dot = hit?.dot?.properties
          if (dot) {                                       // one satellite detection, in /inmotion's own words (SystemsApp.jsx)
            const ageH = dot.t ? (Date.now() - dot.t) / 3.6e6 : null, mw = dot.frp
            push(def, {
              head: 'Flames seen here',
              big: ageH == null ? 'sometime in the last day' : ageH < 1 ? 'within the last hour' : ageH < 36 ? `about ${Math.round(ageH)} hours ago` : `${Math.round(ageH / 24)} days ago`,
              alt: mw >= 100 ? 'an intense burst of heat' : mw >= 25 ? 'strong heat' : mw >= 5 ? 'moderate heat' : 'a faint heat signal',
              meta: `Spotted by the ${dot.sat || 'VIIRS'} satellite, over about a 375-meter patch of ground.`,
            }, [{ href: 'https://firms.modaps.eosdis.nasa.gov/', label: 'Source: NASA FIRMS ↗' }])
            continue
          }
          const ev = hit?.event
          if (ev) {
            const days = ev.discovered_ms ? Math.max(1, Math.round((Date.now() - ev.discovered_ms) / 8.64e7)) : null
            const size = ev.acres > 0 ? `${ev.acres.toLocaleString()} acres burned` : ev.area_km2 > 8 ? `roughly ${Math.max(1, Math.round(ev.area_km2 * 0.386))} square miles of active fire` : 'Active fire'
            push(def, {
              head: L.fire.fireEventName(ev), big: size,
              alt: ev.contained != null ? `${ev.contained}% contained` : ev.type === 'incident' ? 'size not yet reported' : 'actively burning',
              meta: `${days ? `Started ${day(ev.discovered_ms)} (${days === 1 ? 'its first day' : `day ${days}`}). ` : ''}${ev.type === 'incident' ? 'Satellites have not seen active flames here in the past day.' : `Satellites are still seeing active flames (${(ev.n || 0).toLocaleString()} detections in the past day).`}`,
            }, [ev.name_src === 'nifc' ? { href: hit.rider.url, label: 'Official data: NIFC ↗' } : { href: 'https://firms.modaps.eosdis.nasa.gov/', label: 'Source: NASA FIRMS ↗' }])
            continue
          }
          const list = points.eventsOf?.('hotspots') || (await once('fires', () => def.load()))?.events || []
          const e = nearest(list, lon, lat, reachDeg)
          if (e) push(def, def.popupEvent(e), [{ href: 'https://firms.modaps.eosdis.nasa.gov/', label: 'Source: NASA FIRMS ↗' }])
          continue
        }
        if (layer.id === 'storms') {
          const st = (await once('storms', () => def.load()))?.events || []
          const s = nearest(st, lon, lat, Math.max(reachDeg, 1.5))
          if (s) push(def, def.popupEvent(s, {}), [{ href: s.advisory_url || def.sourceUrl, label: `Source: ${s.agency_name || def.sourceName} ↗` }])
          continue
        }
        if (layer.id === 'emissions') {
          // /inmotion's own facility card (traceCard.js): header and chart at once, the rest once its record loads
          const ev = await mapbox.traceEvent?.(lon, lat, reachDeg)
          if (ev) {
            const p = def.popupEvent(ev)
            const card = await import('../../systems/traceCard.js')
            const bodyId = (p.cardHtml.match(/id="(trace-card-[^"]+)"/) || [])[1]
            push(def, { ...p, fill: (root, changed) => card.traceCardBody(ev).then((res) => {
              const el = bodyId && root.querySelector(`[id="${bodyId}"]`)
              if (!el) return
              if (!res) { el.innerHTML = ''; changed(); return }
              el.innerHTML = res.body
              const rest = el.closest('[data-trace-card]')?.querySelector('[data-trace-rest]'); if (rest) rest.innerHTML = res.rest
              const ident = el.closest('[data-trace-card]')?.querySelector('[data-trace-ident]'); if (ident) ident.innerHTML = res.ident
              changed()
            }).catch(() => {}) }, [{ href: 'https://climatetrace.org/', label: 'Source: Climate TRACE ↗' }])
          }
          continue
        }
        if (layer.kind === 'flow') {
          const s = flow.fieldOf?.(layer.id)?.sample(lon, lat)
          if (s) push(def, def.popup(s, flow.fieldOf(layer.id).meta))
          continue
        }
        if (layer.kind !== 'grid') continue                       // pictures (clouds, vegetation loss, fungi, ship tracks): no reading
        // an observed source under the point comes first, as on /inmotion
        if (hit?.row && hit.rider.gas === layer.id) {
          const r = hit.row, mars = hit.rider.mars, gas = layer.id === 'co2' ? 'CO₂' : 'methane'
          const name = mars ? r[10] : r[6]
          push(def, {
            head: name ? `${gas[0].toUpperCase()}${gas.slice(1)} source: ${name}` : `Observed ${gas} source`,
            big: r[2] > 0 ? `${Math.round(r[2]).toLocaleString()} kg per hour` : 'rate not reported',
            alt: r[3] > 0 ? `± ${Math.round(r[3]).toLocaleString()} kg per hour` : (r[5] || 'sector not reported'),
            meta: `${mars ? 'Detected by satellite and reported by the UN methane alert system (UNEP MARS)' : 'Seen from aircraft and satellites by Carbon Mapper'}${r[4] ? `, last on ${day(r[4])}` : ''}. An area with no marker has not been surveyed; it is not known to be clean.`,
          }, [{ href: hit.rider.url, label: `Source: ${hit.rider.text} ↗` }])
        }
        // the regional grid where it has taken over (ground-level smoke, the Salish Sea forecast)
        const g = ground?.sample(layer.id, lon, lat)
        if (g) {
          let extra = null
          if (def.extraGrid) { const x = await once(`extra:${layer.id}`, () => L.wind.loadGridField(def.extraGrid.dataset, def.extraGrid.expectKind)); extra = x?.sampleScalar(lon, lat) || null }
          push(def, def.ground.popup(g.sample, g.meta, extra), [{ href: def.ground.sourceUrl, label: `Source: ${def.ground.sourceName} ↗` }])
          continue
        }
        // the US radar where it is what is drawn
        if (layer.companion && mapbox.pictureNow) {
          const tier = mapbox.pictureTiers(layer.companion.id)[0], now = mapbox.pictureNow(layer.companion.id)[0]
          if (tier && now?.url && zoomNow() >= (tier.minzoom ?? 0) && L.defs.tierSees(tier, lat, lon)) {
            const rd = await L.radar.readRadarAt(now.url, lon, lat, now.maxzoom ?? 7)
            const fmt = (v) => (v < 1 ? v.toFixed(2) : v < 10 ? v.toFixed(1) : Math.round(v).toString())
            const band = rd && !rd.dry ? (rd.hi == null ? `over ${fmt(rd.lo)} mm/h` : `${fmt(rd.lo)} to ${fmt(rd.hi)} mm/h`) : null
            const mid = rd && !rd.dry ? (rd.hi == null ? rd.lo : (rd.lo + rd.hi) / 2) : 0
            push(def, {
              head: !rd ? 'Radar reading unavailable' : rd.dry ? 'No rain on radar' : `${(def.words.find((w) => mid < w.max) || def.words[def.words.length - 1]).label} on radar`,
              big: band || (rd?.dry ? 'under 0.1 mm/h' : 'no reading'), alt: band ? `${(mid / 25.4).toFixed(2)} in/h` : 'NOAA ground radar',
              meta: 'US ground radar and gauges (NOAA MRMS, 1 km). The rate is the color band the radar image shows at this spot.',
            }, [{ href: layer.companion.def.sourceUrl, label: 'Source: NOAA MRMS ↗' }])
            continue
          }
        }
        // the history frame on screen
        const tape = player.tapeOf(layer.id), sample = tape?.sampleScalar(lon, lat)
        if (!sample) continue
        const flight = def.flight ? flow.fieldOf?.(`${layer.id}:flight`)?.sample(lon, lat) : null
        push(def, def.popup(sample, tape.metaAt(), flight || null))
        // smoke the analysts saw overhead
        if (layer.id === 'smoke') {
          const p = mapbox.geoAt?.('smokeplumes', lon, lat)
          if (p) push(def, { head: 'Smoke overhead', big: `${p.density[0].toUpperCase()}${p.density.slice(1)} smoke`, alt: 'seen in satellite imagery',
            meta: 'NOAA analysts traced this plume from live satellite photos. It describes smoke in the air overhead, not necessarily what you would breathe at the ground.' },
          [{ href: 'https://www.ospo.noaa.gov/products/land/hms.html', label: 'Source: NOAA HMS ↗' }])
        }
      } catch (e) { console.warn(`[globe] no reading for ${layer.id}:`, e) }
    }
    return out
  }

  /** The same, as an item the viewer's card can show: null when nothing that is on has a reading there. */
  async function cardAt(lon, lat, reachDeg) {
    const sections = await at(lon, lat, reachDeg)
    if (!sections.length) return null
    const where = `${Math.abs(lat).toFixed(2)}°${lat < 0 ? 'S' : 'N'}, ${Math.abs(lon).toFixed(2)}°${lon < 0 ? 'W' : 'E'}`
    const first = sections[0].links?.[0]
    return {
      id: `reading:${lon.toFixed(3)},${lat.toFixed(3)}`, reading: true, sections,
      // /inmotion's popup itself, for the page's card, the headset's card and the dome's tag
      popup: popupHtml(sections, where), popupWide: sections.some((x) => x.cardHtml),
      mount: (root, changed = () => {}) => { let live = true; fillPopup(root, sections, lon, lat, () => { if (live) changed() }); return () => { live = false } },
      geometry: { type: 'Point', coordinates: [lon, lat] },
      properties: {
        label: sections[0].head, value: null, color: '#93c5fd',
        // rows for the headset card and the dome tag, which have room for a short name and a line or two
        details: [...sections.map((s, i) => ({ name: short(s.layer), value: i ? `${s.big} · ${s.head}` : [s.big, s.alt].filter(Boolean).join(' · ') })), { name: 'Where', value: where }],
        source_text: (first?.label || '').replace(/^(Source|Official data): /, '').replace(/ ↗$/, ''), source_url: first?.href || '',
      },
    }
  }
  return { at, cardAt }
}

// ─── /inmotion's popup, in /inmotion's own markup and styles ─────────────────
// The website builds this inside its click handler (SystemsApp.jsx, sectionHtml), which cannot be imported, so the
// same few lines are repeated here with the website's stylesheet. Keep the two alike.
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
function popupHtml(sections, where) {
  const wide = sections.some((p) => p.cardHtml)
  const one = (p) => p.cardHtml ? `<div class="${popupCss.popupSection}">${p.cardHtml}</div>` : `<div class="${popupCss.popupSection}">` +
    `<div class="${popupCss.popupHead}">${esc(p.head)}</div>` +
    `<div class="${popupCss.popupSpeed}">${esc(p.big)}${p.alt ? ` <span>(${esc(p.alt)})</span>` : ''}</div>` +
    (p.meta ? `<div class="${popupCss.popupMeta}">${esc(p.meta)}</div>` : '') +
    (p.links?.length ? `<div class="${popupCss.popupMeta}">${p.links.map((l) => `<a href="${esc(l.href)}" target="_blank" rel="noopener noreferrer">${esc(l.label)}</a>`).join(' · ')}</div>` : '') +
    '</div>'
  // as on the website: a facility card carries its own sourced context, every other popup gets the AI paragraph
  return `<div class="${popupCss.popup}" style="max-height:none;overflow:visible">${sections.map(one).join('')}` +
    (wide ? '' : `<div class="${popupCss.popupAnalysis}" data-sys-ai>Adding context…</div>`) +
    `<div class="${popupCss.popupSection}"><div class="${popupCss.popupMeta}">${esc(where)}</div></div></div>`
}

const b64url = (t) => btoa(unescape(encodeURIComponent(t))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const explained = new Map()          // the facts asked → the answer, so one popup shown on two screens asks once
/** What arrives after the popup is on screen: a facility card's body, and the AI context paragraph (/api/systems-explain). */
function fillPopup(root, sections, lon, lat, changed) {
  for (const p of sections) p.fill?.(root, changed)
  const el = root.querySelector('[data-sys-ai]')
  if (!el) return
  const lat2 = Math.round(lat * 100) / 100, lng2 = Math.round(lon * 100) / 100
  const ask = async () => {
    const mask = await import('../../systems/landMask.js')
    const bits = mask.getLandMaskSync() || await mask.loadLandMask().then(() => mask.getLandMaskSync()).catch(() => null)
    const facts = {
      v: 1, mode: 'popup', time_utc: `${new Date(Math.floor(Date.now() / 3.6e6) * 3.6e6).toISOString().slice(0, 13)}:00Z`,
      point: { label: `${Math.abs(lat2)}°${lat2 < 0 ? 'S' : 'N'}, ${Math.abs(lng2)}°${lng2 < 0 ? 'W' : 'E'}`, lat: lat2, lng: lng2,
        surface: bits && !mask.isLand(bits, lon, lat) ? 'open water (from basemap water polygons)' : 'land or nearshore' },
      layers: sections.map((p) => ({ what: p.head, value: `${p.big} (${p.alt})`, detail: p.ai || p.meta })),
    }
    const key = b64url(JSON.stringify(facts))
    if (!explained.has(key)) explained.set(key, fetch(`/api/systems-explain?v=3&f=${key}`).then(async (r) => { const j = await r.json().catch(() => ({})); return r.ok && j.text ? j.text : null }).catch(() => null))
    const [text, fmt] = await Promise.all([explained.get(key), import('../../systems/aiFormat.js')])
    if (text) { el.innerHTML = fmt.formatAiText(text, { headers: false }); el.classList.add(popupCss.popupAnalysisDone) } else el.remove()
    changed()
  }
  ask().catch(() => { el.remove(); changed() })
}
