import { useId } from 'react'
import Chevron from './Chevron.jsx'
import usePanelToggle from './usePanelToggle.js'
import s from './Panel.module.css'

/**
 * One dataset in an EarthAtlas left panel (the one panel standard, Josh 2026-09-27):
 *
 *   [icon] Name  short descriptor          (i) (⌄)
 *          ├ controls turndown   (⌄ on the row; filters, time pickers…; only while the dataset is on)
 *          ├ legend              (always shown while on; Josh 2026-09-27)
 *          └ explanatory text    ((i) on the row; the long "what is this" text + its inline source links)
 *
 * Clicking the icon/name turns the dataset on or off. The controls turndown starts closed and remembers its state per viewer
 * (localStorage, see usePanelToggle); (i) always starts closed and is never remembered. On/off is owned by the site (URL).
 *
 * Props
 *   storageKey  string    unique per site + dataset, e.g. "ships.tracks" (turndown memory; omit to not persist)
 *   name        string    dataset name (the toggle's label)
 *   sub         node      short one-line descriptor after the name (truncates; a string also shows in full on hover)
 *   icon        node      the dataset's icon (≈16 px, drawn with currentColor)
 *   hue         '#rrggbb' the dataset's colour: the icon chip lights up in it when on
 *   on          bool      is the dataset showing
 *   onToggle    fn        called when the name/icon is clicked (or Enter/Space on it)
 *   controls    node      the dataset's controls (omit if none)
 *   legend      node      the legend (omit if none)
 *   info        node      the explanatory text, with its inline source links (omit if none)
 *   status      node      a short always-visible line under the row while on (loading / error / live stamp); optional
 *   disabled    bool      the toggle can't be used (e.g. data still loading)
 *   admin       node      admin tools under the row (src/components/panel/NavAdmin.jsx NodeTools); only admins get it
 *   look        'list'    the slim list look (/shoreline, after Salish Sea Explorer): no switch, no icon box, off rows
 *                         dimmed, a hue bar down the left of an on dataset, controls shown inline (no chevron)
 *                         'lit'     (/spillrisk, Josh 2026-12-27): no switch; an on row is lit in its hue and bold, an off row is gray and dim
 */
export default function DatasetRow({ storageKey, name, sub, icon, hue, on, onToggle, controls, legend, info, status, disabled = false, look, admin }) {
  const list = look === 'list', lit = look === 'lit'
  const uid = useId()
  const k = (part) => (storageKey ? `${storageKey}.${part}` : null)
  const [controlsOpen, toggleControls] = usePanelToggle(k('controls'))
  // (i) text always starts closed (Josh 2026-09-28: no text blocks before anyone clicks (i)); it is not remembered.
  const [infoOpen, toggleInfo] = usePanelToggle(null)
  const hasControls = controls != null && controls !== false
  const hasInfo = info != null && info !== false
  const hasLegend = legend != null && legend !== false
  const showControls = on && hasControls && (list || controlsOpen)
  return (
    <div className={`${s.dataset} ${on ? s.datasetOn : ''} ${list ? s.list : ''} ${lit ? s.lit : ''}`} style={(list || lit) && on && hue ? hueVars(hue) : undefined}>
      <div className={s.row}>
        <button type="button" className={s.toggle} aria-pressed={!!on} onClick={onToggle} disabled={disabled}
          title={`${on ? 'Hide' : 'Show'} ${name}`}>
          {list
            ? <span className={s.listIcon} aria-hidden="true">{icon}</span>
            : <span className={`${s.icon} ${on ? s.iconOn : ''}`} style={on && hue ? hueVars(hue) : undefined} aria-hidden="true">{icon}</span>}
          <span className={s.text}>
            <span className={s.name}>{name}</span>
            {sub && <span className={s.sub} title={typeof sub === 'string' ? sub : undefined}>{sub}</span>}
          </span>
          {!list && !lit && <span className={`${s.switch} ${on ? s.switchOn : ''}`} style={on && hue ? hueVars(hue) : undefined} aria-hidden="true" />}
        </button>
        {hasInfo ? (
          <button type="button" className={`${s.iconBtn} ${infoOpen ? s.iconBtnActive : ''}`} onClick={toggleInfo}
            aria-expanded={infoOpen} aria-controls={`${uid}-info`} aria-label={`About ${name}`} title={`About ${name}`}>
            <InfoGlyph />
          </button>
        ) : <span className={s.iconBtnSpacer} aria-hidden="true" />}
        {list ? null : hasControls && on ? (
          <button type="button" className={`${s.iconBtn} ${controlsOpen ? s.iconBtnActive : ''}`} onClick={toggleControls}
            aria-expanded={controlsOpen} aria-controls={`${uid}-controls`} aria-label={`${name} options`}
            title={controlsOpen ? `Hide ${name} options` : `${name} options`}>
            <Chevron up={controlsOpen} size={16} />
          </button>
        ) : hasControls && !lit ? <span className={s.iconBtnSpacer} aria-hidden="true" /> : null}
      </div>
      {admin}
      {on && status}
      {showControls && <div className={s.controls} id={`${uid}-controls`}>{controls}</div>}
      {on && hasLegend && <div className={s.legend}><div className={s.legendBody}>{legend}</div></div>}
      {hasInfo && infoOpen && <div className={s.info} id={`${uid}-info`}>{info}</div>}
    </div>
  )
}

/** On-state colours from a hue: border .6, background .13, icon = hue (the /inmotion dock rule). */
export function hueVars(hex) {
  const n = parseInt(hex.slice(1), 16)
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255
  return { '--hue': hex, '--hue-border': `rgba(${r},${g},${b},0.6)`, '--hue-bg': `rgba(${r},${g},${b},0.13)` }
}

/** Drawn "i" in a circle (sized with the chevron and the × close buttons, not a text glyph). */
export function InfoGlyph() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ display: 'block', margin: 'auto' }}>
      <circle cx="12" cy="12" r="9.5" />
      <path d="M12 11v6" />
      <circle cx="12" cy="7.6" r="0.6" fill="currentColor" />
    </svg>
  )
}
