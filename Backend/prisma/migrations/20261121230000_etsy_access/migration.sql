-- Etsy buyer access: hidden pages, imported/blocked orders, unlocked devices. Additive only.
CREATE TABLE "etsy_access_pages" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "intro" TEXT NOT NULL DEFAULT '',
    "productIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "extraLinks" JSONB NOT NULL DEFAULT '[]',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "requireImportedOrder" BOOLEAN NOT NULL DEFAULT false,
    "maxDevicesPerOrder" INTEGER NOT NULL DEFAULT 3,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "etsy_access_pages_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "etsy_access_pages_slug_key" ON "etsy_access_pages"("slug");

CREATE TABLE "etsy_orders" (
    "id" TEXT NOT NULL,
    "orderNumber" TEXT NOT NULL,
    "buyerEmail" TEXT,
    "buyerName" TEXT,
    "blocked" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "etsy_orders_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "etsy_orders_orderNumber_key" ON "etsy_orders"("orderNumber");

CREATE TABLE "etsy_access_claims" (
    "id" TEXT NOT NULL,
    "pageId" TEXT NOT NULL,
    "orderNumber" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "ip" TEXT,
    "userAgent" TEXT,
    "revoked" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "etsy_access_claims_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "etsy_access_claims_tokenHash_key" ON "etsy_access_claims"("tokenHash");
CREATE INDEX "etsy_access_claims_pageId_orderNumber_idx" ON "etsy_access_claims"("pageId", "orderNumber");
ALTER TABLE "etsy_access_claims" ADD CONSTRAINT "etsy_access_claims_pageId_fkey" FOREIGN KEY ("pageId") REFERENCES "etsy_access_pages"("id") ON DELETE CASCADE ON UPDATE CASCADE;
