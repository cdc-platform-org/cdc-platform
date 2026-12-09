-- Exam violation evidence: a camera frame stored (private Azure blob, key only here) for a violation the exam page
-- reported, plus the student's consent time. Additive only: one new table, one new enum, one nullable column.

-- CreateEnum
CREATE TYPE "ProctoringEvidenceSeverity" AS ENUM ('LOW', 'MEDIUM', 'HIGH');

-- AlterTable
ALTER TABLE "exam_submissions" ADD COLUMN "evidenceConsentAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "proctoring_evidence" (
    "id" TEXT NOT NULL,
    "submissionId" TEXT NOT NULL,
    "eventId" TEXT,
    "type" "ProctoringEventType" NOT NULL,
    "severity" "ProctoringEvidenceSeverity" NOT NULL,
    "confidence" DOUBLE PRECISION,
    "reason" TEXT,
    "source" TEXT NOT NULL DEFAULT 'CAMERA',
    "blobKey" TEXT NOT NULL,
    "bytes" INTEGER NOT NULL,
    "mime" TEXT NOT NULL DEFAULT 'image/jpeg',
    "clientDetectedAt" TIMESTAMP(3),
    "capturedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "proctoring_evidence_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "proctoring_evidence_submissionId_capturedAt_idx" ON "proctoring_evidence"("submissionId", "capturedAt");

-- CreateIndex
CREATE INDEX "proctoring_evidence_capturedAt_idx" ON "proctoring_evidence"("capturedAt");

-- AddForeignKey
ALTER TABLE "proctoring_evidence" ADD CONSTRAINT "proctoring_evidence_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "exam_submissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "proctoring_evidence" ADD CONSTRAINT "proctoring_evidence_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "proctoring_events"("id") ON DELETE SET NULL ON UPDATE CASCADE;
