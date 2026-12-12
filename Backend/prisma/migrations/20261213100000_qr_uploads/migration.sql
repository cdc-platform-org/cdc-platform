-- Record of QR-generator uploads: per-user quota accounting and admin takedown. Additive (new table only).
CREATE TABLE "qr_uploads" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),
    "deletedBy" TEXT,

    CONSTRAINT "qr_uploads_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "qr_uploads_userId_deletedAt_idx" ON "qr_uploads"("userId", "deletedAt");
CREATE INDEX "qr_uploads_sha256_idx" ON "qr_uploads"("sha256");
