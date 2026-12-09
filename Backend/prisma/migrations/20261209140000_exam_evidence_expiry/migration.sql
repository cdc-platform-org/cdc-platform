-- Exam violation evidence: per-row expiry (the retention promise shown to the student at capture time) and an index on the
-- event link (the SET NULL foreign key would otherwise scan the table on every proctoring_events cascade). Additive only.

-- AlterTable
ALTER TABLE "proctoring_evidence" ADD COLUMN "expiresAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "proctoring_evidence_expiresAt_idx" ON "proctoring_evidence"("expiresAt");

-- CreateIndex
CREATE INDEX "proctoring_evidence_eventId_idx" ON "proctoring_evidence"("eventId");
