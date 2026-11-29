-- AI-led course: human-in-the-loop review cycle, official-sources-only refresh, lesson pass score, catalog lesson link.
-- Additive only: nullable columns or columns with a default; nothing is dropped, renamed or rewritten, existing rows keep working unchanged
-- (officialSourcesOnly defaults to false, newsWindowDays and lessonPassScore to NULL = no window / no bar, so every existing course behaves exactly as before).

-- AlterTable
ALTER TABLE "mentor_lessons" ADD COLUMN     "catalogLessonId" TEXT;

-- AlterTable
ALTER TABLE "course_agent_configs" ADD COLUMN     "lastReviewedAt" TIMESTAMP(3),
ADD COLUMN     "lessonPassScore" INTEGER,
ADD COLUMN     "newsWindowDays" INTEGER,
ADD COLUMN     "nextReviewDueAt" TIMESTAMP(3),
ADD COLUMN     "officialSourcesOnly" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "course_knowledge_versions" ADD COLUMN     "reviewedAt" TIMESTAMP(3),
ADD COLUMN     "reviewedById" TEXT;

-- AlterTable
ALTER TABLE "course_knowledge_items" ADD COLUMN     "editedAt" TIMESTAMP(3),
ADD COLUMN     "editedById" TEXT,
ADD COLUMN     "proposedPayload" JSONB;
