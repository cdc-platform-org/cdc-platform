-- Book Studio Phase A0: studio_projects, studio_settings, studio_cost_events, studio_audit_logs.
-- Purely additive (new tables/enums only); no existing table is altered.
-- CreateEnum
CREATE TYPE "StudioProjectStatus" AS ENUM ('DRAFT', 'ACTIVE', 'PAUSED_BUDGET', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "StudioCostStatus" AS ENUM ('RESERVED', 'SETTLED', 'RELEASED');

-- CreateTable
CREATE TABLE "studio_projects" (
    "id" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "genre" TEXT NOT NULL,
    "language" "BookLanguage" NOT NULL,
    "trimPreset" TEXT NOT NULL DEFAULT '6x9',
    "paperType" TEXT NOT NULL DEFAULT 'white',
    "bleed" BOOLEAN NOT NULL DEFAULT false,
    "modules" JSONB NOT NULL DEFAULT '["book-engine"]',
    "status" "StudioProjectStatus" NOT NULL DEFAULT 'DRAFT',
    "spendCapUsd" DOUBLE PRECISION NOT NULL DEFAULT 15,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "studio_projects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "studio_settings" (
    "id" TEXT NOT NULL,
    "dailyCapUsd" DOUBLE PRECISION NOT NULL DEFAULT 50,
    "monthlyCapUsd" DOUBLE PRECISION NOT NULL DEFAULT 400,
    "projectCapEnUsd" DOUBLE PRECISION NOT NULL DEFAULT 15,
    "projectCapKaUsd" DOUBLE PRECISION NOT NULL DEFAULT 30,
    "modules" JSONB NOT NULL DEFAULT '{}',
    "providers" JSONB NOT NULL DEFAULT '{}',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "studio_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "studio_cost_events" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "module" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "itemKey" TEXT NOT NULL DEFAULT '',
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "status" "StudioCostStatus" NOT NULL DEFAULT 'RESERVED',
    "estimatedUsd" DOUBLE PRECISION NOT NULL,
    "actualUsd" DOUBLE PRECISION,
    "model" TEXT,
    "tokensIn" INTEGER,
    "tokensOut" INTEGER,
    "images" INTEGER,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "settledAt" TIMESTAMP(3),

    CONSTRAINT "studio_cost_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "studio_audit_logs" (
    "id" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "projectId" TEXT,
    "detail" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "studio_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "studio_projects_createdById_idx" ON "studio_projects"("createdById");

-- CreateIndex
CREATE INDEX "studio_projects_status_idx" ON "studio_projects"("status");

-- CreateIndex
CREATE INDEX "studio_cost_events_createdAt_idx" ON "studio_cost_events"("createdAt");

-- CreateIndex
CREATE INDEX "studio_cost_events_projectId_module_idx" ON "studio_cost_events"("projectId", "module");

-- CreateIndex
CREATE INDEX "studio_cost_events_status_createdAt_idx" ON "studio_cost_events"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "studio_cost_events_projectId_module_stage_itemKey_attempt_key" ON "studio_cost_events"("projectId", "module", "stage", "itemKey", "attempt");

-- CreateIndex
CREATE INDEX "studio_audit_logs_projectId_createdAt_idx" ON "studio_audit_logs"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "studio_audit_logs_createdAt_idx" ON "studio_audit_logs"("createdAt");

-- AddForeignKey
ALTER TABLE "studio_projects" ADD CONSTRAINT "studio_projects_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "studio_cost_events" ADD CONSTRAINT "studio_cost_events_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "studio_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

