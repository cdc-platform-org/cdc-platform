-- AI Tutor: teacher lesson unlock overrides, lesson theory cache, topic tags + weak-spot mastery. Additive only.
ALTER TABLE "mentor_courses" ADD COLUMN "unlockedThrough" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "mentor_enrollments" ADD COLUMN "unlockedThrough" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "mentor_lessons" ADD COLUMN "theory" JSONB;
ALTER TABLE "mentor_tasks" ADD COLUMN "topic" TEXT;
ALTER TABLE "mentor_tasks" ADD COLUMN "isRemedial" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "mentor_topic_mastery" (
    "id" TEXT NOT NULL,
    "enrollmentId" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "streak" INTEGER NOT NULL DEFAULT 0,
    "lastScore" DOUBLE PRECISION,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "mentor_topic_mastery_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "mentor_topic_mastery_enrollmentId_topic_key" ON "mentor_topic_mastery"("enrollmentId", "topic");
ALTER TABLE "mentor_topic_mastery" ADD CONSTRAINT "mentor_topic_mastery_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "mentor_enrollments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
