-- Digital NFC business cards (admin /admin/nfc-cards, public /c/<secretToken>). Additive only: one new table + two indexes,
-- nothing existing is altered or dropped.

-- CreateTable
CREATE TABLE "nfc_business_cards" (
    "id" TEXT NOT NULL,
    "secretToken" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "fullName" TEXT NOT NULL,
    "fullNameKa" TEXT,
    "jobTitle" TEXT NOT NULL,
    "jobTitleKa" TEXT,
    "organization" TEXT NOT NULL DEFAULT 'Center of Digital Careers (CDC)',
    "bio" TEXT,
    "bioKa" TEXT,
    "avatarUrl" TEXT,
    "vcardPhoto" BYTEA,
    "theme" TEXT NOT NULL DEFAULT 'cdc-neon',
    "phone" TEXT,
    "whatsapp" TEXT,
    "email" TEXT,
    "websiteUrl" TEXT,
    "socialLinks" JSONB NOT NULL DEFAULT '[]',
    "tapCount" INTEGER NOT NULL DEFAULT 0,
    "contactSaveCount" INTEGER NOT NULL DEFAULT 0,
    "lastTapAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "nfc_business_cards_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "nfc_business_cards_secretToken_key" ON "nfc_business_cards"("secretToken");

-- CreateIndex
CREATE INDEX "nfc_business_cards_isActive_idx" ON "nfc_business_cards"("isActive");

