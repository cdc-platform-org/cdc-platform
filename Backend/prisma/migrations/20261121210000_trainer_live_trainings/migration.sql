-- Additive: trainers can propose their own live trainings / workshops
-- (reviewed by an admin), and every training gets an auto-created AI mentor.
CREATE TYPE "LiveTrainingFormat" AS ENUM ('TRAINING', 'WORKSHOP');
CREATE TYPE "LiveTrainingReviewStatus" AS ENUM ('PENDING_REVIEW', 'NEEDS_REVISION', 'APPROVED', 'REJECTED');

ALTER TABLE "live_trainings" ADD COLUMN "format" "LiveTrainingFormat" NOT NULL DEFAULT 'TRAINING';
ALTER TABLE "live_trainings" ADD COLUMN "createdByUserId" TEXT;
ALTER TABLE "live_trainings" ADD COLUMN "reviewStatus" "LiveTrainingReviewStatus";
ALTER TABLE "live_trainings" ADD COLUMN "reviewNote" TEXT;
CREATE INDEX "live_trainings_createdByUserId_idx" ON "live_trainings"("createdByUserId");
CREATE INDEX "live_trainings_reviewStatus_idx" ON "live_trainings"("reviewStatus");

ALTER TABLE "iako_assistant_profiles" ADD COLUMN "generalMentor" BOOLEAN NOT NULL DEFAULT false;
