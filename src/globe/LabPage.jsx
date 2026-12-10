/**
 * The test hub: /:subsite/lab (for quakes, /quakes/lab). One page to bookmark, on the Mac and in the headset
 * browser. Every output is a large button; the page also says which build is running and whether this browser
 * reports WebXR. Unlisted for good: noindex, never in the sitemap, linked from nowhere.
 * How to use it: docs/VR_DOME_TESTING.md.
 */
import { useEffect, useState } from 'react'
import { useUnlisted } from './useUnlisted.js'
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

export default function LabPage({ layer }) {
  const d = layer.descriptor
  useUnlisted(`${d.title} VR and dome test hub | EarthAtlas`)
  const xr = useWebXR()
  const [fps, setFps] = useState(false)
  const withFps = (href) => (fps ? `${href}${href.includes('?') ? '&' : '?'}fps=1` : href)
  const base = `/${d.id}`
  const outputs = [
    { name: 'Screen', href: `${base}/vr`, what: 'The 3D globe on this screen. Drag to spin, scroll or pinch to zoom, click a circle, press play.' },
    { name: 'VR', href: `${base}/vr`, what: 'The same address in a headset browser or with the VR emulator on. Press Enter VR, top right of the globe page, to stand inside the Earth with the map all around you. The button only appears when this browser reports a headset.' },
    { name: 'VR, globe in front of you', href: `${base}/vr?view=outside`, what: 'Enter VR with the globe floating in front of you, about 60 cm across, to grab, spin and resize.' },
    { name: 'Inside the globe, on this screen', href: `${base}/vr?view=inside`, what: 'The Earth wrapped around you, seen from its center, with the map the right way round. Drag to look around.' },
    { name: 'Dome fisheye', href: `${base}/dome`, what: 'The circular image a planetarium projector shows, with the Earth covering the dome and the audience at its center. Arrow keys turn the Earth; press ? for every key.' },
    { name: 'Dome preview', href: `${base}/dome?preview=1`, what: 'The fisheye image on the inside of a virtual dome. Drag to look around. In a headset, press Enter VR to stand inside it.' },
    { name: 'Dome preview, globe in front', href: `${base}/dome?preview=1&view=outside`, what: 'The earlier dome picture: a globe floating toward the front of a dark dome.' },
    { name: 'Dome preview, Mu 2 preset', href: `${base}/dome?preview=1&preset=mu2`, what: 'The preview at the Digitarium Mu 2 settings: a 2160-pixel circle and a 175° field of view.' },
  ]
  return (
    <div className={s.plain}>
      <div className={s.plainBox}>
        <a href="/" className={s.plainMark}>Earth<em>Atlas</em></a>
        <h1>{d.title}: VR and dome test hub</h1>
        <p>Every output of the globe viewer, one tap each. This page is not linked from the site.</p>
        <ul className={s.hubList}>
          {outputs.map((o) => {
            const body = (
              <>
                <span className={s.hubName}>{o.name}{o.soon && <span className={s.hubTag}>{o.soon}: not built yet</span>}</span>
                <span className={s.hubWhat}>{o.what}</span>
              </>
            )
            return (
              <li key={o.name}>
                {o.href ? <a className={s.hubBtn} href={withFps(o.href)}>{body}</a> : <span className={`${s.hubBtn} ${s.hubSoon}`}>{body}</span>}
              </li>
            )
          })}
        </ul>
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
          <div><dt>Secure address</dt><dd>{window.isSecureContext ? <span className={s.yes}>Yes</span> : <span className={s.no}>No. VR needs https or localhost.</span>}</dd></div>
          <div><dt>Data</dt><dd><a href={d.credit.url} target="_blank" rel="noopener noreferrer">{d.credit.text}</a>, reloaded every {Math.round(d.refresh_seconds / 60)} minutes</dd></div>
        </dl>
        <p>Guide: <code>docs/VR_DOME_TESTING.md</code> in the repo.</p>
      </div>
    </div>
  )
}
