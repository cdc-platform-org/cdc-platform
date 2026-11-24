-- Etsy English assets + studio download portal (services/etsy/). Additive only.
-- AlterTable
ALTER TABLE "digital_products" ADD COLUMN     "etsyAssets" JSONB;

-- AlterTable
ALTER TABLE "etsy_access_pages" ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'MANUAL',
ADD COLUMN     "requireOrderUnlock" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "studioProductId" TEXT,
ADD COLUMN     "studioTokenEnc" TEXT,
ADD COLUMN     "studioTokenHash" TEXT;

-- AlterTable
ALTER TABLE "etsy_connections" ADD COLUMN     "alwaysUsePortal" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE UNIQUE INDEX "etsy_access_pages_studioTokenHash_key" ON "etsy_access_pages"("studioTokenHash");

