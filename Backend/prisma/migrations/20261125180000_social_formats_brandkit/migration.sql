-- Stage 1 Autonomous CMO formats + brand kit. Additive only: new nullable/defaulted
-- columns, two unique indexes, one FK; the CmoTask default status becomes
-- PENDING_APPROVAL so nothing publishes without a per-post approval.
-- AlterTable
ALTER TABLE "MarketingPost" ADD COLUMN     "dedupeKey" TEXT,
ADD COLUMN     "hookText" TEXT,
ADD COLUMN     "locale" TEXT NOT NULL DEFAULT 'ka',
ADD COLUMN     "mediaItems" JSONB,
ADD COLUMN     "visualsError" TEXT,
ADD COLUMN     "visualsStatus" TEXT;

-- AlterTable
ALTER TABLE "cmo_tasks" ADD COLUMN     "marketingPostId" TEXT,
ALTER COLUMN "status" SET DEFAULT 'PENDING_APPROVAL';

-- CreateIndex
CREATE UNIQUE INDEX "MarketingPost_dedupeKey_key" ON "MarketingPost"("dedupeKey");

-- CreateIndex
CREATE UNIQUE INDEX "cmo_tasks_marketingPostId_key" ON "cmo_tasks"("marketingPostId");

-- AddForeignKey
ALTER TABLE "cmo_tasks" ADD CONSTRAINT "cmo_tasks_marketingPostId_fkey" FOREIGN KEY ("marketingPostId") REFERENCES "MarketingPost"("id") ON DELETE SET NULL ON UPDATE CASCADE;

