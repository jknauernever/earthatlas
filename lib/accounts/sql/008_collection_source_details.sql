-- Collections step 6 (docs/COLLECTIONS_PLAN.md): where a collection's data comes from, and labeled detail lines on entries.
--
-- collection.source: { name, url, logo } shown at the foot of every entry popup (the inline-provenance rule).
--   logo is a key from src/collections/sourceLogos.js ('friends'), never a free URL. Null = inherit the parent's source.
-- entry.details: [{ label, value }] shown under "Details" in the popup; imported columns land here, editors can change them.
--   Kept in entry_revision snapshots like every other entry field.
-- entry/collection.import_batch: which file import made it (null = made by hand), so one import can be undone together.
ALTER TABLE content.collection ADD COLUMN IF NOT EXISTS source jsonb;
ALTER TABLE content.entry ADD COLUMN IF NOT EXISTS details jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE content.entry ADD COLUMN IF NOT EXISTS import_batch uuid;
ALTER TABLE content.collection ADD COLUMN IF NOT EXISTS import_batch uuid;
CREATE INDEX IF NOT EXISTS entry_import_batch_idx ON content.entry (import_batch) WHERE import_batch IS NOT NULL;
