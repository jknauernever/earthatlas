import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useIsMobile } from '../hooks/useMediaQuery'
import styles from './MapSheet.module.css'

/**
 * MapSheet — one control panel, two layouts.
 *
 * Desktop (>768px): renders `children` inside the tool's own panel class, so
 * /fire, /forestmonitor, /carbon and /quakes keep the floating left panel they
 * already have — pixel for pixel.
 *
 * Mobile (≤768px): the same children move into a drawer that pulls out from
 * the left edge, collapsed by default to a slim grab rail. Previously these
 * panels were 300–320px wide and ~full height with no close control, which
 * covered the entire map on a phone. Now the map is always visible, and the
 * panel is one tap (or drag) away.
 *
 * Props:
 *   title    — drawer header text (also the desktop aria-label)
 *   summary  — one-line state readout shown next to the title while open
 *              (e.g. "3 of 11 layers on"); keep it short, it truncates
 *   className— the tool's desktop panel class (from its own CSS module)
 *   children — panel contents, unchanged between layouts
 *   desktopCollapse — 'pill' (default): the ⌃ button shrinks the panel to a titled pill;
 *              'side': a small ‹ tab on the panel's right edge slides it off to the left and
 *              back (Salish Sea Explorer's panel; /shoreline)
 *   roomy    — phones: open to full width with a slim grab rail (DockedPanel, whose icon bar already does the peeking)
 *   collapseSignal / expandSignal — bump these counters to drive the drawer
 *              from the app: collapse when an action hands the map back to the
 *              user (carbon's "Draw area"), expand when a result arrives worth
 *              reading. Both are no-ops on desktop.
 */

// Width kept free to the right of a fully-open drawer — a sliver of map plus
// the basemap toggle stay reachable at every snap point.
const SNAP_RIGHT_GAP = 56
const TAP_SLOP = 8        // px of movement still counted as a tap, not a drag
const TAP_MS = 500

export default function MapSheet({ title, summary, className, children, id, collapseSignal = 0, expandSignal = 0, onSnapChange, desktopCollapsible = true, desktopCollapse = 'pill', roomy = false }) {
  const isMobile = useIsMobile()
  const [snap, setSnap] = useState('peek')
  // Desktop: the floating panel can be minimized to a small titled pill so the
  // map underneath is reachable without losing the panel's position.
  const [deskCollapsed, setDeskCollapsed] = useState(false)
  // Optional: let the app react to the drawer's snap point (e.g. /inmotion
  // returns to its icon dock when the drawer is swiped back to 'peek').
  const prevSnapRef = useRef('peek')
  useEffect(() => {
    if (prevSnapRef.current === snap) return // initial state (and StrictMode re-runs) aren't changes
    prevSnapRef.current = snap
    onSnapChange?.(snap)
  }, [snap]) // eslint-disable-line react-hooks/exhaustive-deps
  const [dragWidth, setDragWidth] = useState(null)

  const sheetRef = useRef(null)
  const peekPxRef = useRef(44)
  const dragRef = useRef(null)

  // Remember what "peek" actually measures to (44px + the notch inset, which
  // only CSS knows) so drag snapping lands exactly on the collapsed state.
  useLayoutEffect(() => {
    if (!isMobile || snap !== 'peek' || !sheetRef.current) return
    const w = sheetRef.current.getBoundingClientRect().width
    if (w > 0) peekPxRef.current = w
  }, [isMobile, snap])

  // Keep these in step with .peek/.half/.full in MapSheet.module.css.
  const snapWidths = useCallback(() => {
    const vw = window.innerWidth
    return {
      peek: peekPxRef.current,
      half: Math.min(vw * 0.72, 320),
      full: Math.max(vw - SNAP_RIGHT_GAP, Math.min(vw * 0.72, 320)),
    }
  }, [])

  const toggle = useCallback(() => {
    setSnap((s) => (s === 'peek' ? (roomy ? 'full' : 'half') : 'peek'))
  }, [roomy])

  const onPointerDown = useCallback((e) => {
    // Let the chevron behave like a plain button.
    if (e.target.closest('[data-sheet-toggle]')) return
    if (!sheetRef.current || e.button > 0) return
    dragRef.current = {
      id: e.pointerId,
      startX: e.clientX,
      startW: sheetRef.current.getBoundingClientRect().width,
      startedAt: Date.now(),
      moved: 0,
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }, [])

  const onPointerMove = useCallback((e) => {
    const d = dragRef.current
    if (!d || d.id !== e.pointerId) return
    const dx = e.clientX - d.startX
    d.moved = Math.max(d.moved, Math.abs(dx))
    const { peek, full } = snapWidths()
    setDragWidth(Math.min(Math.max(d.startW + dx, peek), full))
  }, [snapWidths])

  const onPointerUp = useCallback((e) => {
    const d = dragRef.current
    if (!d || d.id !== e.pointerId) return
    dragRef.current = null
    try { e.currentTarget.releasePointerCapture(e.pointerId) } catch { /* already released */ }

    const isTap = d.moved < TAP_SLOP && Date.now() - d.startedAt < TAP_MS
    setDragWidth(null)
    if (isTap) { toggle(); return }

    const w = Math.max(d.startW + (e.clientX - d.startX), 0)
    const widths = snapWidths()
    const nearest = Object.keys(widths).reduce((best, key) =>
      Math.abs(widths[key] - w) < Math.abs(widths[best] - w) ? key : best, 'peek')
    setSnap(nearest)
  }, [snapWidths, toggle])

  // App-driven snapping. Compare against the last value rather than "have I run
  // before?" — StrictMode invokes mount effects twice, and a run-once guard
  // would read the second invocation as a real signal.
  const prevCollapse = useRef(collapseSignal)
  useEffect(() => {
    if (prevCollapse.current === collapseSignal) return
    prevCollapse.current = collapseSignal
    setSnap('peek')
  }, [collapseSignal])

  const prevExpand = useRef(expandSignal)
  useEffect(() => {
    if (prevExpand.current === expandSignal) return
    prevExpand.current = expandSignal
    setSnap((s) => (s === 'peek' ? (roomy ? 'full' : 'half') : s))
  }, [expandSignal]) // eslint-disable-line react-hooks/exhaustive-deps

  // Collapse on Escape — the panel is the only thing over the map, so Escape
  // reading as "get out of my way" is unambiguous.
  useEffect(() => {
    if (!isMobile || snap === 'peek') return
    const onKey = (e) => { if (e.key === 'Escape') setSnap('peek') }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isMobile, snap])

  if (!isMobile) {
    if (desktopCollapse === 'side') {
      return (
        <aside className={className} aria-label={title} id={id} data-ea-left-nav=""
          // The tab hangs outside the panel's right edge, so the panel can't clip; its body scrolls on its own
          style={{ overflow: 'visible', transform: deskCollapsed ? 'translateX(calc(-100% - 20px))' : 'none', transition: 'transform 0.25s ease' }}>
          <button
            type="button"
            className={styles.deskSideTab}
            onClick={() => setDeskCollapsed((c) => !c)}
            aria-expanded={!deskCollapsed}
            aria-label={deskCollapsed ? `Show ${title}` : `Hide ${title}`}
            title={deskCollapsed ? `Show ${title}` : `Hide ${title}`}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
              style={{ transform: deskCollapsed ? 'rotate(180deg)' : 'none', transition: 'transform 0.25s ease' }}>
              <polyline points="15 18 9 12 15 6" />
            </svg>
          </button>
          <div className={styles.deskSideBody} inert={deskCollapsed ? '' : undefined}>{children}</div>
        </aside>
      )
    }
    if (deskCollapsed) {
      return (
        <aside
          className={className}
          aria-label={title}
          id={id}
          data-ea-left-nav=""
          // Inline overrides beat the tool's panel class: shrink to the pill.
          style={{ width: 'auto', minWidth: 0, height: 'auto', minHeight: 0, maxHeight: 'none', padding: 0, overflow: 'hidden' }}
        >
          <button
            type="button"
            className={styles.deskPill}
            onClick={() => setDeskCollapsed(false)}
            aria-expanded="false"
            aria-label={`Expand ${title}`}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="6 9 12 15 18 9" />
            </svg>
            <span>{title}</span>
            {summary && <span className={styles.deskPillSummary}>{summary}</span>}
          </button>
        </aside>
      )
    }
    return (
      <aside className={className} aria-label={title} id={id} data-ea-left-nav="">
        {/* Tools with their own collapse affordance (e.g. /inmotion's
            back-to-icon-dock button) opt out — two stacked collapse
            controls in one corner read as one broken icon. */}
        {desktopCollapsible && (
          <button
            type="button"
            className={styles.deskCollapse}
            onClick={() => setDeskCollapsed(true)}
            aria-expanded="true"
            aria-label={`Minimize ${title}`}
            title={`Minimize ${title}`}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="18 15 12 9 6 15" />
            </svg>
          </button>
        )}
        {children}
      </aside>
    )
  }

  const open = snap !== 'peek'
  const sheetClass = [
    styles.sheet,
    styles[snap],
    dragWidth != null ? styles.dragging : '',
    roomy ? styles.roomy : '',
  ].filter(Boolean).join(' ')

  return (
    <aside
      ref={sheetRef}
      className={sheetClass}
      style={dragWidth != null ? { width: `${dragWidth}px` } : undefined}
      aria-label={title}
      id={id}
    >
      <div
        className={styles.grab}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <span className={styles.grabBar} aria-hidden="true" />
        <span className={styles.railTitle}>{title}</span>
      </div>

      <div className={`${styles.panel} ${open ? '' : styles.panelHidden}`}>
        <div className={styles.headRow}>
          <span className={styles.title}>{title}</span>
          {summary && <span className={styles.summary}>{summary}</span>}
          <button
            type="button"
            data-sheet-toggle
            className={styles.toggle}
            onClick={toggle}
            aria-expanded={open}
            aria-label={open ? `Collapse ${title}` : `Expand ${title}`}
          >
            <svg
              className={`${styles.toggleIcon} ${open ? styles.toggleIconOpen : ''}`}
              width="18" height="18" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"
              aria-hidden="true"
            >
              <polyline points="18 15 12 9 6 15" />
            </svg>
          </button>
        </div>

        <div className={styles.body}>
          {children}
        </div>
      </div>
    </aside>
  )
}
