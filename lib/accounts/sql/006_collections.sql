-- Collections of map entries (docs/COLLECTIONS_PLAN.md §2–4, lib/content/collections.js).
-- Nothing here is ever hard-deleted by the app: removed rows get removed_at / removed_by and a trash_batch
-- (one id shared by everything removed in one go, so Restore brings the whole batch back).

CREATE TABLE IF NOT EXISTS content.collection (
  id              bigserial PRIMARY KEY,
  home_site       text NOT NULL,                     -- the subsite that owns it (lib/accounts/siteRoles.js SUBSITES)
  parent_id       bigint REFERENCES content.collection(id),
  slug            text NOT NULL,                     -- for URLs (?col=); never reused on its home subsite
  name            text NOT NULL,
  description_md  text,
  style           jsonb NOT NULL DEFAULT '{}'::jsonb, -- { pinColor, glyph }
  position        integer NOT NULL DEFAULT 0,        -- order among its siblings
  hidden          boolean NOT NULL DEFAULT true,     -- new collections start hidden until a Subsite Admin publishes them
  created_at      timestamptz NOT NULL DEFAULT now(),
  created_by      text,
  updated_at      timestamptz NOT NULL DEFAULT now(),
  updated_by      text,
  removed_at      timestamptz,
  removed_by      text,
  trash_batch     uuid,
  UNIQUE (home_site, slug)
);
CREATE INDEX IF NOT EXISTS collection_home_idx ON content.collection (home_site);
CREATE INDEX IF NOT EXISTS collection_parent_idx ON content.collection (parent_id);

-- Other subsites a top-level collection also shows on. Ownership and editing stay with home_site.
CREATE TABLE IF NOT EXISTS content.collection_site (
  collection_id  bigint NOT NULL REFERENCES content.collection(id),
  site           text NOT NULL,
  added_at       timestamptz NOT NULL DEFAULT now(),
  added_by       text,
  PRIMARY KEY (collection_id, site)
);
CREATE INDEX IF NOT EXISTS collection_site_site_idx ON content.collection_site (site);

-- Which collections an Editor may edit. collection_id null = every collection on that subsite.
-- A grant on a collection covers the collections nested inside it. Revoked rows are kept.
CREATE TABLE IF NOT EXISTS content.collection_grant (
  id             bigserial PRIMARY KEY,
  site           text NOT NULL,
  collection_id  bigint REFERENCES content.collection(id),
  user_id        text NOT NULL REFERENCES auth."user"(id) ON DELETE CASCADE,
  granted_at     timestamptz NOT NULL DEFAULT now(),
  granted_by     text,
  revoked_at     timestamptz,
  revoked_by     text
);
CREATE UNIQUE INDEX IF NOT EXISTS collection_grant_live_uq ON content.collection_grant (user_id, site, coalesce(collection_id, 0)) WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS content.entry (
  id              bigserial PRIMARY KEY,
  collection_id   bigint NOT NULL REFERENCES content.collection(id),
  title           text NOT NULL,
  lon             double precision NOT NULL CHECK (lon BETWEEN -180 AND 180),
  lat             double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  description_md  text,
  version         integer NOT NULL DEFAULT 1,        -- bumps on every change; the old state goes to entry_revision
  created_at      timestamptz NOT NULL DEFAULT now(),
  created_by      text,
  updated_at      timestamptz NOT NULL DEFAULT now(),
  updated_by      text,
  removed_at      timestamptz,
  removed_by      text,
  trash_batch     uuid
);
CREATE INDEX IF NOT EXISTS entry_collection_idx ON content.entry (collection_id);

CREATE TABLE IF NOT EXISTS content.entry_photo (
  id           bigserial PRIMARY KEY,
  entry_id     bigint NOT NULL REFERENCES content.entry(id),
  url          text NOT NULL,
  width        integer,
  height       integer,
  caption      text,
  credit       text NOT NULL,
  position     integer NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now(),
  created_by   text,
  removed_at   timestamptz,
  removed_by   text
);
CREATE INDEX IF NOT EXISTS entry_photo_entry_idx ON content.entry_photo (entry_id, position);

-- Every earlier version of an entry (fields + its photo set), so any edit can be undone.
CREATE TABLE IF NOT EXISTS content.entry_revision (
  entry_id   bigint NOT NULL REFERENCES content.entry(id),
  version    integer NOT NULL,
  snapshot   jsonb NOT NULL,
  saved_at   timestamptz NOT NULL DEFAULT now(),
  saved_by   text,
  PRIMARY KEY (entry_id, version)
);

-- History is append-only: no UPDATE or DELETE, for any role (same approach as auth.audit_log).
CREATE OR REPLACE FUNCTION content.refuse_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION '% on % is not allowed (history is append-only)', TG_OP, TG_TABLE_NAME; END $$;
DROP TRIGGER IF EXISTS entry_revision_append_only ON content.entry_revision;
CREATE TRIGGER entry_revision_append_only BEFORE UPDATE OR DELETE ON content.entry_revision
  FOR EACH ROW EXECUTE FUNCTION content.refuse_change();
