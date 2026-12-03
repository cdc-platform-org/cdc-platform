-- AlterTable
ALTER TABLE "courses" ADD COLUMN     "learnTools" TEXT[] DEFAULT ARRAY['auto']::TEXT[];
