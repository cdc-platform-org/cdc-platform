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
-- A ready-made course has no seat limit (same rule as routes/courses/shared.ts withDeliveryModeRules).
UPDATE "courses" SET "deliveryMode" = 'AI_AGENT_COURSE', "maxCapacity" = NULL
WHERE "deliveryMode" = 'LIVE_WORKSHOP'
  AND "id" IN (SELECT "courseId" FROM "course_agent_configs" WHERE "mentorCourseId" IS NOT NULL);
