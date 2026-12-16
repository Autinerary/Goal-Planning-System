-- =====================================================================
-- Resource photos: real where one exists, honestly generic where not
--
-- A survey of 1,440 venues in the same categories this app imports
-- found direct OSM image tags on 0.1% of them -- essentially none.
-- But 9.4% carry a `wikidata` tag, and of those, 75.6% resolve to a
-- real photo via Wikidata's P18 (image) property, which is always
-- sourced from Wikimedia Commons under a free licence. Net: about 7%
-- of venues can get a genuine, correctly-licensed photo of the actual
-- building at zero cost. The other ~93% get nothing real to show,
-- because nothing real exists to show.
--
-- image_url already exists on resources and now carries either kind of
-- image. The two columns below are what keep the difference honest:
-- image_is_generic tells the UI whether it is looking at a photo of
-- THIS venue or a category illustration, and image_attribution carries
-- the credit a real photo's licence requires. Wikimedia Commons
-- licences (CC-BY-SA, CC-BY, and outright public domain) all permit
-- reuse, but several require attribution as a condition, so this is
-- not optional for the real-photo rows.
--
-- Idempotent. Safe to re-run.
-- =====================================================================

ALTER TABLE public.resources
  ADD COLUMN IF NOT EXISTS image_is_generic BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS image_attribution TEXT;

COMMENT ON COLUMN public.resources.image_is_generic IS
  'TRUE when image_url is a category illustration, not a photo of this specific venue. The UI must never present a generic image as though it depicts the real place -- that would be the same fabrication this column exists to prevent.';
COMMENT ON COLUMN public.resources.image_attribution IS
  'Credit line for a real photo sourced from Wikimedia Commons. NULL for generic images, which need none. Several Commons licences make attribution a condition of reuse, not a courtesy.';

CREATE INDEX IF NOT EXISTS resources_image_generic_idx
  ON public.resources (image_is_generic);
