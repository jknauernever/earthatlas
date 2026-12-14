/**
 * The test hub: /:subsite/lab (for quakes, /quakes/lab). One page to bookmark, on the Mac and in the headset
 * browser. It leads with the link under active development for each subsite; older versions and variations
 * are a small list at the bottom. The page also says which build is running and whether this browser
 * reports WebXR. Unlisted for good: noindex, never in the sitemap, linked from nowhere.
 * How to use it: docs/VR_DOME_TESTING.md.
 */
import { useEffect, useState } from 'react'
import { useUnlisted } from './useUnlisted.js'
import { readInputReport } from './outputs/xrInput.js'
import s from './Globe.module.css'

/* global __EA_BUILD__ */
const BUILD = typeof __EA_BUILD__ === 'string' ? __EA_BUILD__ : 'unknown'

/** Does this browser offer an immersive VR session? 'checking' | 'yes' | 'no' | 'none' (no WebXR at all). */
function useWebXR() {
  const [state, setState] = useState('checking')
  useEffect(() => {
    let live = true
    if (!navigator.xr?.isSessionSupported) { setState('none'); return undefined }
    navigator.xr.isSessionSupported('immersive-vr').then((ok) => { if (live) setState(ok ? 'yes' : 'no') }).catch(() => { if (live) setState('no') })
    return () => { live = false }
  }, [])
  return state
}

/** What the last VR session on this browser was given to work with (outputs/xrInput.js keeps it). Re-read on return to the page. */
function useInputReport() {
  const [report, setReport] = useState(readInputReport)
  useEffect(() => {
    const read = () => setReport(readInputReport())
    window.addEventListener('pageshow', read); window.addEventListener('focus', read); document.addEventListener('visibilitychange', read)
    return () => { window.removeEventListener('pageshow', read); window.removeEventListener('focus', read); document.removeEventListener('visibilitychange', read) }
  }, [])
  return report
}
const INPUT_NAMES = { controller: 'Controller', hand: 'Tracked hand', pinch: 'Pinch (transient pointer)' }
// One line per kind of input: left and right share a line, and only the first profile name is shown (a Quest
// reports a long list of fallbacks for each).
const SIDES = ['left', 'right', 'none']
const groupInputs = (list) => {
  const groups = new Map()
  for (const i of list) {
    const g = groups.get(i.kind) || { ...i, sides: new Set() }
    g.sides.add(i.handedness)
    groups.set(i.kind, g)
  }
  return Array.from(groups.values())
}
const inputLine = (g) => {
  const sides = SIDES.filter((s) => g.sides.has(s) && s !== 'none')
  return `${INPUT_NAMES[g.kind] || g.kind}, ${sides.length ? sides.join(' and ') : 'no left or right reported'}`
}
const inputDetail = (i) => `${i.mode}${i.sticks ? ', sticks' : ''}${i.joints ? ', finger joints' : ''}${i.grip ? '' : ', no grip position'}${i.profiles.length ? `, ${i.profiles[0]}` : ''}`

export default function LabPage({ layer }) {
  const d = layer.descriptor
  useUnlisted(`${d.title} VR and dome test hub | EarthAtlas`)
  const xr = useWebXR()
  const inputs = useInputReport()
  const [fps, setFps] = useState(false)
  const withFps = (href) => (fps ? `${href}${href.includes('?') ? '&' : '?'}fps=1` : href)
  const base = `/${d.id}`
  // The page leads with the one link under active development for each subsite (Josh, 2026-12-10). Everything
  // else, older versions and variations, is a quiet list at the bottom.
  const mains = [
    { site: '/quakes', name: 'Earthquakes', href: `${base}/vr?earth=mapbox`,
      what: 'Live quakes on the websites’ own map. In a headset press Enter VR: the left thumbstick zooms from the whole globe, to inside it, to the big curved screen.' },
    { site: '/inmotion', name: 'Earth systems layers', href: '/inmotion/vr',
      what: '13 /inmotion layers and ship tracks, switched from the left panel or the Layers panel in VR. Opens with sea temperature on; earthquakes are a layer, off to start.' },
  ]
  const older = [
    { title: 'Curved screen, opened at a place', links: [
      ['Salish Sea, tankers and sea temperature', `${base}/vr?earth=mapbox&layers=sst,tracks&at=-123.2,48.3,9.6`],
      ['Salish Sea, every kind of ship', `${base}/vr?earth=mapbox&layers=sst,tracks&kinds=all&at=-123.2,48.3,9.6`],
      ['Seattle', `${base}/vr?earth=mapbox&layers=tracks&at=-122.34,47.6,12`],
      ['San Juan Islands', `${base}/vr?earth=mapbox&layers=tracks&at=-123.02,48.55,11`],
      ['Seattle, gentler curve (120°)', `${base}/vr?earth=mapbox&layers=tracks&at=-122.34,47.6,12&curve=120`],
    ] },
    { title: 'Dome', links: [
      ['Dome picture (for a projector)', `${base}/dome`],
      ['Dome preview from a seat', `${base}/dome?preview=1`],
      ['Dome preview with the websites’ map', `${base}/dome?preview=1&earth=mapbox&layers=tracks`],
      ['Digitarium Mu 2 settings', `${base}/dome?preset=mu2`],
      ['Dome, globe in front', `${base}/dome?view=outside`],
      ['Dome preview, globe in front', `${base}/dome?preview=1&view=outside`],
    ] },
    { title: 'Earlier versions', links: [
      ['Live version: globe, one Earth image', `${base}/vr`],
      ['Globe in front of you in VR', `${base}/vr?view=outside`],
      ['Inside the Earth on this screen', `${base}/vr?view=inside`],
      ['Dark map', `${base}/vr?earth=mapbox&style=dark&layers=tracks`],
      ['NASA imagery: sea temperature and ship tracks', `${base}/vr?earth=tiles&layers=sst,tracks`],
      ['NASA imagery: seafloor depth and ship tracks', `${base}/vr?earth=tiles&layers=seafloor,tracks`],
      ['NASA imagery: all three layers', `${base}/vr?earth=tiles&layers=sst,tracks,seafloor`],
    ] },
  ]
  return (
    <div className={s.plain}>
      <div className={s.plainBox}>
        <a href="/" className={s.plainMark}>Earth<em>Atlas</em></a>
        <h1>VR and dome test hub</h1>
        <p>What we are building now. This page is not linked from the site.</p>
        <div className={s.hubMains}>
          {mains.map((m) => (
            <a key={m.site} className={`${s.hubBtn} ${s.hubMain}`} href={withFps(m.href)}>
              <span className={s.hubSite}>{m.site}</span>
              <span className={s.hubName}>{m.name}</span>
              <span className={s.hubWhat}>{m.what}</span>
            </a>
          ))}
        </div>
        <label className={s.hubCheck}>
          <input type="checkbox" checked={fps} onChange={(ev) => setFps(ev.target.checked)} />
          <span>Show the frame rate. In a headset it appears on the left panel, and on the dome under the date.</span>
        </label>
        <dl className={s.hubFacts}>
          <div><dt>Build</dt><dd><code>{BUILD}</code>{import.meta.env.DEV ? ' (local dev server; read when the server started)' : ''}</dd></div>
          <div>
            <dt>WebXR in this browser</dt>
            <dd>
              {xr === 'checking' && 'Checking…'}
              {xr === 'yes' && <span className={s.yes}>Yes. This browser can start a VR session.</span>}
              {xr === 'no' && <span className={s.no}>WebXR is here, but no VR headset or emulator is reported.</span>}
              {xr === 'none' && <span className={s.no}>No. This browser does not offer WebXR.</span>}
            </dd>
          </div>
          <div>
            <dt>Inputs in the last VR session</dt>
            <dd>
              {!inputs && 'None recorded yet. Enter VR from a link above, try the controllers or a pinch, leave VR and come back here.'}
              {inputs && inputs.inputs.length === 0 && 'The headset reported no inputs. On Apple Vision Pro an input appears only while you pinch.'}
              {inputs && groupInputs(inputs.inputs).map((g) => <div key={g.kind}>{inputLine(g)} <code>{inputDetail(g)}</code></div>)}
              {inputs && <div>{new Date(inputs.at).toLocaleString()} on <code>{inputs.page}</code>. {inputs.selects ? 'A trigger or pinch was received.' : 'No trigger or pinch was received.'}{' '}
                {inputs.features ? `Hand tracking ${inputs.features.includes('hand-tracking') ? 'was' : 'was not'} granted.` : ''}</div>}
            </dd>
          </div>
          <div><dt>Secure address</dt><dd>{window.isSecureContext ? <span className={s.yes}>Yes</span> : <span className={s.no}>No. VR needs https or localhost.</span>}</dd></div>
          <div><dt>Data</dt><dd><a href={d.credit.url} target="_blank" rel="noopener noreferrer">{d.credit.text}</a>, reloaded every {Math.round(d.refresh_seconds / 60)} minutes</dd></div>
        </dl>
        <p>Guide: <code>docs/VR_DOME_TESTING.md</code> in the repo.</p>
        <section className={s.hubOlder}>
          <h2>Older versions and variations</h2>
          {older.map((g) => (
            <p key={g.title}>
              <b>{g.title}:</b>{' '}
              {g.links.map(([name, href], i) => <span key={name}>{i ? ' · ' : ''}<a href={withFps(href)}>{name}</a></span>)}
            </p>
          ))}
        </section>
      </div>
    </div>
  )
}
