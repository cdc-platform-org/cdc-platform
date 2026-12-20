-- Group final exam of the course mentor (services/courseMentorAgent/finalExam.ts, finalExamService.ts).
-- Additive only: two new tables, nothing existing changes. Roll back by dropping both tables.

-- CreateTable
CREATE TABLE "mentor_exam_attempts" (
    "id" TEXT NOT NULL,
    "enrollmentId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'IN_PROGRESS',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rulesAcceptedAt" TIMESTAMP(3),
    "deadlineAt" TIMESTAMP(3),
    "submittedAt" TIMESTAMP(3),
    "itemIds" TEXT[],
    "shownOrders" JSONB NOT NULL,
    "answers" JSONB,
    "total" INTEGER NOT NULL,
    "correctCount" INTEGER,
    "scorePct" INTEGER,
    "passed" BOOLEAN,
    "warnings" INTEGER NOT NULL DEFAULT 0,
    "flagged" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "mentor_exam_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mentor_exam_events" (
    "id" TEXT NOT NULL,
    "attemptId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mentor_exam_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "mentor_exam_attempts_enrollmentId_startedAt_idx" ON "mentor_exam_attempts"("enrollmentId", "startedAt");

-- CreateIndex
CREATE INDEX "mentor_exam_attempts_courseId_startedAt_idx" ON "mentor_exam_attempts"("courseId", "startedAt");

-- CreateIndex
CREATE INDEX "mentor_exam_events_attemptId_eventType_occurredAt_idx" ON "mentor_exam_events"("attemptId", "eventType", "occurredAt");

-- AddForeignKey
ALTER TABLE "mentor_exam_attempts" ADD CONSTRAINT "mentor_exam_attempts_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "mentor_enrollments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mentor_exam_events" ADD CONSTRAINT "mentor_exam_events_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "mentor_exam_attempts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
