/**
 * /api/auth/* — EarthAtlas user accounts (Better Auth, lib/accounts/auth.js).
 * vercel.json rewrites /api/auth/:path* here; Better Auth routes on the original pathname.
 *
 * On a partner domain outside earthatlas.org (lib/accounts/handoff.js), Better Auth runs as that domain's own
 * instance (host-only cookie), which also answers GET /api/auth/ea-handoff/finish.
 *
 * Plus EarthAtlas endpoints:
 *   GET /api/auth/ea/handoff?to=<partner URL> — earthatlas.org only: hand the signed-in session to a partner domain
 *   GET /api/auth/ea/form — { formToken, turnstileSiteKey, signupsOpen } for the account forms
 *       (formToken = server-signed render time, lib/accounts/guard.js)
 *   GET /api/auth/ea/export — the signed-in user's own data as a JSON download ("Download my data").
 *       Never includes password hashes, tokens, 2FA secrets or passkey keys.
 *   POST /api/auth/ea/contact — the /contact form (lib/accounts/contact.js; same-origin only)
 *   /api/auth/ea/admin/* — admin tools (lib/accounts/admin.js):
 *       GET  status                  → { state, unlockedUntil }  (state: signed-out | not-admin | needs-2fa | locked | unlocked)
 *       POST unlock { code }         → authenticator code opens admin tools on this session for 12 h
 *       POST lock
 *       GET  users?search&status&role&page · GET user?id · GET audit?page · GET messages?verdict&page
 *       POST action { action, ...fields }  (invite, update, changeEmail, resendVerification, sendReset,
 *                                           revokeSessions, ban, unban, delete,
 *                                           releaseMessage, deleteMessage)
 *       GET  content?site            → a site's panel content + removed images (lib/content/siteContent.js)
 *       POST content-action { site, action, ... }   (edit, reset, order, remove, restore, media*)
 *       POST content-upload?site&node&caption&credit&creditHref&width&height  (body = image bytes)
 *   GET /api/auth/ea/roles?site — the caller's own standing on one subsite (lib/accounts/siteRoles.js), never cached
 *   GET /api/auth/ea/collections?site — public: published collections + entries shown on a subsite (CDN-cached ~1 min)
 *   POST /api/auth/ea/collections/web-photo — editors: one photo fetched from a public web address (lib/content/webPhoto.js)
 *   /api/auth/ea/collections/* — editing (lib/content/collections.js; permission per subsite, writes same-origin only):
 *     GET manage?site · GET history?entry · POST action · POST photo?entry=… (WebP bytes)
 *   GET /api/auth/ea/content?site — the public read of a site's panel content (CDN-cached ~1 min)
 *
 * Better Auth's own /api/auth/admin/* routes are closed to the web: they would skip the 2FA unlock and
 * the audit log, and include set-user-password / impersonation, which EarthAtlas admins must not have.
 */
import { getAuth, turnstileSiteKey, SIGNUPS_OPEN, usersPool, SCHEMA } from '../lib/accounts/auth.js'
import { issueFormToken } from '../lib/accounts/guard.js'
import { isPartnerHost, startHandoff } from '../lib/accounts/handoff.js'
import { audit, requestIp } from '../lib/accounts/audit.js'
import { ContactError, submitContact } from '../lib/accounts/contact.js'
import { adminSiteContent, contentAction, siteContent, uploadMedia } from '../lib/content/siteContent.js'
import { CollectionError, collectionAction, collectionsForSite, collectionsOverview, entryHistory, manageCollections, uploadPhoto, fetchWebPhoto } from '../lib/content/collections.js'
import { RoleError, siteStanding, rolesOf, SUBSITES } from '../lib/accounts/siteRoles.js'
import { AdminError, adminAction, adminStanding, auditLog, contactMessages, getUser, listUsers, lock, unlock } from '../lib/accounts/admin.js'

const SECURITY_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
}

function withHeaders(res) {
  const out = new Response(res.body, res)
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) if (!out.headers.has(k)) out.headers.set(k, v)
  signedInHint(out.headers)
  return out
}

/**
 * The avatar hint (src/components/AccountAvatar.jsx): whenever a response sets or clears the session cookie, set or
 * clear `earthatlas.signed_in=1` alongside it, same lifetime and domain. It is readable by pages (not HttpOnly) and
 * carries nothing but "someone may be signed in here": pages use it only to decide whether to ask /get-session, so
 * visitors never cost a request. The session itself stays in the HttpOnly cookie.
 */
const HINT = 'earthatlas.signed_in'
function signedInHint(headers) {
  const all = headers.getSetCookie ? headers.getSetCookie() : []
  const sess = all.find((c) => /^(__Secure-)?earthatlas\.session_token=/.test(c))
  if (!sess) return
  const attr = (name) => new RegExp(`;\\s*${name}=([^;]*)`, 'i').exec(sess)?.[1]
  const value = sess.split(';')[0].split('=').slice(1).join('=')
  const maxAge = attr('Max-Age'), domain = attr('Domain'), expires = attr('Expires')
  const clearing = !value || maxAge === '0' || (expires && Date.parse(expires) < Date.now())
  const parts = [`${HINT}=${clearing ? '' : '1'}`, 'Path=/', 'SameSite=Lax']
  if (domain) parts.push(`Domain=${domain}`)
  if (/;\s*Secure/i.test(sess)) parts.push('Secure')
  if (clearing) parts.push('Max-Age=0')
  else if (maxAge) parts.push(`Max-Age=${maxAge}`)
  else if (expires) parts.push(`Expires=${expires}`)
  headers.append('Set-Cookie', parts.join('; '))
}

async function sameOrigin(req) {
  const origin = req.headers.get('origin')
  if (!origin) return false
  const ctx = await getAuth(new URL(req.url).host).$context
  return ctx.isTrustedOrigin ? ctx.isTrustedOrigin(origin) : (ctx.trustedOrigins || []).includes(origin)
}

async function exportMyData(req) {
  const session = await getAuth().api.getSession({ headers: req.headers })
  if (!session) return Response.json({ message: 'Sign in first.' }, { status: 401 })
  const id = session.user.id
  const q = (sql) => usersPool().query(sql, [id]).then((r) => r.rows)
  const [[user], signInMethods, sessions, passkeys] = await Promise.all([
    q(`SELECT name, email, "emailVerified", image, role, "twoFactorEnabled", "createdAt", "updatedAt" FROM ${SCHEMA}."user" WHERE id = $1`),
    q(`SELECT "providerId" AS method, "createdAt" AS added FROM ${SCHEMA}.account WHERE "userId" = $1 ORDER BY "createdAt"`),
    q(`SELECT "createdAt" AS "signedIn", "expiresAt", "ipAddress", "userAgent" FROM ${SCHEMA}.session WHERE "userId" = $1 ORDER BY "createdAt" DESC`),
    q(`SELECT name, "deviceType", "backedUp", "createdAt" FROM ${SCHEMA}.passkey WHERE "userId" = $1 ORDER BY "createdAt"`),
  ])
  const body = JSON.stringify({ exportedAt: new Date().toISOString(), source: 'https://earthatlas.org', user, signInMethods, sessions, passkeys }, null, 2)
  return new Response(body, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': 'attachment; filename="earthatlas-my-data.json"' } })
}

async function adminApi(req, sub) {
  const url = new URL(req.url)
  const GET = req.method === 'GET', POST = req.method === 'POST'
  if (sub === 'content-upload' && POST) {
    try {
      return Response.json(await uploadMedia(req.headers, url.searchParams, Buffer.from(await req.arrayBuffer())))
    } catch (e) {
      if (e instanceof AdminError) return Response.json({ message: e.message, code: e.code }, { status: e.status })
      console.error('[content] upload error', e)
      return Response.json({ message: 'The image did not upload. Please try again.' }, { status: 500 })
    }
  }
  const body = POST ? await req.json().catch(() => ({})) : {}
  try {
    if (sub === 'content' && GET) return Response.json(await adminSiteContent(req.headers, url.searchParams.get('site')))
    if (sub === 'content-action' && POST) return Response.json(await contentAction(req.headers, body.action, body))
    if (sub === 'status' && GET) {
      const s = await adminStanding(req.headers)
      return Response.json({ state: s.state, unlockedUntil: s.unlockedUntil || null, email: s.user?.email || null })
    }
    if (sub === 'unlock' && POST) return Response.json(await unlock(req.headers, body.code))
    if (sub === 'lock' && POST) return Response.json(await lock(req.headers))
    if (sub === 'action' && POST) return Response.json(await adminAction(req.headers, url.origin, body.action, body))
    if (GET && ['users', 'user', 'audit', 'messages'].includes(sub)) {
      // Reads use the same gate as actions (adminAction's requireUnlocked), via a no-op check.
      const s = await adminStanding(req.headers)
      if (s.state !== 'unlocked') throw new AdminError(s.state === 'signed-out' ? 401 : 403, 'Admin tools are locked.', s.state.toUpperCase().replace('-', '_'))
      const p = Object.fromEntries(url.searchParams)
      if (sub === 'users') return Response.json(await listUsers(p))
      if (sub === 'user') return Response.json(await getUser(p.id, p))
      if (sub === 'messages') return Response.json(await contactMessages(p))
      return Response.json(await auditLog(p))
    }
    return Response.json({ message: 'Not found.' }, { status: 404 })
  } catch (e) {
    if (e instanceof AdminError) return Response.json({ message: e.message, code: e.code }, { status: e.status })
    console.error('[accounts] admin error', e)
    return Response.json({ message: 'Something went wrong. Please try again.' }, { status: 500 })
  }
}

async function collectionsApi(req, sub) {
  const url = new URL(req.url)
  const GET = req.method === 'GET', POST = req.method === 'POST'
  const fail = (e) => {
    if (e instanceof CollectionError || e instanceof RoleError) return Response.json({ message: e.message, code: e.code }, { status: e.status })
    console.error('[collections] error', e)
    return Response.json({ message: 'Something went wrong. Please try again.' }, { status: 500 })
  }
  if (POST && !(await sameOrigin(req))) return Response.json({ message: 'Forbidden.' }, { status: 403 })
  try {
    if (sub === '' && GET) {
      // Public and the same for everyone: the CDN keeps it ~1 minute.
      const out = Response.json(await collectionsForSite(url.searchParams.get('site')))
      out.headers.set('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=600')
      return out
    }
    const priv = (body) => { const out = Response.json(body); out.headers.set('Cache-Control', 'private, no-store'); return out }
    if (sub === 'manage' && GET) return priv(await manageCollections(req.headers, url.searchParams.get('site')))
    if (sub === 'history' && GET) return priv(await entryHistory(req.headers, url.searchParams.get('entry')))
    if (sub === 'overview' && GET) return priv(await collectionsOverview(req.headers, Object.fromEntries(url.searchParams)))
    if (sub === 'action' && POST) { const body = await req.json().catch(() => ({})); return priv(await collectionAction(req.headers, body.action, body, url.origin)) }
    if (sub === 'web-photo' && POST) {
      const p = await fetchWebPhoto(req.headers, await req.json().catch(() => ({})))
      return new Response(p.buf, { headers: { 'content-type': p.type, 'x-photo-host': p.host, 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' } })
    }
    if (sub === 'photo' && POST) return priv(await uploadPhoto(req.headers, url.searchParams, Buffer.from(await req.arrayBuffer())))
    return Response.json({ message: 'Not found.' }, { status: 404 })
  } catch (e) { return fail(e) }
}

// The account-deletion email link. Better Auth answers a refused link with raw JSON (signed out: 404
// FAILED_TO_GET_USER_INFO; bad or used token: an error). Send people to a page that explains instead.
async function deleteCallback(req) {
  let res
  try { res = await getAuth().handler(req) } catch (e) { console.error('[accounts] delete callback', e) }
  if (res && res.status < 400) return res
  const signedIn = !!(await getAuth().api.getSession({ headers: req.headers }).catch(() => null))
  return new Response(null, { status: 302, headers: { Location: `/account/delete-link?reason=${signedIn ? 'expired' : 'signin'}` } })
}

export async function handleAuth(req) {
  // Dark until the accounts launch: without its settings, every accounts route is simply not there.
  if (!process.env.USERS_DATABASE_URL || !process.env.BETTER_AUTH_SECRET) return withHeaders(Response.json({ message: 'Not found.' }, { status: 404 }))
  const { pathname, host } = new URL(req.url)
  // Partner domains (lib/accounts/handoff.js): earthatlas.org hands its session over with a one-time code
  if (pathname === '/api/auth/ea/handoff' && req.method === 'GET') {
    if (isPartnerHost(host)) return withHeaders(Response.json({ message: 'Not found.' }, { status: 404 }))
    try {
      return withHeaders(await startHandoff(req, getAuth(), { audit, requestIp }))
    } catch (e) {
      console.error('[accounts] handoff error', e)
      return withHeaders(Response.json({ message: 'Something went wrong. Please try again.' }, { status: 500 }))
    }
  }
  if (pathname === '/api/auth/ea/form' && req.method === 'GET') {
    return withHeaders(Response.json({ formToken: issueFormToken(), turnstileSiteKey: turnstileSiteKey(), signupsOpen: SIGNUPS_OPEN }))
  }
  if (pathname === '/api/auth/ea/export' && req.method === 'GET') return withHeaders(await exportMyData(req))
  if (pathname === '/api/auth/ea/contact' && req.method === 'POST') {
    if (!(await sameOrigin(req))) return withHeaders(Response.json({ message: 'Forbidden.' }, { status: 403 }))
    try {
      return withHeaders(Response.json(await submitContact(req)))
    } catch (e) {
      if (e instanceof ContactError) return withHeaders(Response.json({ message: e.message }, { status: e.status }))
      console.error('[contact] error', e)
      return withHeaders(Response.json({ message: 'Something went wrong. Please try again.' }, { status: 500 }))
    }
  }
  if (pathname === '/api/auth/ea/roles' && req.method === 'GET') {
    // Only ever about the caller. With ?site: their level + sign-in state there; without: every live role they hold.
    try {
      const site = new URL(req.url).searchParams.get('site')
      let body
      if (site) {
        const st = await siteStanding(req.headers, site)
        body = { site, level: st.level, state: st.state }
      } else {
        const session = await getAuth().api.getSession({ headers: req.headers })
        body = session ? { admin: session.user.role === 'admin', roles: await rolesOf(session.user.id), subsites: SUBSITES } : { admin: false, roles: [] }
      }
      const out = Response.json(body)
      out.headers.set('Cache-Control', 'private, no-store')
      return withHeaders(out)
    } catch (e) {
      if (e instanceof RoleError) return withHeaders(Response.json({ message: e.message, code: e.code }, { status: e.status }))
      console.error('[roles] error', e)
      return withHeaders(Response.json({ message: 'Something went wrong. Please try again.' }, { status: 500 }))
    }
  }
  if (pathname === '/api/auth/ea/collections' || pathname.startsWith('/api/auth/ea/collections/')) {
    return withHeaders(await collectionsApi(req, pathname.slice('/api/auth/ea/collections'.length).replace(/^\//, '')))
  }
  if (pathname === '/api/auth/ea/content' && req.method === 'GET') {
    // Public and the same for everyone: the CDN keeps it ~1 minute, so a page load almost never reaches the database.
    try {
      const out = Response.json(await siteContent(new URL(req.url).searchParams.get('site')))
      out.headers.set('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=600')
      return withHeaders(out)
    } catch (e) {
      if (e instanceof AdminError) return withHeaders(Response.json({ message: e.message }, { status: e.status }))
      console.error('[content] read error', e)
      return withHeaders(Response.json({ message: 'Unavailable.' }, { status: 503 }))
    }
  }
  if (pathname.startsWith('/api/auth/ea/admin/')) {
    // State-changing admin calls must come from our own pages (Better Auth checks Origin on its routes; do the same here).
    if (req.method !== 'GET' && !(await sameOrigin(req))) return withHeaders(Response.json({ message: 'Forbidden.' }, { status: 403 }))
    return withHeaders(await adminApi(req, pathname.slice('/api/auth/ea/admin/'.length)))
  }
  if (pathname.startsWith('/api/auth/admin/')) return withHeaders(Response.json({ message: 'Not found.' }, { status: 404 }))
  if (pathname === '/api/auth/delete-user/callback' && req.method === 'GET') return withHeaders(await deleteCallback(req))
  try {
    return withHeaders(await getAuth(host).handler(req))
  } catch (e) {
    console.error('[accounts] handler error', e)
    return withHeaders(Response.json({ message: 'Something went wrong. Please try again.' }, { status: 500 }))
  }
}

export default { fetch: handleAuth }
