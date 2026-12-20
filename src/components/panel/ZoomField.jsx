/**
 * "Shows from zoom": the one control for the map zoom a dataset or collection starts to show at (NavAdmin's dataset
 * form and the collection forms in src/collections/CollectionsManager.jsx). Stored as a number 0–22; '' = not set.
 *
 * Props: value ('' or a number/string), onChange(next), note (e.g. "original 12"), mapZoom (the page map's zoom right
 * now: adds "The map is at zoom N" and a "Use the current map zoom" button), onClear + clearLabel (a link back to unset).
 */
import s from './NavAdmin.module.css'

// The step the box uses; "use the current map zoom" rounds down to it so the data shows at the view the person is looking at
export const ZOOM_STEP = 0.5
export const snapZoom = (z) => Math.floor(z / ZOOM_STEP + 1e-6) * ZOOM_STEP

export default function ZoomField({ value, onChange, note, mapZoom, onClear, clearLabel = 'Show at every zoom' }) {
  const here = Number.isFinite(mapZoom) ? snapZoom(mapZoom) : null
  return (
    <>
      <label className={s.inline}>Shows from zoom
        <input className={`${s.input} ${s.num}`} type="number" min="0" max="22" step={ZOOM_STEP} value={value} onChange={(e) => onChange(e.target.value)} />
        {note && <span className={s.note}>{note}</span>}
      </label>
      {(here != null || (onClear && value !== '')) && (
        <div className={s.toolRow}>
          {here != null && <span className={s.note}>The map is at zoom {Math.round(mapZoom * 10) / 10}.</span>}
          {here != null && <button type="button" className={s.small} disabled={String(value) === String(here)} onClick={() => onChange(String(here))}>Use the current map zoom</button>}
          {onClear && value !== '' && <button type="button" className={s.link} onClick={onClear}>{clearLabel}</button>}
        </div>
      )}
    </>
  )
}
