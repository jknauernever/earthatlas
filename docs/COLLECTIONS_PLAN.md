# Collections — design (2026-11-11, not built)

People an admin trusts build named **collections** of map entries (example: *Nurdle Collection Projects*) on an EarthAtlas subsite. Many client organizations (Friends of the San Juans is the first) will each run their own subsites, so **every permission is scoped to one subsite** and organizations never see or touch each other's collections.

Builds on what exists: Better Auth accounts (`docs/USER_ACCOUNTS_PLAN.md`), the admin gate + audit log (`lib/accounts/admin.js`, `auth.audit_log`), and in-place panel editing (`docs/SITE_CONTENT_ADMIN.md`, `NavAdmin.jsx`, `content.*` tables).

---

## 1. Roles

| Role | Scope | Can do |
|---|---|---|
| **Admin** (Josh; `user.role = 'admin'`, unchanged) | Everything, every subsite | All below, on any subsite. Appoint and remove Subsite Admins. Oversight console (§6). Move a collection to another subsite. |
| **Subsite Admin** | One subsite | Create / rename / delete whole collections on that subsite; nest and un-nest them; show them on other subsites they also admin; appoint and remove Editors there; open that subsite's Trash and restore anything. |
| **Editor** | Chosen collections on one subsite | Add / edit / remove entries in the collections they're granted (and collections nested inside those). Restore entries from those collections' Trash. |
| Visitor | — | Sees published collections on the map. |

- **One account, many roles.** A person can be Subsite Admin on `/shoreline`, Editor on two collections on `/spills`, and nothing anywhere else. Roles are rows, not a single field on the user.
- A Subsite Admin's power stops at their subsite's edge: they cannot see other subsites' people, collections or trash, and cannot grant anything outside their subsite.
- Nobody can raise their own role or grant a role above their own. Only the Admin appoints Subsite Admins.

**Sign-in strength**
- Subsite Admins: two-step verification + the same authenticator unlock as `/admin/users` (12 h). They manage people, so they get the admin-grade gate.
- Editors: signed-in, verified email. 2FA encouraged, not required (field volunteers on phones).

## 2. Collections

- **Home subsite.** Every collection belongs to exactly one subsite. That subsite's admins own it and its editors come from there.
- **Shown on other subsites.** A collection can also appear on other subsites, but only ones where the person attaching it is also a Subsite Admin (normally the same organization's other sites, e.g. `/shoreline` and `explore.sanjuans.org`). Ownership and editing always stay with the home subsite. The Admin can attach anywhere and can move a collection's home.
- **Nesting.** A collection may sit inside another collection on the same home subsite (max 3 levels, no loops). A nested collection shows wherever its parent shows. Un-nesting puts it back at the top level. Editor grants flow down: an Editor of a parent can edit everything inside it.
- **Fields:** name, short description (same light formatting as entries), pin color + glyph (existing glyph set), order among siblings, **Hidden** switch (lets an organization build a collection before the public sees it; off by default when created → hidden until a Subsite Admin publishes it).

## 3. Entries (fixed structure)

| Field | Rule |
|---|---|
| Title | required, ≤ 120 characters |
| Location | one point on the map (required) |
| Photos | one or more, max 12; each has an optional caption and a credit (defaults to the person who added it); shown as a gallery in the popup |
| Description | short, ≤ 2,000 characters; light formatting = bold, italic, links, bulleted list, paragraphs |

Every entry also records who added it, who last changed it, and when (shown in the popup — the provenance rule: "Added by Jane Doe · Nurdle Collection Projects · updated Nov 11, 2026").

- **Formatting** is stored as a tiny Markdown subset and rendered by our own whitelist renderer — no raw HTML ever. Links: http(s) only, open in a new tab, `rel="nofollow noopener"`.
- **Photos** are resized in the browser to ≤ 1600 px WebP (JPEG where the browser can't make WebP, e.g. Safari), stored on Vercel Blob under `collections/<collection>/<entry>/<uuid>.webp|.jpg`. The day a photo was taken is read first and saved separately (`taken_on`). EXIF (including GPS) is stripped before upload; if a phone photo carries GPS, the form offers it as the entry's location first.
- **Photo date:** before re-encoding, the page also reads the day the photo was taken from its camera data and sends just that day (`entry_photo.taken_on`, a plain date — camera clocks have no time zone). The popup shows "Photo taken Nov 3, 2026" under it; editors can correct or clear it; it's part of the entry history. No camera date → no line. (Migration `007_photo_taken_at.sql`, dev only so far.)
- **Videos (built on localhost 2026-12-20, dev only):** added by pasting a link in the entry editor, under the photo boxes. Nothing is uploaded; only the link is kept. Allowed: YouTube, Vimeo, and `https` files ending `.mp4` / `.webm` (`lib/content/videoUrl.js`, the one reader used by server, editor and popup); YouTube and Vimeo links are also checked with the host's public lookup (`lib/content/webVideo.js`). A video is a row in `entry_photo` with `kind = 'video'` (migration `009_entry_video.sql`: `kind`, `poster`), so it shares the photos' order, caption, credit, remove, Trash, restore, history and the 12-item limit, and counts as the entry's "photo" for the visible-to-visitors rule. Server actions `checkVideo` and `addVideo`. In the popup (shared card, `src/friends/popupCard.js` "videos") it is a slide in the album: the host's still image (or a dark tile for files) with a play button; the player (YouTube's no-cookie player, Vimeo's player, or a `<video>`) is only created when the visitor presses play, in the same frame, and the large viewer does the same. No Content-Security-Policy change: the strict policy in `vercel.json` covers only `/account`, `/contact` and `/admin/users`, where popups never appear. Not done: videos on dataset popup images (`content.media`).

## 4. Trash (permanent)

- Nothing is ever hard-deleted: entries, photos, and whole collections get `removed_at / removed_by` and move to the Trash. Blob files are never deleted.
- Removing a collection trashes it together with everything inside it (one batch); **Restore** brings the whole batch back to where it was.
- **Edits are recoverable too:** every save writes the previous version to an entry-history table, so "restore the version from Tuesday" works, not just undelete.
- Who sees which Trash: Admin = all; Subsite Admin = their subsite; Editor = the collections they edit.
- Every write (create, edit, remove, restore, grant, revoke) also lands in the append-only `auth.audit_log`.

## 5. On the map

- **Visitors:** each published collection is a row in the subsite's left panel (panel standard: name toggles it, legend opens when on; nested collections as a turndown). Pins cluster at low zoom. Clicking a pin opens the shared popup frame with the photo gallery (swipe / arrows), title, description, provenance line. URL state: `?col=<slug>` turns a collection on, `?entry=<id>` opens an entry — shareable links work.
- **Editors / Subsite Admins** use edit mode on the map itself (same as panel editing today):
  - **Add entry** → tap the map to drop the pin (drag to adjust), or "Use my location", or paste coordinates → form sheet (title, photos from camera/library, description) → Save.
  - Edit / move / remove from the entry's popup.
  - Works on a phone: people collecting nurdles on a beach add entries on the spot.
- Subsite Admins also get, in the panel's edit mode: **New collection**, drag to nest/un-nest, Hidden switch, **People**, **Trash**.

## 6. Managing people

- **Admin → `/admin/users`** (extended): per user, a list of their roles across all subsites; appoint / remove Subsite Admins on any subsite.
- **Admin → `/admin/users` → Subsites** (oversight tab; planned as `/admin/collections`): every subsite with its admins, editors, collections (entry counts, hidden or published), a cross-subsite Trash, and the audit log filterable by subsite and person. The Admin can act on any subsite as if they were its Subsite Admin.
- **Subsite Admin → People** (in their subsite's edit mode): list of that subsite's Subsite Admins and Editors; add an Editor by email and pick which collections (or "all collections on this subsite"); change or remove grants. Adding an email with no account sends an EarthAtlas invite (sign-ups stay invite-only); the Admin is notified of each new invite.

## 7. Data (users DB, migration `005_collections.sql`)

```
content.site_role         (user_id, site, role: 'site_admin'|'editor', granted_by, granted_at, revoked_at, revoked_by)
content.collection        (id, home_site, parent_id, slug, name, description_md, style jsonb, position,
                           hidden, created_*, updated_*, removed_at, removed_by, trash_batch)
content.collection_site   (collection_id, site, added_by, added_at)       -- extra subsites it shows on
content.collection_grant  (collection_id, user_id, granted_by, granted_at, revoked_at)  -- '*' row = all on site
content.entry             (id, collection_id, title, lon, lat, description_md, created_*, updated_*,
                           removed_at, removed_by, trash_batch)
content.entry_photo       (id, entry_id, url, width, height, caption, credit, position, created_*, removed_*)
content.entry_revision    (entry_id, version, snapshot jsonb, saved_by, saved_at)
```

- One permission check on the server, used by every write: *Admin → yes; Subsite Admin of the collection's home site → yes; Editor with a grant on this collection or an ancestor → entries only.* Revoked rows are kept (history), never deleted.
- **API** (routed in `api/auth.js` like site content):
  - `GET /api/auth/ea/collections?site=` public, CDN 60 s — published collections + entries for that subsite.
  - `/api/auth/ea/collections/*` writes: same-origin POSTs, permission check, audit log.
- **Cost:** a few small tables in the existing users DB and WebP photos on Blob (~200 KB each — 10,000 photos ≈ 2 GB ≈ cents/month). No new services.

## 8. Build order

1. Roles: `site_role` table, permission check, `/admin/users` role list + appoint Subsite Admin. Prove with one test Subsite Admin on dev. **Built 2026-11-11 on localhost (uncommitted):**
   - `lib/accounts/sql/005_site_roles.sql` (`content.site_role`; applied to DEV only — prod needs `migrate.mjs --apply` with the prod URL before the code ships).
   - `lib/accounts/siteRoles.js`: `SUBSITES` (the subsites that can have roles; keys are DB keys), `grantRole` / `revokeRole` (revoked rows kept), `siteStanding(headers, site)` → `{ level: none|editor|site_admin|admin, state }`, `requireSite(headers, site, need)` — the one check every subsite write will use.
   - `lib/accounts/admin.js`: Admin actions `grantSiteRole` / `revokeSiteRole` (audited as `admin.site_role_*`); user list + detail carry `siteRoles`; the authenticator unlock is open to Subsite Admins too (it proves a fresh code only; `/admin/users` itself stays Admin-only).
   - `GET /api/auth/ea/roles[?site=]`: the caller's own roles / standing, `no-store`.
   - `/admin/users`: "Subsite roles" section in each account (give / remove), roles listed under each name.
   - Dev check: test account given Subsite Admin on /shoreline + Editor on /spills → shoreline `needs-2fa` (no 2FA), spills editor OK, other subsites refused, `/admin/users` + unlock still refused, revoke keeps history. The test account keeps Subsite Admin on /shoreline on dev.
2. Collections + entries schema, API, Trash and history. **Built 2026-11-11 on localhost (uncommitted):**
   - `lib/accounts/sql/006_collections.sql`: `content.collection`, `collection_site`, `collection_grant`, `entry`, `entry_photo`, `entry_revision` (append-only by trigger). Applied to DEV only.
   - `lib/content/collections.js`: public `collectionsForSite`, `manageCollections` (editable collections, Trash, people for Subsite Admins), `entryHistory`, `collectionAction` (createCollection, updateCollection, moveCollection, reorderCollections, removeCollection, attachSite, detachSite, grantEditor, revokeEditor, createEntry, updateEntry, removeEntry, updatePhoto, removePhoto, reorderPhotos, restore, restoreRevision), `uploadPhoto` (WebP, or JPEG from Safari; refuses EXIF/XMP and JPEG APP1/APP13; Blob `collections/…`, `dev/collections/…` off production).
   - Rules enforced on the server: permission on the HOME subsite; nest ≤ 3 levels, no loops, same subsite only; a nested collection can't also be attached elsewhere; editors need a grant on the collection or an ancestor (or the whole subsite); every entry keeps ≥ 1 photo, ≤ 12; stale edits refused (`version`); entries with no photo yet stay off the public map; restoring something whose container is in the Trash asks for the container first.
   - Routes: `GET /api/auth/ea/collections?site=` (public, CDN 60 s), `/api/auth/ea/collections/manage|history|action|photo`.
   - Dev check (one small test photo on Blob under `dev/collections/`): every rule above passed; test collections left in the dev Trash.
3. Visitor view on `/shoreline`: panel rows, pins, gallery popup, URL state. **Built 2026-11-11 on localhost (uncommitted):**
   - Shared, for any subsite: `src/collections/collections.js` (`useCollections`, `addCollectionLayers` — one clustered source, ids `ea-col-*`, kept on top; `collectionHit`, `expandCluster`, `openEntryPopup`, URL helpers), `src/collections/CollectionRows.jsx` (panel rows; nested collections as on/off lines, turndown past 4), `src/collections/lightMarkdown.js` (escape-first renderer).
   - Shared popup frame (`src/friends/popupCard.js`): photo `note` line ("Photo taken …"), swipe on touch screens, `.fp-md` text styles.
   - `/shoreline`: rows after the built-in ones; pins over every layer (click = card, cluster = zoom in, hover = "Collection · title"); URL `coff` (collections off, ids) and `entry` (open card; a shared link flies there and skips the welcome box). Collections are ON by default; the card's source line is the entry's permalink.
   - Checked on screen (Claude's pane, port 5200) with a TEST collection on dev: pins, card + 2-photo album + date line + formatting, nested toggle + `coff` reload, shared `?entry=` link, cluster zoom.
4. Edit mode: add/edit/remove entries (phone-ready), new collection, nesting, Hidden. **Built 2026-11-11 on localhost (uncommitted):**
   - Marker library: `scripts/collections/build-marker-icons.mjs` → `src/lib/markerIconLibrary.js` (138 Phosphor Icons 2.1.1 "fill", MIT, in 9 groups: basics, wildlife, plants & habitat, water & coast, pollution & cleanup, people & activities, science & monitoring, weather & hazards, places & transport; lazy-loaded). `src/lib/markers.js` draws any icon inside 6 shapes (pin, circle, square, diamond, hexagon, or none = icon alone with a white halo). Style = `{ pinColor, glyph: 'ph-…' | site glyph, shape }`; unset parts come from the collection it's inside. Phosphor has no whale, turtle or seal.
   - `src/collections/MarkerPicker.jsx`: preview, 12 colors + any color, 6 shapes, icon search + group chips ("This site" glyphs first).
   - `src/collections/useCollectionEditing.js` (standing, editing view, actions, photo upload, history, unlock), `CollectionsManager.jsx` ("Edit collections" bar with authenticator unlock for Subsite Admins; per collection: ↑↓, Edit = name / description with preview / nest / marker, Publish/Hide, Remove, + Add entry, entries list flagging "needs a photo"; + New collection; Trash with Restore), `EntryEditor.jsx` (sheet: title, collection, location by tapping the map / dragging the marker / "Use my location" / the place a photo was taken, description with preview, photos with caption/credit/date taken/order/remove, History with Restore, Remove), `photoPrep.js` (resize + re-encode in the browser, reads date + GPS first).
   - `/shoreline`: Admins edit through "Edit panel", Subsite Admins and Editors through "Edit collections"; while editing the map shows hidden collections and photo-less entries, cards get "Edit entry", and the map's own clicks pause while the entry sheet is open.
   - Checked headless on localhost:5173 (dev DB, test Subsite Admin with a temporary unlock, reverted): create entry with a photo (pin lands where tapped), edit caption, history, remove → Trash → restore, marker color/shape/icon saved and drawn, nested collection inherits. Dev keeps "TEST QA entry from the editor" (entry 6) and collection 7 styled blue circle + fish.
5. People panel for Subsite Admins; Admin oversight. **Built 2026-11-11 on localhost (uncommitted):**
   - Oversight is a **Subsites** tab on `/admin/users` instead of a separate `/admin/collections` page (same lock, same security headers, one place for admin tools): every subsite with people or collections — Subsite Admins and Editors (what each Editor can edit), collections as a tree (Published/Hidden, entry counts, "need a photo"), a cross-subsite Trash with Restore, and collections activity filterable by subsite and by person (click a name). Server: `collectionsOverview` → `GET /api/auth/ea/collections/overview` (Admin with tools unlocked). The Audit log tab labels collections events too.
   - **People** section in a subsite's "Edit collections" panel (Subsite Admins and Admin): the subsite's Subsite Admins (read-only: only the Admin appoints them) and Editors with what each can edit (✕ removes one grant; the last one ends the Editor role); "Add an Editor" by email for all collections here or one collection (and what's inside). An email with no account offers **Send invite**: `grantEditor` with `invite: true` runs the normal EarthAtlas invite, logs `collections.inviteEditor`, caps non-Admins at 20 invites a day, and emails the Admin (CONTACT_TO) on production; off production the note is printed.
   - Every collections audit line now carries its subsite (photo edits, photo order, restored versions included) and a name/title, so the activity filter catches everything.
   - Checked headless on localhost:5173 (dev): add an existing account as Editor on a nested collection, the invite offer for an unknown email (no invite sent), remove the Editor; Subsites tab (people, collection tree, Trash, activity, filter by person) with the test account made admin temporarily (reverted). Not exercised: actually sending an invite (it emails a real address).

Each step is tested on localhost with 1–2 collections and a handful of entries.

## 9. Defaults chosen (change any)

1. Editors don't need 2FA; Subsite Admins do.
2. "Added by <name>" is shown publicly on each entry.
3. Subsite Admins can invite new people (Admin notified).
4. Location is a single point (lines/areas could come later).
5. New collections start Hidden.
6. Edits keep full history, not just deletions.
7. First subsite: `/shoreline`.
