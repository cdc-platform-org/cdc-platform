-- Etsy shop connection + draft listing ids (services/etsy/). Additive only.
-- AlterTable
ALTER TABLE "digital_products" ADD COLUMN     "etsyError" TEXT,
ADD COLUMN     "etsyListingId" TEXT,
ADD COLUMN     "etsySyncedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "etsy_connections" (
    "id" TEXT NOT NULL,
    "etsyUserId" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "shopName" TEXT,
    "currencyCode" TEXT,
    "accessTokenEnc" TEXT NOT NULL,
    "refreshTokenEnc" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "scopes" TEXT NOT NULL,
    "connectedById" TEXT,
    "autoPublishOnApprove" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "etsy_connections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "etsy_oauth_states" (
    "id" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "codeVerifierEnc" TEXT NOT NULL,
    "adminUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "etsy_oauth_states_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "etsy_oauth_states_state_key" ON "etsy_oauth_states"("state");

-- CreateIndex
CREATE INDEX "etsy_oauth_states_createdAt_idx" ON "etsy_oauth_states"("createdAt");

