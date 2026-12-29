/**
 * Per-subsite roles (docs/COLLECTIONS_PLAN.md §1). Table: content.site_role (lib/accounts/sql/005_site_roles.sql).
 *
 *   Admin          auth."user".role = 'admin' — everything, every subsite (unchanged; lib/accounts/admin.js)
 *   Subsite Admin  content.site_role role 'site_admin' on one subsite
 *   Editor         content.site_role role 'editor' on one subsite (which collections: content.collection_grant, step 2)
 *
 * One account can hold any number of these, different on each subsite. A Subsite Admin's power ends at
 * their subsite: every check here takes the subsite and looks only at that subsite's rows.
 *
 * Sign-in strength: Admins and Subsite Admins need two-step verification plus the authenticator unlock
 * (auth.admin_unlock, 12 h — the same one /admin/users uses). Editors only need to be signed in.
 */
import { getAuth, usersPool, SCHEMA } from './auth.js'

const q = (sql, params = []) => usersPool().query(sql, params).then((r) => r.rows)

/**
 * Subsites that can have their own admins and editors. Key = the route (/shoreline) and the `site`
 * value stored everywhere (content.nav_node, content.site_role). Keys are database keys: never rename one.
 */
export const SUBSITES = [
  { key: 'shoreline', name: 'Shoreline Ecosystems', path: '/shoreline' },
  // /friends-staging: the /shoreline page under its own site id, where Friends tries changes (unlisted; src/main.jsx)
  { key: 'friends-staging', name: 'Shoreline Ecosystems · Staging', path: '/friends-staging' },
  { key: 'sanjuan-docks', name: 'San Juan Docks', path: '/sanjuan-docks' },
  { key: 'permits', name: 'Permits', path: '/permits' },
  { key: 'risks', name: 'Risks', path: '/risks' },
  { key: 'spillrisk', name: 'Spill Scenarios', path: '/spillrisk' },
  { key: 'paclink', name: 'Pacific Link Spill Scenarios', path: '/paclink' },
  { key: 'spills', name: 'Fossil Fuel Spills & Releases', path: '/spills' },
  { key: 'species-of-concern', name: 'Species of Concern', path: '/species-of-concern' },
  { key: 'ships', name: 'Ships', path: '/ships' },
  { key: 'shiptraffic', name: 'Ship Traffic', path: '/shiptraffic' },
  { key: 'whalewatch', name: 'Whale Watch', path: '/whalewatch' },
  { key: 'happywhale', name: 'HappyWhale', path: '/happywhale' },
  { key: 'forestmonitor', name: 'Forest Monitor', path: '/forestmonitor' },
  { key: 'fire', name: 'Fire', path: '/fire' },
  { key: 'quakes', name: 'Quakes', path: '/quakes' },
  { key: 'carbon', name: 'Carbon', path: '/carbon' },
  { key: 'birdsong', name: 'Birdsong', path: '/birdsong' },
  { key: 'inmotion', name: 'In Motion', path: '/inmotion' },
]
const SUBSITE_KEYS = new Set(SUBSITES.map((x) => x.key))
export const isSubsite = (site) => SUBSITE_KEYS.has(site)
export const ROLES = ['site_admin', 'editor']
export const ROLE_LABEL = { site_admin: 'Subsite Admin', editor: 'Editor' }

export class RoleError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code }
}

/** Live roles of one account: [{ site, role, grantedAt, grantedBy, grantedByEmail }]. */
export async function rolesOf(userId) {
  return q(`SELECT r.site, r.role, r.granted_at AS "grantedAt", r.granted_by AS "grantedBy", g.email AS "grantedByEmail"
    FROM content.site_role r LEFT JOIN ${SCHEMA}."user" g ON g.id = r.granted_by
    WHERE r.user_id = $1 AND r.revoked_at IS NULL ORDER BY r.site, r.role`, [userId])
}

/** Live roles on one subsite: [{ userId, email, name, role, ... }]. */
export async function membersOf(site) {
  return q(`SELECT r.user_id AS "userId", u.email, u.name, r.role, r.granted_at AS "grantedAt"
    FROM content.site_role r JOIN ${SCHEMA}."user" u ON u.id = r.user_id
    WHERE r.site = $1 AND r.revoked_at IS NULL ORDER BY r.role, lower(u.email)`, [site])
}

function checkSiteRole(site, role) {
  if (!isSubsite(site)) throw new RoleError(400, 'Unknown subsite.', 'BAD_SITE')
  if (!ROLES.includes(role)) throw new RoleError(400, 'Unknown role.', 'BAD_ROLE')
}

/** Give a role on a subsite. Returns { granted: false } if they already had it. */
export async function grantRole({ userId, site, role, by }) {
  checkSiteRole(site, role)
  const rows = await q(`INSERT INTO content.site_role (user_id, site, role, granted_by) VALUES ($1, $2, $3, $4)
    ON CONFLICT (user_id, site, role) WHERE revoked_at IS NULL DO NOTHING RETURNING id`, [userId, site, role, by])
  return { granted: rows.length > 0 }
}

/** Take a role away (the row stays, marked revoked). Returns { revoked: false } if they didn't have it. */
export async function revokeRole({ userId, site, role, by }) {
  checkSiteRole(site, role)
  const rows = await q(`UPDATE content.site_role SET revoked_at = now(), revoked_by = $4
    WHERE user_id = $1 AND site = $2 AND role = $3 AND revoked_at IS NULL RETURNING id`, [userId, site, role, by])
  return { revoked: rows.length > 0 }
}

/**
 * The caller's standing on one subsite — the single permission check every subsite write goes through.
 * Returns { level, state, session, user, site } where
 *   level: 'none' | 'editor' | 'site_admin' | 'admin'   (what they could do here once fully signed in)
 *   state: 'signed-out' | 'ok' | 'needs-2fa' | 'locked' (admin levels need 2FA + unlock; editors are 'ok' once signed in)
 */
export async function siteStanding(headers, site) {
  if (!isSubsite(site)) throw new RoleError(400, 'Unknown subsite.', 'BAD_SITE')
  const session = await getAuth().api.getSession({ headers })
  if (!session) return { level: 'none', state: 'signed-out', site }
  const { user } = session
  if (user.banned) return { level: 'none', state: 'ok', session, user, site }
  let level = 'none'
  if (user.role === 'admin') level = 'admin'
  else {
    const rows = await q(`SELECT role FROM content.site_role WHERE user_id = $1 AND site = $2 AND revoked_at IS NULL`, [user.id, site])
    if (rows.some((r) => r.role === 'site_admin')) level = 'site_admin'
    else if (rows.some((r) => r.role === 'editor')) level = 'editor'
  }
  if (level === 'admin' || level === 'site_admin') {
    if (!user.twoFactorEnabled) return { level, state: 'needs-2fa', session, user, site }
    const [row] = await q(`SELECT 1 FROM ${SCHEMA}.admin_unlock WHERE session_id = $1 AND user_id = $2 AND expires_at > now()`, [session.session.id, user.id])
    if (!row) return { level, state: 'locked', session, user, site }
  }
  return { level, state: 'ok', session, user, site }
}

const RANK = { none: 0, editor: 1, site_admin: 2, admin: 3 }

/** Throw unless the caller is at least `need` ('editor' | 'site_admin' | 'admin') on this subsite, fully signed in. */
export async function requireSite(headers, site, need) {
  const s = await siteStanding(headers, site)
  if (s.state === 'signed-out') throw new RoleError(401, 'Sign in first.', 'SIGNED_OUT')
  if (RANK[s.level] < RANK[need]) throw new RoleError(403, "You don't have permission for that on this site.", 'NO_PERMISSION')
  if (s.state === 'needs-2fa') throw new RoleError(403, 'Turn on two-step verification first.', 'NEEDS_2FA')
  if (s.state === 'locked') throw new RoleError(403, 'Enter your authenticator code to open admin tools.', 'LOCKED')
  return s
}

/** Does this account hold a live Subsite Admin role anywhere? (who may use the authenticator unlock) */
export async function isAnySiteAdmin(userId) {
  const [row] = await q(`SELECT 1 FROM content.site_role WHERE user_id = $1 AND role = 'site_admin' AND revoked_at IS NULL LIMIT 1`, [userId])
  return !!row
}
