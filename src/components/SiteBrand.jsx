import { brand as hostBrand } from '../lib/brand.js'
import s from './SiteBrand.module.css'

/**
 * The upper-left chip on every map site: "EarthAtlas | <tool>" — or, on a white-label host
 * (lib/brand.js), the partner's logo beside their site title with the tool's name beneath it.
 *
 *   styles    the site's CSS module (its .branding / .brandingLink / .wordmark, unchanged)
 *   children  the tool badge, e.g. <span className={q.subBadge}>Sea-Level Rise Risks</span>
 *   wholeLink true where the whole chip is one link home (/live, /live-local)
 * data-site-brand marks the chip for the clip tool (components/clip): it stays on screen in Photo mode, and its tool
 * name and color are read off it for the chip burned into every photo and video.
 *   brand     a lib/brand.js entry to show on every host: a partner's own tool (/shoreline is Friends of the San Juans')
 */
export default function SiteBrand({ styles, children, wholeLink = false, brand = hostBrand }) {
  if (!brand) {
    const mark = <span className={styles.wordmark}>Earth<em>Atlas</em></span>
    return wholeLink
      ? <a href="/" className={styles.branding} data-site-brand="">{mark}{children}</a>
      : (
        <div className={styles.branding} data-site-brand="">
          <a className={styles.brandingLink} href="/" aria-label="EarthAtlas home">{mark}</a>
          {children}
        </div>
      )
  }
  const light = brand.chip === 'light'
  return (
    <div className={`${styles.branding} ${s.chip} ${light ? s.light : ''}`} data-site-brand="" style={light ? { '--brand-accent': brand.accent } : undefined}>
      <a href={brand.href} target="_blank" rel="noopener noreferrer" className={s.logoLink}>
        {/* Pre-sized copies when the brand has them: the browser picks the one for this screen and does not rescale it. */}
        {(() => {
          const set = brand.logoSet && (light ? brand.logoSet.light : brand.logoSet.dark)
          return <img src={set ? `${set}80.png` : (light ? brand.logo.light : brand.logo.dark)}
            srcSet={set ? `${set}40.png 1x, ${set}80.png 2x, ${set}120.png 3x` : undefined} alt={brand.logoAlt} className={s.logo} />
        })()}
      </a>
      <span className={s.stack}>
        <a href="/" className={s.title}>{brand.title}</a>
        <span className={s.tool} data-site-tool="">{children}</span>
      </span>
    </div>
  )
}
