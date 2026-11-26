/**
 * The one editing button in a map page's left panel: "Edit this map". It opens the dialog in EditDialog.jsx, after the
 * authenticator code (UnlockDialog) when the session is locked. Shown to Admins, Subsite Admins and Editors of this
 * subsite; visitors never see it. sc = useSiteContent(site), ed = useCollectionEditing(site).
 */
import { useState } from 'react'
import UnlockDialog from '../components/UnlockDialog.jsx'
import n from '../components/panel/NavAdmin.module.css'

export default function EditMapBar({ sc, ed, onOpen }) {
  const [asking, setAsking] = useState(false)
  const state = sc.admin?.state || ed.standing?.state
  if (!state) return null
  if (state === 'needs-2fa') return <div className={n.bar}>Turn on two-step verification on your account page to edit this map.</div>
  const unlock = async (code) => {
    await (sc.admin ? sc.unlock(code) : ed.unlock(code))
    await Promise.all([sc.refresh(), ed.refreshStanding()])
    setAsking(false)
    onOpen()
  }
  return (
    <div className={n.bar}>
      <button type="button" className={n.btn} onClick={() => (state === 'locked' ? setAsking(true) : onOpen())}>Edit this map</button>
      {asking && <UnlockDialog onClose={() => setAsking(false)} onUnlock={unlock} />}
    </div>
  )
}
