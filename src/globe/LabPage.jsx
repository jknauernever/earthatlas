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
  // Grouped by where you are standing. One main button per group; the variations are small links under it.
  const groups = [
    { where: 'In a headset', hint: 'Open this page in the headset browser, or turn the VR emulator on.',
      main: { name: 'Inside the Earth', href: `${base}/vr`, what: 'Press Enter VR, top right of the page that opens. You stand at the center of the Earth with the map all around you.' },
      more: [
        { name: 'Globe in front of you', href: `${base}/vr?view=outside`, what: 'a 60 cm globe to grab, spin and resize' },
        { name: 'Sit in a planetarium', href: `${base}/dome?preview=1`, what: 'the dome show from a seat; press Enter VR on the page' },
      ] },
    { where: 'On a dome projector', hint: 'The circular picture a planetarium projector shows.',
      main: { name: 'Dome picture', href: `${base}/dome`, what: 'The Earth covers the dome and the audience sits at its center. Drag or use the arrow keys to turn it; press ? for every key.' },
      more: [
        { name: 'Digitarium Mu 2 settings', href: `${base}/dome?preset=mu2`, what: 'a 2160-pixel circle at 175°' },
        { name: 'Globe in front', href: `${base}/dome?view=outside`, what: 'a globe floating on a dark dome' },
      ] },
    { where: 'On this screen', hint: 'No headset or dome needed.',
      main: { name: 'Globe', href: `${base}/vr`, what: 'The 3D globe. Drag to spin, scroll or pinch to zoom, click a circle, press play.' },
      more: [
        { name: 'Inside the Earth', href: `${base}/vr?view=inside`, what: 'the map all around you; drag to look' },
        { name: 'Dome preview', href: `${base}/dome?preview=1`, what: 'the dome picture as it looks from a seat' },
        { name: 'Dome preview, globe in front', href: `${base}/dome?preview=1&view=outside`, what: 'the floating-globe version' },
      ] },
    // Tests of the approach, not finished views (docs/VR_DOME_TESTING.md, "The tiled-Earth proof").
    { where: 'Proof: a sharp, tiled Earth', hint: 'A map that sharpens as you zoom, to street level. In a headset the left thumbstick zooms: out to a globe in front of you, in until you are inside it, then onto a big curved screen and on down to streets.',
      main: { name: 'The websites’ own map', href: `${base}/vr?earth=mapbox&layers=tracks`, what: 'Painted by the same Mapbox map the sites use (satellite with labels), plus ship tracks. Press Enter VR in a headset.' },
      more: [
        { name: 'Big curved screen: Salish Sea, tankers and sea temperature', href: `${base}/vr?earth=mapbox&layers=sst,tracks&at=-123.2,48.3,9.6`, what: '/ships tanker tracks over /inmotion sea temperature' },
        { name: 'The same, every kind of ship', href: `${base}/vr?earth=mapbox&layers=sst,tracks&kinds=all&at=-123.2,48.3,9.6`, what: 'all vessel kinds for the month' },
        { name: 'Big curved screen: Seattle', href: `${base}/vr?earth=mapbox&layers=tracks&at=-122.34,47.6,12`, what: 'Enter VR opens straight onto a map on a screen that wraps half way round you' },
        { name: 'Big curved screen: San Juan Islands', href: `${base}/vr?earth=mapbox&layers=tracks&at=-123.02,48.55,11`, what: 'the same, at the scale /shoreline works at' },
        { name: 'Gentler curve (120°)', href: `${base}/vr?earth=mapbox&layers=tracks&at=-122.34,47.6,12&curve=120`, what: 'to compare with the 180° wrap' },
        { name: 'Dark map', href: `${base}/vr?earth=mapbox&style=dark&layers=tracks`, what: 'the dark style /quakes uses' },
        { name: 'Sea temperature and ship tracks', href: `${base}/vr?earth=tiles&layers=sst,tracks`, what: 'NASA imagery, zooms less far' },
        { name: 'Seafloor depth and ship tracks', href: `${base}/vr?earth=tiles&layers=seafloor,tracks`, what: 'depth tiles colored in the browser' },
        { name: 'All three layers', href: `${base}/vr?earth=tiles&layers=sst,tracks,seafloor`, what: 'the heaviest case' },
        { name: 'On the dome', href: `${base}/dome?preview=1&earth=mapbox&layers=tracks`, what: 'the dome preview with the websites’ map' },
        { name: 'Test: three-globe columns and hex bins', href: `${base}/vr?view=outside&lib=points,hex`, what: 'a library’s ready-made layers on our globe, fed the same quakes' },
        { name: 'Test: three-globe heatmap', href: `${base}/vr?view=outside&lib=heat`, what: 'its density surface; heavy' },
      ] },
  ]
  return (
    <div className={s.plain}>
      <div className={s.plainBox}>
        <a href="/" className={s.plainMark}>Earth<em>Atlas</em></a>
        <h1>{d.title}: VR and dome test hub</h1>
        <p>Pick where you are. This page is not linked from the site.</p>
        {groups.map((g) => (
          <section key={g.where} className={s.hubGroup}>
            <h2>{g.where}</h2>
            <p className={s.hubHint}>{g.hint}</p>
            <a className={s.hubBtn} href={withFps(g.main.href)}>
              <span className={s.hubName}>{g.main.name}</span>
              <span className={s.hubWhat}>{g.main.what}</span>
            </a>
            <ul className={s.hubMore}>
              {g.more.map((o) => (
                <li key={o.name}><a href={withFps(o.href)}>{o.name}</a><span>: {o.what}</span></li>
              ))}
            </ul>
          </section>
        ))}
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
