-- Per-subsite roles (docs/COLLECTIONS_PLAN.md §1, lib/accounts/siteRoles.js).
-- One account can hold any number of these, different on each subsite. The site-wide Admin stays
-- auth."user".role = 'admin' and needs no rows here.
-- Rows are never deleted by the app: a removed role gets revoked_at / revoked_by, so the history stays.
CREATE TABLE IF NOT EXISTS content.site_role (
  id          bigserial PRIMARY KEY,
  user_id     text NOT NULL REFERENCES auth."user"(id) ON DELETE CASCADE,
  site        text NOT NULL,                 -- subsite key, e.g. 'shoreline' (lib/accounts/siteRoles.js SUBSITES)
  role        text NOT NULL CHECK (role IN ('site_admin', 'editor')),
  granted_at  timestamptz NOT NULL DEFAULT now(),
  granted_by  text,
  revoked_at  timestamptz,
  revoked_by  text
);
-- At most one live grant of a role per person per subsite.
CREATE UNIQUE INDEX IF NOT EXISTS site_role_live_uq ON content.site_role (user_id, site, role) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS site_role_site_idx ON content.site_role (site) WHERE revoked_at IS NULL;
