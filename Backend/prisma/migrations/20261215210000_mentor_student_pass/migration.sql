-- Student-paid AI Course Mentor pass (BASIC / MENTOR) + free-teacher quotas + shared BASIC tasks + pass reminders. Additive only.
ALTER TYPE "BogPaymentPurpose" ADD VALUE IF NOT EXISTS 'MENTOR_STUDENT_PASS';

ALTER TABLE "mentor_source_documents" ADD COLUMN IF NOT EXISTS "ocrPages" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "mentor_lessons" ADD COLUMN IF NOT EXISTS "sharedTasks" JSONB;

CREATE TABLE IF NOT EXISTS "mentor_pass_reminders" (
    "grantId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "mentor_pass_reminders_pkey" PRIMARY KEY ("grantId","kind")
);

CREATE TABLE IF NOT EXISTS "mentor_teacher_usage" (
    "teacherId" TEXT NOT NULL,
    "ocrPages" INTEGER NOT NULL DEFAULT 0,
    "planRuns" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "mentor_teacher_usage_pkey" PRIMARY KEY ("teacherId")
);
