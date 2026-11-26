-- The day a collection photo was taken (docs/COLLECTIONS_PLAN.md §3). The page reads it from the photo's own camera
-- data before re-encoding the photo (which drops that data) and sends just the day; an editor can correct it.
-- A plain date, not a timestamp: camera clocks record local time with no time zone, and the popup shows the day only.
-- Null = unknown (no camera date in the file).
ALTER TABLE content.entry_photo ADD COLUMN IF NOT EXISTS taken_on date;
