-- Mentor CV link and experience summary (ka + en) shown behind the "CV / Experience" button on a live workshop's mentor card.
-- Additive only: three nullable columns, existing courses keep NULL and show no button. Roll back by dropping the columns.

-- AlterTable
ALTER TABLE "courses" ADD COLUMN     "mentorCvUrl" TEXT,
ADD COLUMN     "mentorExperience" TEXT,
ADD COLUMN     "mentorExperienceEn" TEXT;
