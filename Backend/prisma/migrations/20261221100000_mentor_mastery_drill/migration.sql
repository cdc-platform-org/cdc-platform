-- Mastery Drill of the course mentor (services/courseMentorAgent/drillEngine.ts, drillBank.ts, drillService.ts).
-- Additive only: three columns on mentor_topic_mastery and five new tables. Roll back by dropping the five tables and the
-- three columns; no existing value is changed except the two backfills below, which are idempotent.
--
-- requiredStreak: rows that existed before this migration keep the phase-1 rule (2 good answers in a row) so no learner sees
-- a mastered topic fall back to "practising"; the column default then becomes 3 for every new row (owner decision 2026-12-21).

-- AlterTable
ALTER TABLE "mentor_topic_mastery" ADD COLUMN     "masteryScore" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "requiredStreak" INTEGER NOT NULL DEFAULT 2,
ADD COLUMN     "streakItemIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "mentor_topic_mastery" ALTER COLUMN "requiredStreak" SET DEFAULT 3;

-- Backfill: the score that best describes an existing row is its latest graded score.
UPDATE "mentor_topic_mastery" SET "masteryScore" = LEAST(100, GREATEST(0, ROUND("lastScore")))::INTEGER
WHERE "masteryScore" = 0 AND "lastScore" IS NOT NULL;

-- CreateTable
CREATE TABLE "mentor_question_banks" (
    "id" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "lessonId" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'GENERATING',
    "promptVersion" INTEGER NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tries" INTEGER NOT NULL DEFAULT 1,
    "generatedAt" TIMESTAMP(3),
    "error" TEXT,

    CONSTRAINT "mentor_question_banks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mentor_question_items" (
    "id" TEXT NOT NULL,
    "bankId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "lessonId" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "content" JSONB NOT NULL,
    "answerKey" JSONB NOT NULL,
    "explanation" TEXT NOT NULL,
    "sourceExcerpt" TEXT,
    "difficulty" TEXT NOT NULL DEFAULT 'medium',
    "examOnly" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "contentHash" TEXT NOT NULL,
    "timesShown" INTEGER NOT NULL DEFAULT 0,
    "timesCorrect" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mentor_question_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mentor_drill_cards" (
    "id" TEXT NOT NULL,
    "enrollmentId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "box" INTEGER NOT NULL DEFAULT 1,
    "dueAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "seen" INTEGER NOT NULL DEFAULT 0,
    "lastResult" BOOLEAN,
    "lastShownAt" TIMESTAMP(3),
    "shownOrder" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "openedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mentor_drill_cards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mentor_drill_attempts" (
    "id" TEXT NOT NULL,
    "enrollmentId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "answer" TEXT NOT NULL,
    "correct" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mentor_drill_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mentor_explanation_cache" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "answerHash" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mentor_explanation_cache_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "mentor_question_banks_lessonId_locale_key" ON "mentor_question_banks"("lessonId", "locale");

-- CreateIndex
CREATE INDEX "mentor_question_banks_courseId_idx" ON "mentor_question_banks"("courseId");

-- CreateIndex
CREATE UNIQUE INDEX "mentor_question_items_bankId_contentHash_key" ON "mentor_question_items"("bankId", "contentHash");

-- CreateIndex
CREATE INDEX "mentor_question_items_courseId_topic_status_idx" ON "mentor_question_items"("courseId", "topic", "status");

-- CreateIndex
CREATE UNIQUE INDEX "mentor_drill_cards_enrollmentId_itemId_key" ON "mentor_drill_cards"("enrollmentId", "itemId");

-- CreateIndex
CREATE INDEX "mentor_drill_cards_enrollmentId_topic_dueAt_idx" ON "mentor_drill_cards"("enrollmentId", "topic", "dueAt");

-- CreateIndex
CREATE INDEX "mentor_drill_attempts_enrollmentId_topic_createdAt_idx" ON "mentor_drill_attempts"("enrollmentId", "topic", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "mentor_explanation_cache_itemId_locale_answerHash_key" ON "mentor_explanation_cache"("itemId", "locale", "answerHash");

-- AddForeignKey
ALTER TABLE "mentor_question_banks" ADD CONSTRAINT "mentor_question_banks_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "mentor_lessons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mentor_question_items" ADD CONSTRAINT "mentor_question_items_bankId_fkey" FOREIGN KEY ("bankId") REFERENCES "mentor_question_banks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mentor_drill_cards" ADD CONSTRAINT "mentor_drill_cards_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "mentor_enrollments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mentor_drill_cards" ADD CONSTRAINT "mentor_drill_cards_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "mentor_question_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mentor_drill_attempts" ADD CONSTRAINT "mentor_drill_attempts_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "mentor_enrollments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mentor_drill_attempts" ADD CONSTRAINT "mentor_drill_attempts_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "mentor_question_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mentor_explanation_cache" ADD CONSTRAINT "mentor_explanation_cache_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "mentor_question_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;
