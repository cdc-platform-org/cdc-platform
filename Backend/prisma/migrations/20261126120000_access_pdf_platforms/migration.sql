-- Access-PDF generator for other marketplaces: platform per studio portal page + download counter (additive).
ALTER TABLE "etsy_access_pages" ADD COLUMN IF NOT EXISTS "platform" TEXT;
ALTER TABLE "etsy_access_pages" ADD COLUMN IF NOT EXISTS "platformName" TEXT;
ALTER TABLE "etsy_access_pages" ADD COLUMN IF NOT EXISTS "thankYouLine" TEXT;
ALTER TABLE "etsy_access_pages" ADD COLUMN IF NOT EXISTS "downloadCount" INTEGER NOT NULL DEFAULT 0;
