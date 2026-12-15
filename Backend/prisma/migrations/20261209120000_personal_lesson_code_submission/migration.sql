-- Code Studio: the learner's submitted HTML/CSS/JS for a personal-course lesson (drafts stay in the browser).
ALTER TABLE "personal_course_lessons" ADD COLUMN "codeSubmission" JSONB,
ADD COLUMN "codeSubmittedAt" TIMESTAMP(3);
