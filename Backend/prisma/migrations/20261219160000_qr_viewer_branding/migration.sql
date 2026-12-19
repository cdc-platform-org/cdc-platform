-- LEGO QR photo viewer + paid removal of the CDC corner button (services/qrUploads/qrViewer.ts, qrBranding.ts).
-- Additive only: existing rows get no page images (their QR codes keep the /q short link) and keep the CDC button.
ALTER TABLE "qr_uploads" ADD COLUMN "title" TEXT;
ALTER TABLE "qr_uploads" ADD COLUMN "pageImages" JSONB;
ALTER TABLE "qr_uploads" ADD COLUMN "pageImageBytes" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "qr_uploads" ADD COLUMN "brandingRemoved" BOOLEAN NOT NULL DEFAULT false;
