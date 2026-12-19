-- Weak-points & mastery loop of the course mentor (services/courseMentorAgent/attemptHistory.ts, reinforcementService.ts).
-- Additive only: one nullable column on mentor_tasks, six nullable columns on mentor_topic_mastery, two new tables.
-- Roll back by dropping the two tables and the seven columns. The backfill below is idempotent (ON CONFLICT / IS NULL guards),
-- so a re-run changes nothing. Answers that were overwritten before this migration cannot be recovered: history starts with
-- the latest stored answer of each task.

-- AlterTable
ALTER TABLE "mentor_tasks" ADD COLUMN     "retryOfTaskId" TEXT;

-- AlterTable
ALTER TABLE "mentor_topic_mastery" ADD COLUMN     "bestScore" DOUBLE PRECISION,
ADD COLUMN     "firstFailedAt" TIMESTAMP(3),
ADD COLUMN     "firstScore" DOUBLE PRECISION,
ADD COLUMN     "lastAttemptAt" TIMESTAMP(3),
ADD COLUMN     "masteredAt" TIMESTAMP(3),
ADD COLUMN     "sourceLessonId" TEXT;

-- CreateTable
CREATE TABLE "mentor_task_attempts" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "enrollmentId" TEXT NOT NULL,
    "attemptNo" INTEGER NOT NULL,
    "topic" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "answer" TEXT,
    "attachment" TEXT,
    "score" DOUBLE PRECISION,
    "feedback" TEXT,
    "mistakes" TEXT[],
    "gradedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mentor_task_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mentor_remediations" (
    "id" TEXT NOT NULL,
    "enrollmentId" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "triggeredByTaskId" TEXT,
    "mode" TEXT NOT NULL DEFAULT 'LESSON',
    "locale" TEXT NOT NULL,
    "explanation" TEXT NOT NULL,
    "practiceTaskIds" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mentor_remediations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "mentor_task_attempts_enrollmentId_topic_createdAt_idx" ON "mentor_task_attempts"("enrollmentId", "topic", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "mentor_task_attempts_taskId_attemptNo_key" ON "mentor_task_attempts"("taskId", "attemptNo");

-- CreateIndex
CREATE INDEX "mentor_remediations_enrollmentId_topic_createdAt_idx" ON "mentor_remediations"("enrollmentId", "topic", "createdAt");

-- AddForeignKey
ALTER TABLE "mentor_task_attempts" ADD CONSTRAINT "mentor_task_attempts_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "mentor_tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mentor_task_attempts" ADD CONSTRAINT "mentor_task_attempts_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "mentor_enrollments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mentor_remediations" ADD CONSTRAINT "mentor_remediations_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "mentor_enrollments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill 1: one attempt (attemptNo 1) per task that was ever answered, from its latest stored answer.
-- The topic expression mirrors cleanTopic(task.topic, lesson.title) in topicMastery.ts (collapse whitespace, trim, 120 chars),
-- so the attempt topic equals the key mentor_topic_mastery already uses.
INSERT INTO "mentor_task_attempts" ("id", "taskId", "enrollmentId", "attemptNo", "topic", "kind", "answer", "attachment", "score", "feedback", "mistakes", "gradedBy", "createdAt")
SELECT
    'backfill-' || t."id",
    t."id",
    s."enrollmentId",
    1,
    COALESCE(
        NULLIF(LEFT(BTRIM(REGEXP_REPLACE(COALESCE(t."topic", ''), '\s+', ' ', 'g')), 120), ''),
        NULLIF(LEFT(BTRIM(REGEXP_REPLACE(l."title", '\s+', ' ', 'g')), 120), ''),
        'general'
    ),
    CASE WHEN t."isRemedial" THEN 'VARIATION' ELSE 'INITIAL' END,
    t."answer",
    t."attachment",
    t."score",
    t."feedback",
    CASE WHEN jsonb_typeof(t."answerKey" -> 'lastMistakes') = 'array'
         THEN ARRAY(SELECT jsonb_array_elements_text(t."answerKey" -> 'lastMistakes'))
         ELSE ARRAY[]::TEXT[] END,
    CASE WHEN t."score" IS NULL THEN 'NONE'
         WHEN t."type" = 'QUIZ' AND t."answerKey" ? 'correctOption' THEN 'AUTO_QUIZ'
         ELSE 'AI' END,
    COALESCE(t."gradedAt", t."submittedAt")
FROM "mentor_tasks" t
JOIN "mentor_lesson_sessions" s ON s."id" = t."sessionId"
JOIN "mentor_lessons" l ON l."id" = s."lessonId"
WHERE t."submittedAt" IS NOT NULL OR t."gradedAt" IS NOT NULL
ON CONFLICT DO NOTHING;

-- Backfill 2: "before" score = the earliest graded attempt per student and topic.
UPDATE "mentor_topic_mastery" m
SET "firstScore" = f."score"
FROM (
    SELECT DISTINCT ON (a."enrollmentId", a."topic") a."enrollmentId", a."topic", a."score"
    FROM "mentor_task_attempts" a
    WHERE a."score" IS NOT NULL
    ORDER BY a."enrollmentId", a."topic", a."createdAt" ASC
) f
WHERE m."enrollmentId" = f."enrollmentId" AND m."topic" = f."topic" AND m."firstScore" IS NULL;

-- Backfill 3: when and in which lesson the topic first went under the mastery bar (80, MASTERY_BAR in topicMastery.ts).
UPDATE "mentor_topic_mastery" m
SET "firstFailedAt" = f."createdAt", "sourceLessonId" = f."lessonId"
FROM (
    SELECT DISTINCT ON (a."enrollmentId", a."topic") a."enrollmentId", a."topic", a."createdAt", s."lessonId"
    FROM "mentor_task_attempts" a
    JOIN "mentor_tasks" t ON t."id" = a."taskId"
    JOIN "mentor_lesson_sessions" s ON s."id" = t."sessionId"
    WHERE a."score" IS NOT NULL AND a."score" < 80
    ORDER BY a."enrollmentId", a."topic", a."createdAt" ASC
) f
WHERE m."enrollmentId" = f."enrollmentId" AND m."topic" = f."topic" AND m."firstFailedAt" IS NULL;

-- Backfill 4: best score and the time of the latest graded attempt.
UPDATE "mentor_topic_mastery" m
SET "bestScore" = COALESCE(m."bestScore", g."best"), "lastAttemptAt" = COALESCE(m."lastAttemptAt", g."last")
FROM (
    SELECT a."enrollmentId", a."topic", MAX(a."score") AS "best", MAX(a."createdAt") AS "last"
    FROM "mentor_task_attempts" a
    WHERE a."score" IS NOT NULL
    GROUP BY a."enrollmentId", a."topic"
) g
WHERE m."enrollmentId" = g."enrollmentId" AND m."topic" = g."topic" AND (m."bestScore" IS NULL OR m."lastAttemptAt" IS NULL);

-- Backfill 5: a topic that was failed and is MASTERED now (two good answers in a row, MASTERED_STREAK) gets its last update as masteredAt.
UPDATE "mentor_topic_mastery"
SET "masteredAt" = "updatedAt"
WHERE "masteredAt" IS NULL AND "failures" > 0 AND "streak" >= 2;
