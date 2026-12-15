-- Ready-made course agent (services/readyCourseAgent): billing type of a course, and what the agent built a course from.
-- Additive only: every existing course stays ONE_TIME, every existing agent config keeps ragBuildStatus NULL (= not agent-built).

CREATE TYPE "CourseBillingType" AS ENUM ('ONE_TIME', 'MONTHLY');

ALTER TABLE "courses" ADD COLUMN "billingType" "CourseBillingType" NOT NULL DEFAULT 'ONE_TIME';

ALTER TABLE "course_agent_configs"
  ADD COLUMN "ragBuildStatus" TEXT,
  ADD COLUMN "ragBuildError" TEXT,
  ADD COLUMN "ragFolderIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "ragSourceKeys" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "ragSourceState" JSONB,
  ADD COLUMN "ragSyncedAt" TIMESTAMP(3);

-- Data fix: a catalog course that an AI teacher leads (its agent config has an AI-teacher structure) is a ready-made AI course,
-- not a live workshop. Such courses were created before Course.deliveryMode existed (e.g. the AI Business English seed) and kept
-- the LIVE_WORKSHOP default, so they showed up among live courses in the catalog and in /admin/course-agent.
-- A course WITH a seat limit is a real cohort workshop and is left alone (its limit is never erased); an admin can still move it
-- with the "move to ready-made AI courses" button in /admin/course-agent.
UPDATE "courses" SET "deliveryMode" = 'AI_AGENT_COURSE'
WHERE "deliveryMode" = 'LIVE_WORKSHOP'
  AND "maxCapacity" IS NULL
  AND "id" IN (SELECT "courseId" FROM "course_agent_configs" WHERE "mentorCourseId" IS NOT NULL);
