warn The configuration property `package.json#prisma` is deprecated and will be removed in Prisma 7. Please migrate to a Prisma config file (e.g., `prisma.config.ts`).
For more information, see: https://pris.ly/prisma-config

-- CreateEnum
CREATE TYPE "CourseKnowledgeStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'REJECTED', 'SUPERSEDED', 'ROLLED_BACK');

-- CreateTable
CREATE TABLE "course_agent_configs" (
    "id" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "mentorCourseId" TEXT,
    "targetLanguage" TEXT NOT NULL DEFAULT 'en',
    "supportedLocales" TEXT[] DEFAULT ARRAY['ka', 'en', 'ru', 'az', 'hy', 'de', 'fr', 'es', 'tr']::TEXT[],
    "topic" TEXT NOT NULL,
    "persona" JSONB,
    "systemPromptExtra" TEXT,
    "autoUpdateEnabled" BOOLEAN NOT NULL DEFAULT true,
    "autoPublish" BOOLEAN NOT NULL DEFAULT false,
    "updateIntervalDays" INTEGER NOT NULL DEFAULT 7,
    "lastKnowledgeUpdateAt" TIMESTAMP(3),
    "nextKnowledgeUpdateAt" TIMESTAMP(3),
    "activeKnowledgeVersionId" TEXT,
    "maxCostUsdPerRun" DOUBLE PRECISION NOT NULL DEFAULT 1.5,
    "minValidRatio" DOUBLE PRECISION NOT NULL DEFAULT 0.7,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "course_agent_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "course_knowledge_sources" (
    "id" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'PAGE',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "lastFetchedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "course_knowledge_sources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "course_knowledge_versions" (
    "id" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "CourseKnowledgeStatus" NOT NULL DEFAULT 'DRAFT',
    "generatedBy" TEXT NOT NULL,
    "summary" TEXT,
    "diff" JSONB,
    "validationReport" JSONB,
    "costUsd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "publishedAt" TIMESTAMP(3),
    "publishedById" TEXT,
    "rejectedReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "course_knowledge_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "course_knowledge_items" (
    "id" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "stableKey" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "asOfDate" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "sourceUrl" TEXT,
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "verified" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "course_knowledge_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "course_knowledge_update_runs" (
    "id" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "versionId" TEXT,
    "trigger" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RUNNING',
    "error" TEXT,
    "costUsd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "course_knowledge_update_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "course_agent_configs_courseId_key" ON "course_agent_configs"("courseId");

-- CreateIndex
CREATE INDEX "course_agent_configs_autoUpdateEnabled_nextKnowledgeUpdateA_idx" ON "course_agent_configs"("autoUpdateEnabled", "nextKnowledgeUpdateAt");

-- CreateIndex
CREATE UNIQUE INDEX "course_knowledge_sources_courseId_url_key" ON "course_knowledge_sources"("courseId", "url");

-- CreateIndex
CREATE INDEX "course_knowledge_versions_courseId_status_idx" ON "course_knowledge_versions"("courseId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "course_knowledge_versions_courseId_version_key" ON "course_knowledge_versions"("courseId", "version");

-- CreateIndex
CREATE INDEX "course_knowledge_items_stableKey_idx" ON "course_knowledge_items"("stableKey");

-- CreateIndex
CREATE UNIQUE INDEX "course_knowledge_items_versionId_stableKey_key" ON "course_knowledge_items"("versionId", "stableKey");

-- CreateIndex
CREATE INDEX "course_knowledge_update_runs_courseId_startedAt_idx" ON "course_knowledge_update_runs"("courseId", "startedAt");

-- CreateIndex
CREATE INDEX "course_knowledge_update_runs_status_startedAt_idx" ON "course_knowledge_update_runs"("status", "startedAt");

-- AddForeignKey
ALTER TABLE "course_agent_configs" ADD CONSTRAINT "course_agent_configs_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_knowledge_sources" ADD CONSTRAINT "course_knowledge_sources_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_knowledge_versions" ADD CONSTRAINT "course_knowledge_versions_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_knowledge_items" ADD CONSTRAINT "course_knowledge_items_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "course_knowledge_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_knowledge_update_runs" ADD CONSTRAINT "course_knowledge_update_runs_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_knowledge_update_runs" ADD CONSTRAINT "course_knowledge_update_runs_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "course_knowledge_versions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

