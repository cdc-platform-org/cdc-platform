-- CreateEnum
CREATE TYPE "StudioOutlineStatus" AS ENUM ('DRAFT', 'APPROVED');

-- CreateEnum
CREATE TYPE "StudioChapterStatus" AS ENUM ('DRAFT', 'QA_FAILED', 'READY_FOR_REVIEW', 'APPROVED');

-- CreateTable
CREATE TABLE "studio_bibles" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "contentHash" TEXT NOT NULL,
    "json" JSONB NOT NULL,
    "lockedParts" JSONB NOT NULL DEFAULT '[]',
    "staleParts" JSONB NOT NULL DEFAULT '[]',
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "studio_bibles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "studio_bible_versions" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "contentHash" TEXT NOT NULL,
    "json" JSONB NOT NULL,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "studio_bible_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "studio_outlines" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "status" "StudioOutlineStatus" NOT NULL DEFAULT 'DRAFT',
    "json" JSONB NOT NULL,
    "bibleVersion" INTEGER NOT NULL,
    "promptVersion" TEXT NOT NULL,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "studio_outlines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "studio_chapters" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "blocks" JSONB NOT NULL,
    "status" "StudioChapterStatus" NOT NULL DEFAULT 'DRAFT',
    "qaReport" JSONB,
    "bibleVersion" INTEGER NOT NULL,
    "promptVersion" TEXT NOT NULL,
    "wordCount" INTEGER NOT NULL DEFAULT 0,
    "memoryAfter" TEXT NOT NULL DEFAULT '',
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "studio_chapters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "studio_stage_runs" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "itemKey" TEXT NOT NULL DEFAULT '',
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "language" TEXT NOT NULL,
    "promptVersion" TEXT NOT NULL,
    "promptHash" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "promptTokens" INTEGER NOT NULL DEFAULT 0,
    "completionTokens" INTEGER NOT NULL DEFAULT 0,
    "costUsd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "studio_stage_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "studio_bibles_projectId_key" ON "studio_bibles"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "studio_bible_versions_projectId_version_key" ON "studio_bible_versions"("projectId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "studio_outlines_projectId_key" ON "studio_outlines"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "studio_chapters_projectId_number_key" ON "studio_chapters"("projectId", "number");

-- CreateIndex
CREATE INDEX "studio_stage_runs_projectId_stage_itemKey_idx" ON "studio_stage_runs"("projectId", "stage", "itemKey");

-- AddForeignKey
ALTER TABLE "studio_bibles" ADD CONSTRAINT "studio_bibles_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "studio_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "studio_bible_versions" ADD CONSTRAINT "studio_bible_versions_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "studio_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "studio_outlines" ADD CONSTRAINT "studio_outlines_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "studio_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "studio_chapters" ADD CONSTRAINT "studio_chapters_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "studio_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "studio_stage_runs" ADD CONSTRAINT "studio_stage_runs_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "studio_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

