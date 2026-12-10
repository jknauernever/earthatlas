/**
 * The globe viewer's pages: /:subsite/vr, /:subsite/dome and /:subsite/lab (docs/briefs/vr-dome-output-plan.md).
 * One lazy chunk, loaded only on these routes, so three.js never reaches any other page.
 *
 * Each route is thin: it reads the subsite, looks its layer up by id (./layers), and hands { layer, output } on.
 * Nothing here is specific to a dataset. A subsite with no layer gets a plain page saying so.
 *
 * /:subsite/vr is the screen view and, through "Enter VR", the headset. /:subsite/dome is the fisheye image for a
 * dome projector and, with ?preview=1, that image inside a virtual dome.
 * Unlisted until step 7: noindex, not in the sitemap, linked from nowhere.
 */
import { useParams } from 'react-router-dom'
import { globeLayer, globeSite } from './layers/index.js'
import ScreenView from './ScreenView.jsx'
import DomeView from './DomeView.jsx'
import LabPage from './LabPage.jsx'
import { useUnlisted } from './useUnlisted.js'
import s from './Globe.module.css'

function Plain({ title, children }) {
  useUnlisted(`${title} | EarthAtlas`)
  return (
    <div className={s.plain}>
      <div className={s.plainBox}>
        <a href="/" className={s.plainMark}>Earth<em>Atlas</em></a>
        <h1>{title}</h1>
        {children}
      </div>
    </div>
  )
}

export default function GlobePage({ output }) {
  const { subsite } = useParams()
  const site = globeSite(subsite)                     // a layers-first subsite (/inmotion), or null
  const layer = globeLayer(site ? site.points : subsite)
  if (!layer) {
    return (
      <Plain title="No VR view for this subsite yet">
        <p>There is no VR or dome view for <code>/{subsite}</code>.</p>
        <p><a href={`/${subsite}`}>Open /{subsite}</a></p>
      </Plain>
    )
  }
  if (output === 'lab') return <LabPage layer={layer} />
  if (output === 'dome' && site) {
    return (
      <Plain title="Not built yet">
        <p>The dome view for <code>/{subsite}</code> is not built yet.</p>
        <p><a href={`/${subsite}/vr`}>Open /{subsite}/vr</a></p>
      </Plain>
    )
  }
  if (output === 'dome') return <DomeView layer={layer} />
  return <ScreenView layer={layer} site={site} />
}
