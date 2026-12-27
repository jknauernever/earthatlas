import { useEffect, useRef, useState } from 'react'
import MapSheet from '../MapSheet.jsx'
import { useIsMobile } from '../../hooks/useMediaQuery'
import useDockColumns from './useDockColumns.js'
import { hueVars } from './DatasetRow.jsx'
import d from '../../systems/SystemsApp.module.css'

/**
 * The /inmotion left navigation as one part any site can use: a panel that folds to a small icon bar on the left, so the
 * map gets the room. Same look and behavior as /inmotion and /ships (it uses /inmotion's own styles). Computers: panel ⇄
 * icon bar. Phones: button ⇄ icon bar ⇄ drawer. Import it from this file, not from the panel index, so sites without
 * a dock do not load /inmotion's styles.
 *
 *   title        what the icon bar and the panel head say
 *   className    the site's panel class
 *   items        the icons: { id, name, sub?, icon (svg element), hue, on, onClick, opensPanel? }. A layer icon turns the layer on
 *                and off; opensPanel opens the panel instead; an item with `on` undefined is a button, not a layer.
 *   onEdge(px)   the right edge of whatever is showing, for things laid out beside it (0 on phones)
 */
const ICON = { width: 19, height: 19, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }
export const DockIcon = ({ size = 19, children }) => <svg {...ICON} width={size} height={size}>{children}</svg>

export default function DockedPanel({ title, summary, className, items, defaultOpen = true, onEdge, children }) {
  const isMobile = useIsMobile()
  const [open, setOpen] = useState(defaultOpen)
  const [mobileView, setMobileView] = useState('dock')   // 'pill' | 'dock' | 'drawer'
  const [drawerSignal, setDrawerSignal] = useState(0)
  const dockRef = useRef(null)
  const cols = useDockColumns(dockRef, `${items.length}-${isMobile}-${mobileView}-${open}`)
  const layers = items.filter((x) => x.on !== undefined), count = layers.filter((x) => x.on).length
  const showDock = isMobile ? mobileView === 'dock' : !open
  const expand = () => (isMobile ? setMobileView('drawer') : setOpen(true))
  const fold = () => (isMobile ? setMobileView('dock') : setOpen(false))

  useEffect(() => { if (mobileView === 'drawer') setDrawerSignal((n) => n + 1) }, [mobileView])
  const edgeRef = useRef(onEdge)
  edgeRef.current = onEdge
  useEffect(() => {
    const report = () => {
      const el = document.querySelector('[data-ea-left-nav]')
      edgeRef.current?.(isMobile || !el ? 0 : Math.round(el.getBoundingClientRect().right))
    }
    report()
    window.addEventListener('resize', report)
    return () => window.removeEventListener('resize', report)
  }, [isMobile, open, cols])

  return (
    <>
      {showDock && (
        <div ref={dockRef} data-ea-left-nav="" style={{ '--dock-cols': cols }} className={`${d.dock} ${isMobile ? d.dockMobile : ''}`} role="toolbar" aria-label={title}>
          <div className={d.dockTitle}>{title}</div>
          <div className={d.dockMeta}>
            <span className={d.countChip}>{count} on</span>
            <div className={d.dockCtl}>
              {isMobile && <button type="button" className={d.dockBtnSm} onClick={() => setMobileView('pill')} aria-label="Hide icons">«</button>}
              <button type="button" className={d.dockBtnSm} onClick={expand} aria-label="Open the panel" title="Open the panel">▸</button>
            </div>
          </div>
          <div className={d.dockGroup}>
            <div className={d.dockGrid}>
              {items.map((x) => (
                <button key={x.id} type="button" className={`${d.dockBtn} ${x.on ? d.dockOn : ''}`} style={x.on ? hueVars(x.hue) : undefined}
                  onClick={x.opensPanel ? expand : x.onClick} aria-pressed={x.on} aria-label={x.name}>
                  <DockIcon size={isMobile ? 16 : 19}>{x.icon}</DockIcon>
                  {x.on && <span className={d.liveDotHue} aria-hidden="true" />}
                  {!isMobile && <span className={d.dockTip} aria-hidden="true">{x.name}{x.sub && <span> · {x.sub}</span>}</span>}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      {isMobile && mobileView === 'pill' && (
        <button type="button" className={d.pill} onClick={() => setMobileView('dock')} aria-label={`Show icons: ${title}`}>
          <DockIcon size={20}>{layers[0]?.icon}</DockIcon>
          {count > 0 && <span className={d.pillBadge}>{count}</span>}
        </button>
      )}
      {(isMobile ? mobileView === 'drawer' : open) && (
        <MapSheet title={title} summary={summary} className={className} desktopCollapsible={false} roomy expandSignal={drawerSignal}
          onSnapChange={(snap) => { if (isMobile && snap === 'peek') setMobileView('dock') }}>
          <div className={d.panelHead}>
            <span className={d.dockTitle}>{title}</span>
            <span className={d.countChip}>{count} on</span>
            <button type="button" className={d.panelCollapse} onClick={fold} aria-label="Fold to icons" title="Fold to icons">
              <DockIcon size={15}><polyline points="15 18 9 12 15 6" /></DockIcon>
            </button>
          </div>
          {children}
        </MapSheet>
      )}
    </>
  )
}
