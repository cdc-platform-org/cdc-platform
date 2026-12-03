-- Aia knowledge gaps (aia_knowledge_gaps): topics Aia could not find material for in the platform knowledge base,
-- listed in the admin panel as "resources to add". Additive only: one new enum and one new table, nothing existing
-- is altered. No user column on purpose.

-- CreateEnum
CREATE TYPE "KnowledgeGapStatus" AS ENUM ('OPEN', 'ADDED', 'DISMISSED');

-- CreateTable
CREATE TABLE "aia_knowledge_gaps" (
    "id" TEXT NOT NULL,
    "topicKey" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "moduleHints" JSONB NOT NULL DEFAULT '[]',
    "requestCount" INTEGER NOT NULL DEFAULT 1,
    "blockedCount" INTEGER NOT NULL DEFAULT 0,
    "matchedPassages" INTEGER NOT NULL DEFAULT 0,
    "status" "KnowledgeGapStatus" NOT NULL DEFAULT 'OPEN',
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    "resolvedById" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "aia_knowledge_gaps_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "aia_knowledge_gaps_topicKey_key" ON "aia_knowledge_gaps"("topicKey");

-- CreateIndex
CREATE INDEX "aia_knowledge_gaps_status_lastSeenAt_idx" ON "aia_knowledge_gaps"("status", "lastSeenAt");
