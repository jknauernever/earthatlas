-- The source link of a collection photo's or video's credit (docs/COLLECTIONS_PLAN.md §3): where the credited person
-- or organization's work lives. Optional; http(s) only (checked in lib/content/collections.js). The popup and the large
-- viewer show the credit as a tag on the photo ("Photo: Name"), and the tag is a link when this is set.
-- Same name and meaning as content.media.credit_href (dataset popup images, sql/004_site_content.sql).
-- A video with no link here keeps linking its credit to the video's own page.
ALTER TABLE content.entry_photo ADD COLUMN IF NOT EXISTS credit_href text;
