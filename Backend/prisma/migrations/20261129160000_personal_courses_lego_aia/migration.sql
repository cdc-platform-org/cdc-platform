-- "Lego Aia" personal courses (personal_courses, personal_course_modules, personal_course_lessons, personal_mentor_messages).
-- Additive only: new enums and tables, nothing existing is altered or dropped. The partial unique index at the end keeps at most ONE
-- FOCUS_NOW course per user while it is being learned (status ACTIVE); Prisma cannot express it, so it lives only in this migration.

-- CreateEnum
CREATE TYPE "PersonalCoursePriority" AS ENUM ('FOCUS_NOW', 'ACTIVE', 'BACKLOG');

-- CreateEnum
CREATE TYPE "PersonalCourseStatus" AS ENUM ('ACTIVE', 'COMPLETED', 'ARCHIVED');

-- CreateTable
CREATE TABLE "personal_courses" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "goal" TEXT NOT NULL,
    "experienceLevel" TEXT NOT NULL,
    "experienceNote" TEXT,
    "deadlineAt" DATE,
    "deadlineNote" TEXT,
    "language" TEXT NOT NULL DEFAULT 'ka',
    "priority" "PersonalCoursePriority" NOT NULL DEFAULT 'BACKLOG',
    "recommendedPriority" "PersonalCoursePriority",
    "priorityReason" TEXT,
    "status" "PersonalCourseStatus" NOT NULL DEFAULT 'ACTIVE',
    "summary" TEXT,
    "grounded" BOOLEAN NOT NULL DEFAULT false,
    "sources" JSONB NOT NULL DEFAULT '[]',
    "progressPercent" INTEGER NOT NULL DEFAULT 0,
    "lastActivityAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "personal_courses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "personal_course_modules" (
    "id" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "orderIndex" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "personal_course_modules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "personal_course_lessons" (
    "id" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "moduleId" TEXT NOT NULL,
    "orderIndex" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "objective" TEXT NOT NULL DEFAULT '',
    "minutes" INTEGER NOT NULL DEFAULT 30,
    "content" JSONB,
    "contentAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "quizScore" INTEGER,
    "quizAttempts" INTEGER NOT NULL DEFAULT 0,
    "mentorSummary" TEXT,
    "mentorSummaryUpTo" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "personal_course_lessons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "personal_mentor_messages" (
    "id" TEXT NOT NULL,
    "lessonId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "personal_mentor_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "personal_courses_userId_status_priority_idx" ON "personal_courses"("userId", "status", "priority");

-- CreateIndex
CREATE INDEX "personal_courses_userId_createdAt_idx" ON "personal_courses"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "personal_course_modules_courseId_orderIndex_key" ON "personal_course_modules"("courseId", "orderIndex");

-- CreateIndex
CREATE INDEX "personal_course_lessons_moduleId_idx" ON "personal_course_lessons"("moduleId");

-- CreateIndex
CREATE UNIQUE INDEX "personal_course_lessons_courseId_orderIndex_key" ON "personal_course_lessons"("courseId", "orderIndex");

-- CreateIndex
CREATE INDEX "personal_mentor_messages_lessonId_createdAt_idx" ON "personal_mentor_messages"("lessonId", "createdAt");

-- AddForeignKey
ALTER TABLE "personal_courses" ADD CONSTRAINT "personal_courses_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "personal_course_modules" ADD CONSTRAINT "personal_course_modules_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "personal_courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "personal_course_lessons" ADD CONSTRAINT "personal_course_lessons_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "personal_courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "personal_course_lessons" ADD CONSTRAINT "personal_course_lessons_moduleId_fkey" FOREIGN KEY ("moduleId") REFERENCES "personal_course_modules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "personal_mentor_messages" ADD CONSTRAINT "personal_mentor_messages_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "personal_course_lessons"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- One focus course per user: a COMPLETED or ARCHIVED course does not block the next one; ACTIVE / BACKLOG courses are not limited here (the service caps them).
CREATE UNIQUE INDEX "personal_courses_one_focus_per_user" ON "personal_courses"("userId") WHERE "priority" = 'FOCUS_NOW' AND "status" = 'ACTIVE';
