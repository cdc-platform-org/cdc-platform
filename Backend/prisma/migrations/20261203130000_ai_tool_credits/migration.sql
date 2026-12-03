-- AI-tool credits (additive only: one enum value, three new tables).
-- 80 credits per paid 30-day AI tool pass period (ledger periodKey = that AccessGrant id), plus one-time top-ups.
-- AlterEnum
ALTER TYPE "BogPaymentPurpose" ADD VALUE 'AI_CREDITS';

-- CreateTable
CREATE TABLE "ai_credit_wallets" (
    "userId" TEXT NOT NULL,
    "topupBalance" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_credit_wallets_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "ai_credit_ledger" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "toolKey" TEXT,
    "action" TEXT,
    "credits" INTEGER NOT NULL,
    "fromAllowance" INTEGER NOT NULL DEFAULT 0,
    "fromTopup" INTEGER NOT NULL DEFAULT 0,
    "periodKey" TEXT NOT NULL,
    "refId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_credit_ledger_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_credit_topups" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "packId" TEXT NOT NULL,
    "credits" INTEGER NOT NULL,
    "amountTetri" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "ai_credit_topups_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_credit_ledger_userId_periodKey_idx" ON "ai_credit_ledger"("userId", "periodKey");

-- CreateIndex
CREATE INDEX "ai_credit_ledger_userId_createdAt_idx" ON "ai_credit_ledger"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ai_credit_ledger_kind_refId_key" ON "ai_credit_ledger"("kind", "refId");

-- CreateIndex
CREATE INDEX "ai_credit_topups_userId_createdAt_idx" ON "ai_credit_topups"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "ai_credit_wallets" ADD CONSTRAINT "ai_credit_wallets_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_credit_ledger" ADD CONSTRAINT "ai_credit_ledger_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_credit_topups" ADD CONSTRAINT "ai_credit_topups_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

