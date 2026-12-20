-- RAG hygiene queue (services/knowledgeCurator/hygiene.ts, services/knowledgeBase/issues.ts).
-- The freshness / hygiene check no longer moves anything to the trash on its own (owner rule 2026-12-20): broken links, outdated
-- and duplicate documents are queued here, and an admin moves them to the trash (which drops their vectors) or ignores them.
-- Schema only: no existing row changes. Documents the old check already trashed stay in the trash with their reason.

-- CreateEnum
CREATE TYPE "KnowledgeIssueType" AS ENUM ('BROKEN_LINK', 'OUTDATED', 'DUPLICATE');

-- CreateEnum
CREATE TYPE "KnowledgeIssueStatus" AS ENUM ('WATCH', 'OPEN', 'IGNORED', 'RESOLVED');

-- Last "does it still answer?" check of a link outside the official allow-list (never its text).
ALTER TABLE "cdc_knowledge_documents" ADD COLUMN     "linkHealthCheckedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "knowledge_issues" (
    "id" TEXT NOT NULL,
    "sourceFilename" TEXT NOT NULL,
    "issueType" "KnowledgeIssueType" NOT NULL,
    "status" "KnowledgeIssueStatus" NOT NULL DEFAULT 'OPEN',
    "title" TEXT,
    "folderId" TEXT,
    "reason" TEXT NOT NULL,
    "detail" JSONB,
    "fingerprint" TEXT NOT NULL,
    "occurrences" INTEGER NOT NULL DEFAULT 1,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    "resolvedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "knowledge_issues_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "knowledge_issues_status_idx" ON "knowledge_issues"("status");

-- CreateIndex
CREATE UNIQUE INDEX "knowledge_issues_sourceFilename_issueType_key" ON "knowledge_issues"("sourceFilename", "issueType");
