-- Improvement proposals of the course-mentor agent: additive only (two enums, one table). Roll back by dropping the table and the enums.
CREATE TYPE "MentorImprovementKind" AS ENUM ('MORE_EXAMPLES', 'MORE_PRACTICE', 'REMEMBER_POINT', 'CLARIFY_TOPIC');
CREATE TYPE "MentorImprovementStatus" AS ENUM ('PROPOSED', 'APPLIED', 'REJECTED', 'STALE');

CREATE TABLE "mentor_improvement_proposals" (
    "id" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "lessonId" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "kind" "MentorImprovementKind" NOT NULL,
    "evidence" JSONB NOT NULL,
    "change" JSONB NOT NULL,
    "rationale" TEXT NOT NULL,
    "planHash" TEXT NOT NULL,
    "baselineWrongRate" INTEGER NOT NULL,
    "status" "MentorImprovementStatus" NOT NULL DEFAULT 'PROPOSED',
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mentor_improvement_proposals_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "mentor_improvement_proposals_courseId_status_idx" ON "mentor_improvement_proposals"("courseId", "status");
CREATE INDEX "mentor_improvement_proposals_lessonId_idx" ON "mentor_improvement_proposals"("lessonId");
CREATE INDEX "mentor_improvement_proposals_courseId_runId_idx" ON "mentor_improvement_proposals"("courseId", "runId");

ALTER TABLE "mentor_improvement_proposals" ADD CONSTRAINT "mentor_improvement_proposals_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "mentor_courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "mentor_improvement_proposals" ADD CONSTRAINT "mentor_improvement_proposals_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "mentor_lessons"("id") ON DELETE CASCADE ON UPDATE CASCADE;
