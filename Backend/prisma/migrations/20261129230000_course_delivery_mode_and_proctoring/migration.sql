-- Course delivery mode (live workshop vs individual AI-agent course) + Focus Guard integrity log.
-- Additive only: three columns with defaults on "courses" (every existing row becomes LIVE_WORKSHOP and keeps behaving exactly as before),
-- plus a new, empty event table. Nothing is dropped, renamed or rewritten.

-- CreateEnum
CREATE TYPE "CourseDeliveryMode" AS ENUM ('LIVE_WORKSHOP', 'AI_AGENT_COURSE');

-- CreateEnum
CREATE TYPE "CourseProctoringEventType" AS ENUM ('RULES_ACCEPTED', 'TAB_HIDDEN', 'WINDOW_BLUR', 'SCREENSHOT_KEY', 'COPY_ATTEMPT', 'PASTE_ATTEMPT', 'CUT_ATTEMPT', 'CONTEXT_MENU', 'LIMIT_REACHED');

-- CreateEnum
CREATE TYPE "CourseProctoringContext" AS ENUM ('LESSON', 'EXAM');

-- AlterTable
ALTER TABLE "courses" ADD COLUMN     "deliveryMode" "CourseDeliveryMode" NOT NULL DEFAULT 'LIVE_WORKSHOP',
ADD COLUMN     "proctoringEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "proctoringMaxWarnings" INTEGER NOT NULL DEFAULT 3;

-- CreateTable
CREATE TABLE "course_proctoring_events" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "lessonId" TEXT,
    "context" "CourseProctoringContext" NOT NULL DEFAULT 'LESSON',
    "eventType" "CourseProctoringEventType" NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "course_proctoring_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "course_proctoring_events_userId_courseId_occurredAt_idx" ON "course_proctoring_events"("userId", "courseId", "occurredAt");

-- CreateIndex
CREATE INDEX "course_proctoring_events_courseId_occurredAt_idx" ON "course_proctoring_events"("courseId", "occurredAt");

-- AddForeignKey
ALTER TABLE "course_proctoring_events" ADD CONSTRAINT "course_proctoring_events_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_proctoring_events" ADD CONSTRAINT "course_proctoring_events_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
