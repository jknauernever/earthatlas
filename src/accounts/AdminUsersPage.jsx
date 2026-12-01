/**
 * /admin/users — manage EarthAtlas accounts (docs/USER_ACCOUNTS_PLAN.md §7).
 * Admins only, with two-step verification on, after entering an authenticator code on this session
 * (good for 12 hours). Server: /api/auth/ea/admin/* (lib/accounts/admin.js); every action is audited.
 * Admins never see or set passwords: invites and reset links only.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { Notice, Field, useAction, fmtDate, fmtWhen, device } from './ProfilePage.jsx'
import BuiltByCredit from '../components/BuiltByCredit.jsx'
import s from './AccountPages.module.css'
import { rememberAdmin } from '../lib/siteContent.js'

async function api(path, body) {
  const r = await fetch(`/api/auth/ea/admin/${path}`, body
    ? { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
    : { credentials: 'same-origin' })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) { const e = new Error(j.message || 'Something went wrong. Please try again.'); e.code = j.code; throw e }
  return j
}

const STATUS_LABEL = { active: 'Active', invited: 'Invited', unverified: 'Unverified', banned: 'Banned' }
const Status = ({ v }) => <span className={`${s.st} ${s[`st_${v}`] || ''}`}>{STATUS_LABEL[v] || v}</span>
const METHOD = { credential: 'Password', google: 'Google' }
const ROLE_LABEL = { site_admin: 'Subsite Admin', editor: 'Editor' }
const roleText = (r) => `${ROLE_LABEL[r.role] || r.role} · /${r.site}`

const ACTION_LABEL = {
  'admin.unlock': 'Opened admin tools', 'admin.unlock_failed': 'Wrong admin code', 'admin.invite': 'Invited', 'admin.reinvite': 'Sent a new invite',
  'admin.update': 'Edited account', 'admin.change_email': 'Changed email', 'admin.resend_verification': 'Resent verification email',
  'admin.send_reset': 'Sent password-reset link', 'admin.revoke_sessions': 'Signed out everywhere', 'admin.ban': 'Banned', 'admin.unban': 'Unbanned',
  'admin.delete': 'Deleted account', 'admin.delete_refused': 'Delete refused (wrong admin password)',
  'user.signin': 'Signed in', 'user.signin_failed': 'Wrong password', 'user.signin_locked': 'Sign-in locked (too many wrong passwords)',
  'user.signout': 'Signed out', 'user.password_changed': 'Changed password', 'user.password_reset': 'Set password from email link',
  'user.2fa_setup_started': 'Started two-step setup', 'user.2fa_on': 'Turned on two-step verification', 'user.2fa_off': 'Turned off two-step verification',
  'user.2fa_new_backup_codes': 'Made new backup codes', 'user.passkey_added': 'Added a passkey', 'user.passkey_removed': 'Removed a passkey',
  'user.signin_method_added': 'Added a sign-in method', 'user.signin_method_removed': 'Removed a sign-in method',
  'user.email_change_requested': 'Asked to change email', 'user.email_verified': 'Confirmed email', 'user.profile_updated': 'Updated profile',
  'user.signup': 'Sign-up', 'system.spike_alert': 'Unusual-activity alert sent', 'system.deleted_unverified': 'Deleted (email never confirmed)',
  'admin.contact_release': 'Delivered a held contact message', 'admin.contact_delete': 'Deleted a contact message',
  'contact.received': 'Contact message delivered', 'contact.held': 'Contact message held as likely spam', 'contact.blocked': 'Contact message blocked',
  'admin.site_role_grant': 'Given a subsite role', 'admin.site_role_revoke': 'Subsite role removed',
  'user.signin_handoff': 'Signed in on a partner site',
  'content.edit': 'Edited a map panel item', 'content.reset': 'Reset a map panel item', 'content.order': 'Reordered a map panel',
  'content.remove': 'Removed a map panel item', 'content.restore': 'Restored a map panel item', 'content.mediaAdd': 'Added a popup photo',
  'content.mediaEdit': 'Edited a popup photo', 'content.mediaOrder': 'Reordered popup photos', 'content.mediaRemove': 'Removed a popup photo',
  'content.mediaRestore': 'Restored a popup photo', 'content.copyFromDev': 'Copied panel edits from dev',
  'user.session_revoked': 'Signed out a device', 'user.other_sessions_revoked': 'Signed out other devices', 'user.deleted_own_account': 'Deleted their account',
}
function eventText(e) {
  const base = ACTION_LABEL[e.action] || COLL_ACTION[e.action.replace(/^collections\./, '')] || e.action
  const d = e.details || {}
  if (d.site && d.role) return `${base}: ${ROLE_LABEL[d.role] || d.role} on /${d.site}`
  const extra = d.method ? ` (${METHOD[d.method] || d.method})` : d.reason ? `: ${d.reason}` : d.to && d.from ? ` ${d.from} → ${d.to}` : d.role?.to ? ` (role ${d.role.from} → ${d.role.to})` : ''
  return base + extra
}

function Mini({ u, big, huge }) {
  const [broken, setBroken] = useState(false)
  const cls = `${s.mini} ${big ? s.miniBig : ''} ${huge ? s.miniHuge : ''}`
  if (u.image && !broken) return <img className={cls} src={u.image} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
  return <div className={`${cls} ${s.miniInitial}`} aria-hidden="true">{(u.name || u.email || '?').trim()[0].toUpperCase()}</div>
}

// ---------- gate ----------

function Unlock({ email, onDone }) {
  const [code, setCode] = useState('')
  const a = useAction()
  const submit = async (e) => {
    e.preventDefault()
    if (await a.run(() => api('unlock', { code: code.trim() }))) onDone()
    else setCode('')
  }
  return (
    <div className={s.unlockBox}>
      <p className={s.text}>Signed in as {email}. Enter the 6-digit code from your authenticator app to open the admin tools. They stay open on this device for 12 hours, or until you sign out.</p>
      <form className={`${s.form} ph-no-capture`} onSubmit={submit}>
        <Field label="Authenticator code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} autoFocus />
        <button className={s.primary} disabled={a.busy || code.length !== 6}>Open admin tools</button>
      </form>
      <Notice>{a.error}</Notice>
    </div>
  )
}

// ---------- users ----------

const ACCESS = [['user', 'Regular user', 'Can sign in and use their account. No editing.'],
  ['site_admin', 'Subsite Admin on…', 'Runs one subsite: its map panel, collections and Editors.'],
  ['editor', 'Editor on…', 'Adds and edits entries in the collections they are given on one subsite.'],
  ['admin', 'Administrator', 'Everything on every subsite, plus these admin tools.']]

function InviteForm({ onInvited, subsites = [] }) {
  const [open, setOpen] = useState(false)
  const [email, setEmail] = useState(''), [name, setName] = useState(''), [access, setAccess] = useState('user'), [site, setSite] = useState('')
  const a = useAction()
  const onSite = access === 'site_admin' || access === 'editor'
  const submit = async (e) => {
    e.preventDefault()
    const body = { action: 'invite', email: email.trim(), name: name.trim(), role: access === 'admin' ? 'admin' : 'user', ...(onSite ? { siteRole: access, site } : {}) }
    const r = await a.run(() => api('action', body), `Invite sent to ${email.trim()}${onSite ? ` as ${ROLE_LABEL[access]} on /${site}` : ''}.`)
    if (r) { setEmail(''); setName(''); setAccess('user'); setSite(''); setOpen(false); onInvited(r.userId) }
  }
  if (!open) return <><button className={s.small} onClick={() => setOpen(true)}>Invite someone…</button><Notice kind="ok">{a.ok}</Notice></>
  return (
    <form className={`${s.panel} ${s.form} ph-no-capture`} onSubmit={submit}>
      <p className={s.text}>They get an email with a link to set their password (or sign in with Google using this address). The link works for 7 days.</p>
      <Field label="Email" type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
      <Field label="Name (optional)" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
      <fieldset className={s.accessPick}><legend className={s.label}>Access</legend>
        {ACCESS.map(([k, label, help]) => (
          <label key={k} className={`${s.accessOpt} ${access === k ? s.accessOn : ''}`}>
            <input type="radio" name="access" value={k} checked={access === k} onChange={() => setAccess(k)} />
            <span><strong>{label}</strong><small>{help}</small></span>
          </label>
        ))}
      </fieldset>
      {onSite && (
        <label className={s.field}><span className={s.label}>Subsite</span>
          <select className={s.select} value={site} onChange={(e) => setSite(e.target.value)}>
            <option value="">Pick a subsite…</option>
            {subsites.map((x) => <option key={x.key} value={x.key}>{x.name} ({x.path})</option>)}
          </select>
          {access === 'site_admin' && <span className={s.metaBlock}>They'll need to turn on two-step verification before they can edit.</span>}
          {access === 'editor' && <span className={s.metaBlock}>They can't edit until that subsite's admin gives them collections (People, in its editing panel).</span>}
        </label>
      )}
      <div className={s.inline}>
        <button className={s.small} disabled={a.busy || !email.trim() || (onSite && !site)}>Send invite</button>
        <button type="button" className={s.smallGhost} onClick={() => setOpen(false)}>Cancel</button>
      </div>
      <Notice>{a.error}</Notice>
    </form>
  )
}

// The users list and each person's record (design: docs/mockups/admin-users-redesign.html). The list is for scanning:
// fixed-height rows, one line per value, the most actionable facts only, a ⋯ menu of shortcuts. Everything about a
// person, and every action, lives on their record at /admin/users/<id> (its own URL: Back, new tab and links work).

const ACCESS_FILTER = [['', 'All access'], ['admin', 'Administrators'], ['site_admin', 'Subsite Admins'], ['editor', 'Editors'], ['user', 'Regular accounts']]
const needsTwoStep = (u, roles = u.siteRoles || []) => !u.twoFactorEnabled && (u.role === 'admin' || roles.some((r) => r.role === 'site_admin'))
function accessText(u) {
  if (u.role === 'admin') return 'Administrator'
  const r = u.siteRoles || []
  if (!r.length) return null
  return `${ROLE_LABEL[r[0].role]} · /${r[0].site}${r.length > 1 ? ` +${r.length - 1}` : ''}`
}
function ago(iso) {
  if (!iso) return null
  const mins = (Date.now() - new Date(iso)) / 60000
  if (mins < 2) return 'Just now'
  if (mins < 60) return `${Math.round(mins)} min ago`
  if (mins < 60 * 24) return `${Math.round(mins / 60)} h ago`
  const days = mins / 60 / 24
  if (days < 2) return 'Yesterday'
  if (days < 7) return `${Math.round(days)} days ago`
  return fmtDate(iso)
}
const userPath = (id) => `/admin/users/${encodeURIComponent(id)}`

/** The main everyday action for someone, by their status (also the record's header button). */
function mainAction(u) {
  if (u.status === 'invited') return { action: 'sendReset', label: 'Send new invite', ok: 'New invite sent.' }
  if (u.status === 'unverified') return { action: 'resendVerification', label: 'Resend verification email', ok: 'Verification email sent.' }
  return { action: 'sendReset', label: 'Send password-reset link', ok: 'Password-reset link sent.' }
}

/**
 * The ⋯ menu: shortcuts only (every one is also on the record). Destructive items open the record's Danger zone.
 * Keyboard: Enter/Space opens, arrows move, Escape closes and returns focus to the button.
 */
function RowMenu({ u, self, onDone, onRecord, quickRun }) {
  const [open, setOpen] = useState(false), [pos, setPos] = useState(null)
  const btn = useRef(null), menu = useRef(null)
  useEffect(() => {
    if (!open) return
    const close = (e) => { if (!menu.current?.contains(e.target) && !btn.current?.contains(e.target)) setOpen(false) }
    const shut = () => setOpen(false)
    document.addEventListener('mousedown', close)
    window.addEventListener('scroll', shut, true); window.addEventListener('resize', shut)
    menu.current?.querySelector('[role=menuitem]')?.focus()
    return () => { document.removeEventListener('mousedown', close); window.removeEventListener('scroll', shut, true); window.removeEventListener('resize', shut) }
  }, [open])
  const m = mainAction(u)
  const items = [
    { label: m.label, run: () => quickRun(m.action, {}, m.ok) },
    u.status === 'unverified' && { label: 'Mark email as verified', run: () => window.confirm(`Mark ${u.email} as verified without them clicking the link?`) && quickRun('update', { emailVerified: true }, 'Marked as verified.') },
    !self && u.lastSignIn && { label: 'Sign out on all devices', run: () => window.confirm(`Sign ${u.email} out on every device?`) && quickRun('revokeSessions', {}, 'Signed out on all devices.') },
    { label: 'Give a subsite role…', hint: 'Opens their record', run: () => onRecord('roles') },
    { label: 'Copy email address', run: () => navigator.clipboard?.writeText(u.email).then(() => onDone(`Copied ${u.email}.`)) },
    !self && 'sep',
    !self && (u.banned ? { label: 'Unban', run: () => quickRun('unban', {}, 'Ban lifted.') } : { label: 'Ban…', danger: true, run: () => onRecord('danger-ban') }),
    !self && { label: 'Delete…', danger: true, hint: 'Opens the Danger zone on their record', run: () => onRecord('danger') },
  ].filter(Boolean)
  const keys = (e) => {
    const all = [...menu.current.querySelectorAll('[role=menuitem]')], i = all.indexOf(document.activeElement)
    if (e.key === 'Escape') { setOpen(false); btn.current.focus() }
    else if (e.key === 'ArrowDown') { e.preventDefault(); all[(i + 1) % all.length].focus() }
    else if (e.key === 'ArrowUp') { e.preventDefault(); all[(i - 1 + all.length) % all.length].focus() }
    else if (e.key === 'Tab') setOpen(false)
  }
  return (
    <div className={s.menuWrap} onClick={(e) => e.stopPropagation()}>
      <button ref={btn} type="button" className={`${s.kebab} ${open ? s.kebabOpen : ''}`} aria-label={`Actions for ${u.name || u.email}`} aria-haspopup="menu" aria-expanded={open}
        onClick={() => {
          // position: fixed, from the button, so the table's scroll box can't clip it; opens upward near the bottom of the screen
          const r = btn.current.getBoundingClientRect(), up = r.bottom + 340 > window.innerHeight && r.top > 340
          setPos({ right: Math.max(8, window.innerWidth - r.right), ...(up ? { bottom: window.innerHeight - r.top + 6 } : { top: r.bottom + 6 }) }); setOpen(!open)
        }}>⋯</button>
      {open && (
        <div ref={menu} className={s.menu} style={pos} role="menu" aria-label={`Actions for ${u.name || u.email}`} onKeyDown={keys}>
          <div className={s.menuHead}>{u.name || u.email}</div>
          {items.map((it, i) => it === 'sep' ? <div key={i} className={s.menuSep} role="separator" /> : (
            <button key={i} type="button" role="menuitem" className={`${s.menuItem} ${it.danger ? s.menuDanger : ''}`} onClick={() => { setOpen(false); it.run() }}>
              {it.label}{it.hint && <small>{it.hint}</small>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function UsersTab({ meId }) {
  const navigate = useNavigate()
  const [search, setSearch] = useState(''), [status, setStatus] = useState(''), [role, setRole] = useState(''), [page, setPage] = useState(1)
  const [data, setData] = useState(null), [err, setErr] = useState('')
  const a = useAction()
  const load = useCallback(() => {
    const p = new URLSearchParams({ search, status, role, page: String(page) })
    return api(`users?${p}`).then((j) => { setData(j); setErr('') }).catch((e) => setErr(e.message))
  }, [search, status, role, page])
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t) }, [load])
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1
  const quickRun = (u) => (action, fields, okText) => a.run(() => api('action', { action, id: u.id, ...fields }), `${u.name || u.email}: ${okText}`).then((r) => { if (r) load() })
  const [note, setNote] = useState('')
  return (
    <>
      <div className={s.toolbar}>
        <input className={s.input} type="search" placeholder="Search name or email" aria-label="Search users" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} />
        <select className={s.select} aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1) }}>
          <option value="">All statuses</option>{Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select className={s.select} aria-label="Access" value={role} onChange={(e) => { setRole(e.target.value); setPage(1) }}>
          {ACCESS_FILTER.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <InviteForm subsites={data?.subsites} onInvited={(uid) => navigate(userPath(uid))} />
      </div>
      <Notice>{err || a.error}</Notice>
      <Notice kind="ok">{a.ok || note}</Notice>
      <div className={s.tableWrap}>
        <table className={`${s.table} ${s.usersTable}`}>
          <colgroup><col style={{ width: '38%' }} /><col style={{ width: '15%' }} /><col style={{ width: '27%' }} /><col style={{ width: '14%' }} /><col style={{ width: '6%' }} /></colgroup>
          <thead><tr><th>Person</th><th>Status</th><th>Access</th><th>Last active</th><th><span className={s.srOnly}>Actions</span></th></tr></thead>
          <tbody>
            {data?.users.map((u) => {
              const access = accessText(u), warn = needsTwoStep(u)
              return (
                <tr key={u.id} className={s.rowLink} onClick={() => navigate(userPath(u.id))}>
                  <td><div className={s.person}><Mini u={u} big />
                    <div className={s.who}><Link to={userPath(u.id)} className={s.whoName} onClick={(e) => e.stopPropagation()}>{u.name || u.email}</Link>
                      <span title={u.email}>{u.email}</span></div></div></td>
                  <td><Status v={u.status} /></td>
                  <td title={(u.siteRoles || []).map(roleText).join(', ') || undefined}>{access || <span className={s.muted}>—</span>}
                    {warn && <span className={s.warnLine}>⚠ Needs two-step to edit</span>}</td>
                  <td title={u.lastSignIn ? fmtWhen(u.lastSignIn) : undefined}>{ago(u.lastSignIn) || (u.status === 'invited' ? '—' : 'Never')}</td>
                  <td><RowMenu u={u} self={u.id === meId} quickRun={quickRun(u)} onDone={(t) => { setNote(t); setTimeout(() => setNote(''), 4000) }}
                    onRecord={(section) => navigate(`${userPath(u.id)}#${section}`)} /></td>
                </tr>
              )
            })}
            {data && data.users.length === 0 && <tr><td colSpan={5} className={s.meta}>No accounts match.</td></tr>}
          </tbody>
        </table>
      </div>
      {data && <div className={s.pager}>
        <span>{data.total} account{data.total === 1 ? '' : 's'}</span>
        {pages > 1 && <><button className={s.link} disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button><span>Page {page} of {pages}</span><button className={s.link} disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button></>}
      </div>}
    </>
  )
}

// ---------- one person's record ----------

/** label · value · action, one fact per row (the GOV.UK "summary list") */
function Row({ k, children, sub, action }) {
  return (
    <div className={s.slRow}>
      <div className={s.slKey}>{k}</div>
      <div className={s.slVal}>{children}{sub && <span className={s.metaBlock}>{sub}</span>}</div>
      <div className={s.slAct}>{action}</div>
    </div>
  )
}
const LinkBtn = ({ children, ...p }) => <button type="button" className={s.link} {...p}>{children}</button>

function RolesSection({ u, d, onChanged, openForm }) {
  const [adding, setAdding] = useState(openForm)
  const [site, setSite] = useState(''), [role, setRole] = useState('site_admin')
  const a = useAction()
  const subsites = d.subsites || [], roles = d.siteRoles || []
  const name = (k) => subsites.find((x) => x.key === k)?.name || k
  const edits = (k) => {
    const g = (d.grants || []).filter((x) => x.site === k)
    if (!g.length) return 'No collections yet'
    return g.some((x) => x.collectionId == null) ? 'Edits all collections' : `Edits: ${g.map((x) => x.name || 'a removed collection').join(', ')}`
  }
  const change = async (action, r, okText) => {
    if (await a.run(() => api('action', { action, id: u.id, site: r.site, role: r.role }), okText)) { setSite(''); setAdding(false); onChanged() }
  }
  return (
    <section className={s.section} id="roles">
      <h2 className={`${s.h2} ${s.h2Row}`}>Subsite roles {!adding && <button className={s.smallGhost} onClick={() => setAdding(true)}>Give a role</button>}</h2>
      {u.role === 'admin' && <p className={s.meta}>Administrators can already do everything on every subsite.</p>}
      {adding && (
        <form className={`${s.inline} ${s.panel}`} onSubmit={(e) => { e.preventDefault(); change('grantSiteRole', { site, role }, `${ROLE_LABEL[role]} on /${site} given.`) }}>
          <select className={s.select} aria-label="Role" value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="site_admin">Subsite Admin</option><option value="editor">Editor</option>
          </select>
          <span className={s.meta}>on</span>
          <select className={s.select} aria-label="Subsite" value={site} onChange={(e) => setSite(e.target.value)} autoFocus>
            <option value="">Pick a subsite…</option>
            {subsites.map((x) => <option key={x.key} value={x.key} disabled={roles.some((r) => r.site === x.key && r.role === role)}>{x.name} ({x.path})</option>)}
          </select>
          <button className={s.small} disabled={a.busy || !site}>Give role</button>
          <button type="button" className={s.smallGhost} onClick={() => setAdding(false)}>Cancel</button>
          {role === 'site_admin' && site && !u.twoFactorEnabled && <span className={s.metaBlock}>They'll need two-step verification on before they can use it.</span>}
          {role === 'editor' && site && <span className={s.metaBlock}>Which collections they edit is set by that subsite's admins (People, in its editing panel).</span>}
        </form>
      )}
      {roles.length === 0 ? <p className={s.meta}>No subsite roles.</p> : (
        <table className={`${s.table} ${s.rolesTable}`}>
          <colgroup><col style={{ width: '34%' }} /><col style={{ width: '24%' }} /><col style={{ width: '30%' }} /><col style={{ width: '12%' }} /></colgroup>
          <thead><tr><th>Subsite</th><th>Role</th><th>Given</th><th><span className={s.srOnly}>Remove</span></th></tr></thead>
          <tbody>
            {roles.map((r) => (
              <tr key={`${r.site}/${r.role}`}>
                <td>{name(r.site)} <span className={s.muted}>/{r.site}</span></td>
                <td>{ROLE_LABEL[r.role] || r.role}{r.role === 'editor' && <span className={s.metaBlock}>{edits(r.site)}</span>}</td>
                <td>{fmtDate(r.grantedAt)}{r.grantedByEmail ? <span className={s.metaBlock}>by {r.grantedByEmail}</span> : null}</td>
                <td className={s.right}><LinkBtn disabled={a.busy} onClick={() => { if (window.confirm(`Remove ${ROLE_LABEL[r.role]} on /${r.site} from ${u.email}?`)) change('revokeSiteRole', r, 'Role removed.') }}>Remove</LinkBtn></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Notice>{a.error}</Notice><Notice kind="ok">{a.ok}</Notice>
    </section>
  )
}

function UserRecord({ id, meId }) {
  const navigate = useNavigate()
  const { hash } = useLocation()
  const [d, setD] = useState(null), [err, setErr] = useState('')
  const [events, setEvents] = useState([]), [evPage, setEvPage] = useState(1), [more, setMore] = useState(false)
  const [edit, setEdit] = useState(null)      // 'name' | 'email' | 'role'
  const [danger, setDanger] = useState(hash === '#danger-ban' ? 'ban' : null)  // 'ban' | 'delete'
  const [v1, setV1] = useState(''), [v2, setV2] = useState('')
  const top = useAction(), prof = useAction(), sec = useAction(), dz = useAction()
  const load = useCallback(() => api(`user?id=${encodeURIComponent(id)}`).then((j) => { setD(j); setEvents(j.events); setEvPage(1); setMore(j.moreEvents) }).catch((e) => setErr(e.message)), [id])
  useEffect(() => { setD(null); load() }, [load])
  useEffect(() => {
    if (!d || !hash) return
    const el = document.getElementById(hash.slice(1).replace(/-ban$/, ''))
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [d, hash])
  if (err) return <Notice>{err}</Notice>
  if (!d) return <p className={s.meta}>Loading…</p>
  const u = d.user, self = u.id === meId, m = mainAction(u)
  const run = (who) => async (action, fields, okText) => {
    const r = await who.run(() => api('action', { action, id: u.id, ...fields }), okText)
    if (r) { setEdit(null); setDanger(null); setV1(''); setV2(''); if (action === 'delete') navigate('/admin/users'); else load() }
    return r
  }
  const showMore = () => api(`user?id=${encodeURIComponent(id)}&events=${evPage + 1}`).then((j) => { setEvents((e) => [...e, ...j.events]); setEvPage(evPage + 1); setMore(j.moreEvents) })
  const startEdit = (k, val = '') => { setEdit(k); setV1(val) }
  const warn2fa = needsTwoStep(u, d.siteRoles)
  const methods = d.methods.map((x) => METHOD[x.method] || x.method)
  return (
    <>
      <div className={s.recHead}>
        <Mini u={u} huge />
        <div className={s.grow}>
          <h1 className={s.recName}>{u.name || u.email}</h1>
          <div className={s.recSub}>
            <span>{u.email}</span><Status v={u.status} />
            {u.role === 'admin' && <span className={s.chip}>Administrator</span>}
            {(d.siteRoles || []).map((r) => <span key={`${r.site}/${r.role}`} className={s.chip}>{ROLE_LABEL[r.role]} · /{r.site}</span>)}
            {self && <span className={s.chip}>You</span>}
          </div>
        </div>
        <div className={s.recActs}>
          <button className={s.smallGhost} disabled={top.busy} onClick={() => run(top)(m.action, {}, m.ok)}>{m.label}</button>
          <RowMenu u={{ ...u, lastSignIn: d.sessions.length ? d.sessions[0].createdAt : null }} self={self} quickRun={run(top)} onDone={() => {}}
            onRecord={(sec2) => { if (sec2 === 'danger-ban') setDanger('ban'); else if (sec2 === 'danger') setDanger('delete'); document.getElementById(sec2.replace(/-ban$/, ''))?.scrollIntoView({ behavior: 'smooth' }) }} />
        </div>
      </div>
      <Notice>{top.error}</Notice><Notice kind="ok">{top.ok}</Notice>
      {u.banned && <p className={s.error}><strong>Banned.</strong> {u.banReason}</p>}
      {warn2fa && <p className={s.warnBox}>⚠ Two-step verification is off, so they can't open editing{u.role === 'admin' ? ' or the admin tools' : ` on ${(d.siteRoles || []).filter((r) => r.role === 'site_admin').map((r) => `/${r.site}`).join(', ')}`} yet. They turn it on from their own account page.</p>}

      <section className={s.section}>
        <h2 className={s.h2}>Profile</h2>
        <div className={s.sl}>
          {edit === 'name' ? (
            <Row k="Name"><form className={`${s.inline} ph-no-capture`} onSubmit={(e) => { e.preventDefault(); run(prof)('update', { name: v1 }, 'Name saved.') }}>
              <input className={s.input} aria-label="Name" maxLength={100} value={v1} onChange={(e) => setV1(e.target.value)} autoFocus />
              <button className={s.small} disabled={prof.busy || !v1.trim()}>Save</button><button type="button" className={s.smallGhost} onClick={() => setEdit(null)}>Cancel</button></form></Row>
          ) : <Row k="Name" action={<LinkBtn onClick={() => startEdit('name', u.name)}>Change</LinkBtn>}>{u.name || '—'}</Row>}
          {edit === 'email' ? (
            <Row k="Email"><form className={`${s.form} ph-no-capture`} onSubmit={(e) => { e.preventDefault(); run(prof)('changeEmail', { email: v1 }, 'Email changed. A confirmation link went to the new address, and a notice to the old one.') }}>
              <Field label="New email" type="email" autoComplete="off" value={v1} onChange={(e) => setV1(e.target.value)} autoFocus hint="Marked unverified until they click the link sent to the new address." />
              <div className={s.inline}><button className={s.small} disabled={prof.busy || !v1.trim()}>Change email</button><button type="button" className={s.smallGhost} onClick={() => setEdit(null)}>Cancel</button></div></form></Row>
          ) : (
            <Row k="Email" sub={u.emailVerified ? 'Verified' : 'Not verified yet'}
              action={<>{u.status === 'unverified' && <><LinkBtn onClick={() => run(prof)('resendVerification', {}, 'Verification email sent.')}>Resend link</LinkBtn><LinkBtn onClick={() => window.confirm('Mark this email as verified without them clicking the link?') && run(prof)('update', { emailVerified: true }, 'Marked as verified.')}>Mark verified</LinkBtn></>}
                {!self && <LinkBtn onClick={() => startEdit('email', u.email)}>Change</LinkBtn>}</>}>{u.email}</Row>
          )}
          {edit === 'role' ? (
            <Row k="Account type"><form className={s.inline} onSubmit={(e) => { e.preventDefault(); if (window.confirm(`Make ${u.email} ${v1 === 'admin' ? 'an administrator' : 'a regular user'}?`)) run(prof)('update', { role: v1 }, 'Account type changed.') }}>
              <select className={s.select} aria-label="Account type" value={v1} onChange={(e) => setV1(e.target.value)} autoFocus><option value="user">User</option><option value="admin">Administrator</option></select>
              <button className={s.small} disabled={prof.busy || v1 === u.role}>Save</button><button type="button" className={s.smallGhost} onClick={() => setEdit(null)}>Cancel</button></form></Row>
          ) : (
            <Row k="Account type" sub={u.role === 'admin' ? 'Can do everything on every subsite, and use these admin tools' : 'Can do what their subsite roles allow'}
              action={!self && <LinkBtn onClick={() => startEdit('role', u.role)}>Change</LinkBtn>}>{u.role === 'admin' ? 'Administrator' : 'User'}</Row>
          )}
          <Row k="Joined">{fmtDate(u.createdAt)}</Row>
        </div>
        <Notice>{prof.error}</Notice><Notice kind="ok">{prof.ok}</Notice>
      </section>

      <section className={s.section}>
        <h2 className={s.h2}>Sign-in and security</h2>
        <div className={s.sl}>
          <Row k="Sign-in methods" sub={d.passkeys.length ? `${d.passkeys.length} passkey${d.passkeys.length > 1 ? 's' : ''}` : 'No passkeys'}>{methods.length ? methods.join(', ') : 'None yet (invite not accepted)'}</Row>
          <Row k="Two-step" sub={warn2fa ? <span className={s.warnLine}>Needed for their {u.role === 'admin' ? 'Administrator account' : 'Subsite Admin role'}</span> : null}>{u.twoFactorEnabled ? 'On' : 'Off'}</Row>
          <Row k="Devices" action={!self && d.sessions.length > 0 && <LinkBtn onClick={() => window.confirm(`Sign ${u.email} out on every device?`) && run(sec)('revokeSessions', {}, 'Signed out on all devices.')}>Sign out everywhere</LinkBtn>}>
            {d.sessions.length ? d.sessions.map((x, i) => <span key={i} className={s.device}>{device(x.userAgent || '')}<span className={s.metaBlock}>Signed in {fmtWhen(x.createdAt)}</span></span>) : 'Not signed in anywhere'}
          </Row>
          <Row k="Password" sub="Admins never see or set passwords"
            action={<LinkBtn onClick={() => run(sec)('sendReset', {}, u.status === 'invited' ? 'New invite sent.' : 'Password-reset link sent.')}>{u.status === 'invited' ? 'Send new invite' : 'Send reset link'}</LinkBtn>}>
            {methods.includes('Password') ? 'Set' : 'Not set'}</Row>
        </div>
        <Notice>{sec.error}</Notice><Notice kind="ok">{sec.ok}</Notice>
      </section>

      <RolesSection u={u} d={d} onChanged={load} openForm={hash === '#roles'} />

      <section className={s.section}>
        <h2 className={s.h2}>Activity</h2>
        {events.length === 0 ? <p className={s.meta}>Nothing yet.</p> : (
          <ul className={s.activity}>
            {events.map((e, i) => (
              <li key={i}>
                <span className={s.muted}>{fmtWhen(e.at)}</span>
                <span>{eventText(e)}
                  {e.actorId && e.actorId !== u.id ? <span className={s.muted}> · by {e.actorEmail || 'a deleted account'}</span> : null}
                  {e.targetId && e.targetId !== u.id && e.targetEmail ? <span className={s.muted}> · on {e.targetEmail}</span> : null}</span>
                <span className={`${s.muted} ${s.right}`}>{e.details?.site ? `/${e.details.site}` : ''}</span>
              </li>
            ))}
          </ul>
        )}
        {more && <p><button className={s.smallGhost} onClick={showMore}>Show more</button></p>}
      </section>

      {!self && (
        <section className={s.section} id="danger">
          <h2 className={s.h2}>Danger zone</h2>
          <div className={s.dangerZone}>
            <div className={s.dzRow}>
              <div><strong>{u.banned ? 'Lift the ban' : 'Ban this account'}</strong><span className={s.metaBlock}>{u.banned ? 'They can sign in again.' : 'Signs them out everywhere and blocks sign-in. You can lift it later.'}</span></div>
              {u.banned ? <button className={s.dangerButton} disabled={dz.busy} onClick={() => run(dz)('unban', {}, 'Ban lifted.')}>Unban</button>
                : danger !== 'ban' && <button className={s.dangerButton} onClick={() => { setDanger('ban'); setV1('') }}>Ban…</button>}
            </div>
            {danger === 'ban' && !u.banned && (
              <form className={`${s.form} ${s.dzForm} ph-no-capture`} onSubmit={(e) => { e.preventDefault(); run(dz)('ban', { reason: v1 }, 'Banned and signed out everywhere.') }}>
                <Field label="Reason (kept in the audit log)" autoComplete="off" maxLength={500} value={v1} onChange={(e) => setV1(e.target.value)} autoFocus />
                <div className={s.inline}><button className={s.dangerButton} disabled={dz.busy || !v1.trim()}>Ban this account</button><button type="button" className={s.smallGhost} onClick={() => setDanger(null)}>Cancel</button></div>
              </form>
            )}
            <div className={s.dzRow}>
              <div><strong>Delete this account</strong><span className={s.metaBlock}>Permanent. Their sign-in methods, passkeys and devices go; the audit log keeps its record.</span></div>
              {danger !== 'delete' && <button className={s.dangerButton} onClick={() => { setDanger('delete'); setV1(''); setV2('') }}>Delete…</button>}
            </div>
            {danger === 'delete' && (
              <form className={`${s.form} ${s.dzForm} ph-no-capture`} onSubmit={(e) => { e.preventDefault(); run(dz)('delete', { confirmEmail: v1, password: v2 }, 'Account deleted.') }}>
                <Field label={`Type their email (${u.email}) to confirm`} type="email" autoComplete="off" value={v1} onChange={(e) => setV1(e.target.value)} autoFocus />
                <Field label="Your password" type="password" autoComplete="current-password" value={v2} onChange={(e) => setV2(e.target.value)} />
                <div className={s.inline}><button className={s.dangerButton} disabled={dz.busy || v1.trim().toLowerCase() !== u.email.toLowerCase() || !v2}>Delete permanently</button><button type="button" className={s.smallGhost} onClick={() => setDanger(null)}>Cancel</button></div>
              </form>
            )}
          </div>
          <Notice>{dz.error}</Notice><Notice kind="ok">{dz.ok}</Notice>
        </section>
      )}
    </>
  )
}


function AuditTab() {
  const [page, setPage] = useState(1)
  const [data, setData] = useState(null), [err, setErr] = useState('')
  useEffect(() => { api(`audit?page=${page}`).then(setData).catch((e) => setErr(e.message)) }, [page])
  return (
    <>
      <p className={s.text}>Every admin action and account security event. This log can't be edited or deleted.</p>
      <Notice>{err}</Notice>
      <div className={s.tableWrap}>
        <table className={s.table}>
          <thead><tr><th>When</th><th>What</th><th>Account</th><th>By</th><th>IP</th></tr></thead>
          <tbody>
            {data?.events.map((e) => (
              <tr key={e.id}>
                <td style={{ whiteSpace: 'nowrap' }}>{fmtWhen(e.at)}</td>
                <td>{eventText(e)}</td>
                <td>{e.targetEmail || (e.targetId ? (e.details?.email || 'deleted account') : e.details?.account === 'none' ? 'no such account' : '—')}</td>
                <td>{e.actorId ? (e.actorId === e.targetId ? 'self' : e.actorEmail || 'deleted account') : '—'}</td>
                <td>{e.ip && !/^[0:.]*1?$|^127\./.test(e.ip) ? e.ip : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data && <div className={s.pager}>
        <button className={s.link} disabled={page <= 1} onClick={() => setPage(page - 1)}>Newer</button>
        <span>Page {page}</span>
        <button className={s.link} disabled={data.events.length < data.pageSize} onClick={() => setPage(page + 1)}>Older</button>
      </div>}
    </>
  )
}

// ---------- subsites (collections oversight, docs/COLLECTIONS_PLAN.md §6) ----------

const COLL_ACTION = {
  createCollection: 'Created collection', updateCollection: 'Edited collection', moveCollection: 'Moved collection', reorderCollections: 'Reordered collections', resetSubCollections: 'Applied settings to sub-collections',
  removeCollection: 'Moved collection to Trash', attachSite: 'Showed collection on another subsite', detachSite: 'Took collection off a subsite',
  grantEditor: 'Made an Editor', revokeEditor: 'Removed an Editor', inviteEditor: 'Invited a new Editor', createEntry: 'Added entry', updateEntry: 'Edited entry',
  removeEntry: 'Moved entry to Trash', addPhoto: 'Added photo', updatePhoto: 'Edited photo details', removePhoto: 'Removed photo', reorderPhotos: 'Reordered photos',
  restore: 'Restored from Trash', restorePhoto: 'Restored photo', restoreRevision: 'Restored an earlier version',
}
const collApi = async (path, body) => {
  const r = await fetch(`/api/auth/ea/collections/${path}`, body
    ? { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
    : { credentials: 'same-origin' })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.message || 'Something went wrong. Please try again.')
  return j
}
function collEventText(e) {
  if (e.action.startsWith('admin.')) return eventText(e)
  const k = e.action.replace(/^collections\./, '')
  const d = e.details || {}
  const what = d.title || d.name || d.email || ''
  return `${COLL_ACTION[k] || k}${what ? `: ${what}` : ''}`
}

function SubsitesTab() {
  const [site, setSite] = useState(''), [actor, setActor] = useState(null), [page, setPage] = useState(1)
  const [data, setData] = useState(null), [err, setErr] = useState('')
  const a = useAction()
  const load = useCallback(() => {
    const p = new URLSearchParams({ site, actor: actor?.id || '', page: String(page) })
    return collApi(`overview?${p}`).then((j) => { setData(j); setErr('') }).catch((e) => setErr(e.message))
  }, [site, actor, page])
  useEffect(() => { load() }, [load])
  if (!data) return <><Notice>{err}</Notice>{!err && <p className={s.text}>Loading…</p>}</>
  const nameOf = (k) => data.subsites.find((x) => x.key === k)?.name || k
  const active = data.subsites.filter((x) => data.members.some((m) => m.site === x.key) || data.collections.some((c) => c.homeSite === x.key))
  const shown = site ? active.filter((x) => x.key === site) : active
  const restore = (t) => a.run(() => collApi('action', { action: 'restore', batch: t.batch }), `Restored “${t.label}”.`).then((ok) => ok && load())
  const tree = (key) => {
    const list = data.collections.filter((c) => c.homeSite === key)
    const out = []
    const walk = (parentId, depth) => list.filter((c) => c.parentId === parentId).forEach((c) => { out.push({ c, depth }); walk(c.id, depth + 1) })
    walk(null, 0)
    return out
  }
  const person = (m) => <button className={s.link} onClick={() => { setActor({ id: m.userId, email: m.email }); setPage(1) }} title="Show only their activity">{m.name || m.email}</button>
  return (
    <>
      <p className={s.text}>Every subsite with people or collections. You can do anything a Subsite Admin can: open the subsite, then “Edit panel”. Subsite Admins are appointed from each account under Users.</p>
      <div className={s.toolbar}>
        <select className={s.select} aria-label="Subsite" value={site} onChange={(e) => { setSite(e.target.value); setPage(1) }}>
          <option value="">All subsites</option>
          {data.subsites.map((x) => <option key={x.key} value={x.key}>{x.name} ({x.path})</option>)}
        </select>
        {actor && <span className={s.meta}>Activity by {actor.email} <button className={s.link} onClick={() => setActor(null)}>Show everyone</button></span>}
      </div>
      <Notice>{err || a.error}</Notice>
      <Notice kind="ok">{a.ok}</Notice>
      {!shown.length && <p className={s.meta}>No people or collections {site ? `on ${nameOf(site)}` : 'anywhere'} yet.</p>}
      {shown.map((x) => {
        const mem = data.members.filter((m) => m.site === x.key)
        const grantsOf = (uid) => data.grants.filter((g) => g.site === x.key && g.userId === uid)
        const collName = (cid) => (cid == null ? 'all collections' : data.collections.find((c) => c.id === cid)?.name || 'a removed collection')
        const rows = tree(x.key)
        return (
          <section key={x.key} className={s.section}>
            <h2 className={s.h2}>{x.name} <a className={s.meta} href={x.path} target="_blank" rel="noopener noreferrer">{x.path} ↗</a></h2>
            <ul className={s.list}>
              {mem.length === 0 && <li className={s.meta}>No Subsite Admins or Editors.</li>}
              {mem.map((m) => (
                <li key={`${m.userId}/${m.role}`} className={s.listRow}>
                  <span>{person(m)} <span className={s.badge}>{ROLE_LABEL[m.role]}</span>
                    <span className={s.metaBlock}>{m.email}{m.role === 'editor' ? ` · edits ${grantsOf(m.userId).map((g) => collName(g.collectionId)).join(', ') || 'nothing yet'}` : ''}</span></span>
                  <span className={s.meta}>since {fmtDate(m.grantedAt)}</span>
                </li>
              ))}
            </ul>
            <div className={s.tableWrap}>
              <table className={s.table}>
                <thead><tr><th>Collection</th><th>Status</th><th>Entries</th></tr></thead>
                <tbody>
                  {!rows.length && <tr><td colSpan={3} className={s.meta}>No collections.</td></tr>}
                  {rows.map(({ c, depth }) => (
                    <tr key={c.id}>
                      <td style={{ paddingLeft: 8 + depth * 18 }}>{depth ? '↳ ' : ''}{c.name}{c.alsoOn?.length ? <span className={s.metaBlock}>also on {c.alsoOn.map((k) => `/${k}`).join(', ')}</span> : null}</td>
                      <td>{c.hidden ? 'Hidden' : 'Published'}</td>
                      <td>{c.entries}{c.noPhoto ? <span className={s.metaBlock}>{c.noPhoto} need a photo</span> : null}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )
      })}

      <section className={s.section}>
        <h2 className={s.h2}>Trash</h2>
        {(() => {
          const t = data.trash.filter((x) => !site || x.site === site)
          if (!t.length) return <p className={s.meta}>Nothing in the Trash.</p>
          return (
            <ul className={s.list}>
              {t.map((x) => (
                <li key={`${x.kind}-${x.site}-${x.batch}`} className={s.listRow}>
                  <span>{x.label} <span className={s.meta}>· {x.kind === 'collection' ? `collection${x.collections > 1 ? ` + ${x.collections - 1} inside` : ''}${x.entries ? `, ${x.entries} entries` : ''}` : `entry in ${x.inCollection}`} · {x.site ? `/${x.site}` : ''}</span>
                    <span className={s.metaBlock}>removed {fmtWhen(x.removedAt)}{x.removedBy ? ` by ${x.removedBy}` : ''}</span></span>
                  <button className={s.small} disabled={a.busy} onClick={() => restore(x)}>Restore</button>
                </li>
              ))}
            </ul>
          )
        })()}
      </section>

      <section className={s.section}>
        <h2 className={s.h2}>Activity{site ? ` on ${nameOf(site)}` : ''}{actor ? ` by ${actor.email}` : ''}</h2>
        <div className={s.tableWrap}>
          <table className={s.table}>
            <thead><tr><th>When</th><th>What</th><th>Subsite</th><th>By</th></tr></thead>
            <tbody>
              {!data.activity.length && <tr><td colSpan={4} className={s.meta}>Nothing yet.</td></tr>}
              {data.activity.map((e) => (
                <tr key={e.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{fmtWhen(e.at)}</td>
                  <td>{collEventText(e)}</td>
                  <td>{e.details?.site ? `/${e.details.site}` : '—'}</td>
                  <td>{e.actorEmail ? <button className={s.link} onClick={() => { setActor({ id: e.actorId, email: e.actorEmail }); setPage(1) }}>{e.actorEmail}</button> : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className={s.pager}>
          <button className={s.link} disabled={page <= 1} onClick={() => setPage(page - 1)}>Newer</button>
          <span>Page {page}</span>
          <button className={s.link} disabled={data.activity.length < data.pageSize} onClick={() => setPage(page + 1)}>Older</button>
        </div>
      </section>
    </>
  )
}

const TOPIC = { question: 'Question', data: 'Data problem', bug: 'Something broken', partner: 'Working together', account: 'Account', other: 'Other' }
const REASON = {
  links: 'more than 2 links', markup: 'link code', pitch: 'sales/spam wording', 'link-in-name': 'link in the name', caps: 'mostly capitals',
  'daily-cap': 'over the 20-a-day limit', honeypot: 'filled the hidden bot field', 'form-too-fast': 'sent too fast', 'form-missing': 'no form timer',
  'form-bad-signature': 'faked form timer', 'form-expired': 'form open over 2 hours',
}
const VERDICT = [['held', 'Held as spam'], ['accepted', 'Delivered'], ['bot', 'Bots']]
const VERDICT_HELP = {
  held: 'Messages that got past the bot checks but looked like spam, so they were not emailed. Deliver any that are real. Deleted automatically after 90 days.',
  accepted: 'Messages emailed to the contact address. Deleted automatically after a year.',
  bot: 'Submissions caught by the bot traps (only the first 500 characters are kept). Deleted automatically after 30 days.',
}

function MessagesTab() {
  const [verdict, setVerdict] = useState('held')
  const [page, setPage] = useState(1)
  const [data, setData] = useState(null), [err, setErr] = useState('')
  const a = useAction()
  const load = useCallback(() => api(`messages?verdict=${verdict}&page=${page}`).then((j) => { setData(j); setErr('') }).catch((e) => setErr(e.message)), [verdict, page])
  useEffect(() => { load() }, [load])
  const act = async (action, m, okText) => { if (await a.run(() => api('action', { action, id: m.id }), okText)) load() }
  return (
    <>
      <div className={s.toolbar}>
        {VERDICT.map(([v, l]) => (
          <button key={v} className={`${s.tab} ${verdict === v ? s.tabOn : ''}`} onClick={() => { setVerdict(v); setPage(1) }}>{l} ({data?.counts?.[v] || 0})</button>
        ))}
      </div>
      <p className={s.meta}>{VERDICT_HELP[verdict]}</p>
      <Notice>{err || a.error}</Notice>
      <Notice kind="ok">{a.ok}</Notice>
      {data && !data.messages.length && <p className={s.text}>No messages here.</p>}
      {data?.messages.map((m) => (
        <article key={m.id} className={s.msg}>
          <div className={s.msgHead}>
            <strong>{m.name}</strong> <span className={s.meta}>&lt;{m.email}&gt; · {TOPIC[m.topic] || m.topic} · {fmtWhen(m.at)} · #{m.id}</span>
          </div>
          {m.reasons?.length > 0 && <p className={s.msgWhy}>Why: {m.reasons.map((r) => REASON[r] || r).join(', ')}</p>}
          <p className={s.msgBody}>{m.message}</p>
          <div className={s.actions}>
            {m.verdict !== 'accepted' && <button className={s.small} disabled={a.busy} onClick={() => act('releaseMessage', m, 'Delivered to the contact inbox.')}>Deliver it</button>}
            <a className={s.smallGhost} href={`mailto:${encodeURIComponent(m.email)}?subject=${encodeURIComponent('Re: your message to EarthAtlas')}`}>Reply</a>
            <button className={s.dangerButton} disabled={a.busy} onClick={() => { if (window.confirm(`Delete message #${m.id} from ${m.email}? This can't be undone.`)) act('deleteMessage', m, 'Message deleted.') }}>Delete</button>
          </div>
        </article>
      ))}
      {data && (data.page > 1 || data.messages.length === data.pageSize) && <div className={s.pager}>
        <button className={s.link} disabled={page <= 1} onClick={() => setPage(page - 1)}>Newer</button>
        <span>Page {page}</span>
        <button className={s.link} disabled={data.messages.length < data.pageSize} onClick={() => setPage(page + 1)}>Older</button>
      </div>}
    </>
  )
}

// ---------- page ----------

export default function AdminUsersPage() {
  const { id } = useParams()
  const [st, setSt] = useState(null)
  const [tab, setTab] = useState('users')
  const [meId, setMeId] = useState(null)
  // Remember this browser has an admin, so map pages offer "Edit panel" (src/lib/siteContent.js)
  const refresh = useCallback(() => api('status').then((x) => { rememberAdmin(['locked', 'unlocked', 'needs-2fa'].includes(x.state)); setSt(x) }).catch(() => setSt({ state: 'error' })), [])
  useEffect(() => { document.title = 'Users · EarthAtlas admin'; refresh() }, [refresh])
  useEffect(() => { if (st?.state === 'unlocked') fetch('/api/auth/get-session', { credentials: 'same-origin' }).then((r) => r.json()).then((j) => setMeId(j?.user?.id || null)) }, [st?.state])
  const lockNow = async () => { await api('lock', {}).catch(() => {}); refresh() }

  let body
  if (!st) body = <p className={s.text}>Loading…</p>
  else if (st.state === 'signed-out') body = <p className={s.text}>Admin tools need an EarthAtlas admin account. <a href="/account/signin">Sign in</a>, then come back to this page.</p>
  else if (st.state === 'not-admin') body = <p className={s.text}>This page is for EarthAtlas administrators only.</p>
  else if (st.state === 'needs-2fa') body = <p className={s.text}>Admin tools need two-step verification. Turn it on under <a href="/account">Your account → Two-step verification</a>, then come back.</p>
  else if (st.state === 'locked') body = <Unlock email={st.email} onDone={refresh} />
  else if (st.state === 'unlocked' && id) body = <><Link to="/admin/users" className={s.back}>← All users</Link><UserRecord id={id} meId={meId} /></>
  else if (st.state === 'unlocked') {
    body = (
      <>
        <div className={s.tabs} role="tablist">
          <button role="tab" className={`${s.tab} ${tab === 'users' ? s.tabOn : ''}`} onClick={() => setTab('users')}>Users</button>
          <button role="tab" className={`${s.tab} ${tab === 'messages' ? s.tabOn : ''}`} onClick={() => setTab('messages')}>Messages</button>
          <button role="tab" className={`${s.tab} ${tab === 'subsites' ? s.tabOn : ''}`} onClick={() => setTab('subsites')}>Subsites</button>
          <button role="tab" className={`${s.tab} ${tab === 'audit' ? s.tabOn : ''}`} onClick={() => setTab('audit')}>Audit log</button>
        </div>
        {tab === 'users' ? <UsersTab meId={meId} /> : tab === 'messages' ? <MessagesTab /> : tab === 'subsites' ? <SubsitesTab /> : <AuditTab />}
      </>
    )
  } else body = <Notice>Couldn't reach the server. Reload to try again.</Notice>

  return (
    <main className={`${s.page} ${s.pageTop}`}>
      <div className={`${s.card} ${s.adminCard}`}>
        <div className={s.topRow}>
          <a href="/" className={s.brand}>EarthAtlas</a>
          <span className={s.meta}>
            <a href="/account" className={s.link}>Your account</a>
            {st?.state === 'unlocked' && <> · Open until {fmtWhen(st.unlockedUntil)} · <button className={s.link} onClick={lockNow}>Lock</button></>}
          </span>
        </div>
        {!(id && st?.state === 'unlocked') && <h1 className={s.title}>Users</h1>}
        <div>{body}</div>
      </div>
      <div className={`${s.credit} ${s.creditAdmin}`}><BuiltByCredit variant="light" /></div>
    </main>
  )
}
