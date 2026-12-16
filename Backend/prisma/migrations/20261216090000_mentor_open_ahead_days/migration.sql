-- Automatic early opening of lessons for a teacher-led group (0 = on the lesson date, as before).
ALTER TABLE "mentor_courses" ADD COLUMN "openAheadDays" INTEGER NOT NULL DEFAULT 0;
