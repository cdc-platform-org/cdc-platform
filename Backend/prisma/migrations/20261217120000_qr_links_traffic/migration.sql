-- QR generator limits (2026-12-17): a counted short link per upload and a monthly traffic ledger. Additive only
-- (nullable column, new table); old uploads keep publicId NULL and their codes keep the direct CDN url.
ALTER TABLE "qr_uploads" ADD COLUMN "publicId" TEXT;
CREATE UNIQUE INDEX "qr_uploads_publicId_key" ON "qr_uploads"("publicId");

CREATE TABLE "qr_traffic_months" (
    "userId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "bytes" BIGINT NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "qr_traffic_months_pkey" PRIMARY KEY ("userId", "month")
);
