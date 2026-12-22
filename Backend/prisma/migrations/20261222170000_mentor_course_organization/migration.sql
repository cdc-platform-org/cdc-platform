-- The company a course-mentor course belongs to (work.cdc.org.ge). NULL = an ordinary teacher's course, behaviour unchanged.
-- Additive only: one nullable column, no backfill. Roll back by dropping the column.

-- AlterTable
ALTER TABLE "mentor_courses" ADD COLUMN     "organizationId" TEXT;
