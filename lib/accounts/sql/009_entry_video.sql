-- Videos on collection entries, added by web address (docs/COLLECTIONS_PLAN.md §3).
--
-- A video sits in the same list as the entry's photos (content.entry_photo), so order, caption, credit, remove,
-- Trash, restore and entry history all work for it with no second set of tables.
--   kind    'photo' (every existing row) or 'video'
--   url     for a video: the canonical page or file address (lib/content/videoUrl.js), never a file of ours.
--           The player address is built from it when the popup is drawn.
--   poster  for a video: the still image shown before the visitor presses play; null = a plain play tile
ALTER TABLE content.entry_photo ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'photo';
ALTER TABLE content.entry_photo ADD COLUMN IF NOT EXISTS poster text;
ALTER TABLE content.entry_photo DROP CONSTRAINT IF EXISTS entry_photo_kind_check;
ALTER TABLE content.entry_photo ADD CONSTRAINT entry_photo_kind_check CHECK (kind IN ('photo', 'video'));
