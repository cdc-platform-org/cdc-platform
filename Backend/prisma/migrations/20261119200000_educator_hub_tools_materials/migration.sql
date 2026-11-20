-- Additive: new Educator Hub generation types and the teacher materials library.
ALTER TYPE "EducatorGenerationType" ADD VALUE IF NOT EXISTS 'COMPLEX_TASK';
ALTER TYPE "EducatorGenerationType" ADD VALUE IF NOT EXISTS 'YEAR_PLAN';
ALTER TYPE "EducatorGenerationType" ADD VALUE IF NOT EXISTS 'WORKSHEET';
ALTER TYPE "EducatorGenerationType" ADD VALUE IF NOT EXISTS 'JOURNAL_COMMENT';

CREATE TABLE "teacher_materials" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "subject" TEXT,
    "grade" TEXT,
    "body" TEXT NOT NULL,
    "content" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "teacher_materials_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "teacher_materials_userId_createdAt_idx" ON "teacher_materials"("userId", "createdAt");
CREATE INDEX "teacher_materials_userId_type_idx" ON "teacher_materials"("userId", "type");
ALTER TABLE "teacher_materials" ADD CONSTRAINT "teacher_materials_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
