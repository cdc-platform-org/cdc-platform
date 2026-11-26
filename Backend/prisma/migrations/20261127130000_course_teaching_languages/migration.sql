-- AlterTable
ALTER TABLE "courses" ADD COLUMN     "teachingLanguages" TEXT[] DEFAULT ARRAY[]::TEXT[];
