-- AlterTable
ALTER TABLE "users" ADD COLUMN     "isStudentBadge" BOOLEAN NOT NULL DEFAULT false;

-- Backfill: everyone who already holds a course enrollment gets the badge.
UPDATE "users" SET "isStudentBadge" = true
WHERE EXISTS (SELECT 1 FROM "course_enrollments" ce WHERE ce."userId" = "users"."id");
