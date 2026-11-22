-- Studio pipeline (services/studioPipeline/): jobs and their per-product items.
-- Additive only: two new tables and three new enums; nothing existing changes.
-- CreateEnum
CREATE TYPE "PipelineJobStatus" AS ENUM ('QUEUED', 'RUNNING', 'WAITING_APPROVAL', 'DONE', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PipelineJobSource" AS ENUM ('ADMIN', 'CLI', 'SCHEDULE');

-- CreateEnum
CREATE TYPE "PipelineStepStatus" AS ENUM ('PENDING', 'RUNNING', 'DONE', 'FAILED', 'SKIPPED', 'NOT_ENABLED');

-- CreateTable
CREATE TABLE "pipeline_jobs" (
    "id" TEXT NOT NULL,
    "command" TEXT NOT NULL,
    "plan" JSONB NOT NULL,
    "status" "PipelineJobStatus" NOT NULL DEFAULT 'QUEUED',
    "source" "PipelineJobSource" NOT NULL,
    "createdById" TEXT,
    "costUsd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "report" JSONB,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "pipeline_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pipeline_items" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "index" INTEGER NOT NULL,
    "category" TEXT NOT NULL,
    "theme" TEXT NOT NULL,
    "status" "PipelineJobStatus" NOT NULL DEFAULT 'QUEUED',
    "productId" TEXT,
    "productAgentRunId" TEXT,
    "designStatus" "PipelineStepStatus" NOT NULL DEFAULT 'PENDING',
    "storeStatus" "PipelineStepStatus" NOT NULL DEFAULT 'PENDING',
    "etsyStatus" "PipelineStepStatus" NOT NULL DEFAULT 'NOT_ENABLED',
    "socialStatus" "PipelineStepStatus" NOT NULL DEFAULT 'NOT_ENABLED',
    "steps" JSONB NOT NULL DEFAULT '{}',
    "costUsd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pipeline_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "pipeline_jobs_status_idx" ON "pipeline_jobs"("status");

-- CreateIndex
CREATE INDEX "pipeline_jobs_createdAt_idx" ON "pipeline_jobs"("createdAt");

-- CreateIndex
CREATE INDEX "pipeline_items_jobId_idx" ON "pipeline_items"("jobId");

-- CreateIndex
CREATE INDEX "pipeline_items_status_idx" ON "pipeline_items"("status");

-- AddForeignKey
ALTER TABLE "pipeline_items" ADD CONSTRAINT "pipeline_items_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "pipeline_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

