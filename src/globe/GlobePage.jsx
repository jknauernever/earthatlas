/**
 * The globe viewer's pages: /:subsite/vr, /:subsite/dome and /:subsite/lab (docs/briefs/vr-dome-output-plan.md).
 * One lazy chunk, loaded only on these routes, so three.js never reaches any other page.
 *
 * Each route is thin: it reads the subsite, looks its layer up by id (./layers), and hands { layer, output } on.
 * Nothing here is specific to a dataset. A subsite with no layer gets a plain page saying so.
 *
 * Built so far: /:subsite/vr, as a screen view (step 3) and in a headset through "Enter VR" (step 4). The dome is step 5.
 * Unlisted until step 7: noindex, not in the sitemap, linked from nowhere.
 */
import { useParams } from 'react-router-dom'
import { globeLayer } from './layers/index.js'
import ScreenView from './ScreenView.jsx'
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
  const layer = globeLayer(subsite)
  if (!layer) {
    return (
      <Plain title="No VR view for this subsite yet">
        <p>There is no VR or dome view for <code>/{subsite}</code>.</p>
        <p><a href={`/${subsite}`}>Open /{subsite}</a></p>
      </Plain>
    )
  }
  if (output === 'lab') return <LabPage layer={layer} />
  if (output === 'dome') {
    return (
      <Plain title="The dome view is not built yet">
        <p>The fisheye dome view of {layer.descriptor.title} comes in step 5 of the build.</p>
        <p><a href={`/${subsite}/vr`}>Open the screen view</a> · <a href={`/${subsite}/lab`}>Test hub</a></p>
      </Plain>
    )
  }
  return <ScreenView layer={layer} />
}
