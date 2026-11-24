-- Social auto-publisher (services/social/): additive columns, index and enum values.
-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "PipelineStepStatus" ADD VALUE 'PENDING_APPROVAL';
ALTER TYPE "PipelineStepStatus" ADD VALUE 'SCHEDULED';

-- AlterTable
ALTER TABLE "MarketingPost" ADD COLUMN     "calendarEventId" TEXT,
ADD COLUMN     "externalPostId" TEXT,
ADD COLUMN     "mediaType" TEXT NOT NULL DEFAULT 'IMAGE',
ADD COLUMN     "mediaUrls" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "nextAttemptAt" TIMESTAMP(3),
ADD COLUMN     "permalink" TEXT,
ADD COLUMN     "pipelineItemId" TEXT,
ADD COLUMN     "publishAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "publishError" TEXT,
ADD COLUMN     "publishStatus" TEXT,
ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'PLANNER',
ADD COLUMN     "videoUrl" TEXT;

-- CreateIndex
CREATE INDEX "MarketingPost_publishStatus_scheduledAt_idx" ON "MarketingPost"("publishStatus", "scheduledAt");

