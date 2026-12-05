-- Manual Etsy listing <-> store product link for the access-PDF backfill (additive, nullable).
ALTER TABLE "etsy_access_pages" ADD COLUMN IF NOT EXISTS "studioEtsyListingId" TEXT;
