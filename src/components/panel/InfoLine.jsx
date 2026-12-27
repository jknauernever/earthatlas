import { useId } from 'react'
import { InfoGlyph } from './DatasetRow.jsx'
import usePanelToggle from './usePanelToggle.js'
import s from './Panel.module.css'

/**
 * Anything in a left panel with an (i) at its right end: children stay in view, the long text and its source links
 * open below. For panel parts that are not a dataset row; same button and same rule as DatasetRow (always starts closed).
 */
export default function InfoLine({ about, info, children }) {
  const uid = useId()
  const [open, toggle] = usePanelToggle(null)
  return (
    <>
      <div className={s.infoLine}>
        <div className={s.infoLineBody}>{children}</div>
        <button type="button" className={`${s.iconBtn} ${open ? s.iconBtnActive : ''}`} onClick={toggle}
          aria-expanded={open} aria-controls={`${uid}-info`} aria-label={about} title={about}><InfoGlyph /></button>
      </div>
      {open && <div className={`${s.info} ${s.infoFlush}`} id={`${uid}-info`}>{info}</div>}
    </>
  )
}
