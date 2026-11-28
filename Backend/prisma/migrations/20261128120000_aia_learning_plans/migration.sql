-- Aia personal learning plans (aia_learning_plans, aia_plan_modules, aia_chat_messages). Additive only:
-- new enums and tables, nothing existing is altered. The partial unique index at the end keeps ONE open
-- (ACTIVE or PAUSED) plan per user; Prisma cannot express it, so it lives only in this migration.

-- CreateEnum
CREATE TYPE "AiaPlanStatus" AS ENUM ('ACTIVE', 'PAUSED', 'COMPLETED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "AiaDiagnosticMode" AS ENUM ('THOROUGH', 'LIGHT');

-- CreateEnum
CREATE TYPE "AiaPackage" AS ENUM ('PAYG7', 'PAYG14', 'MONTHLY');

-- CreateEnum
CREATE TYPE "AiaModuleStatus" AS ENUM ('LOCKED', 'IN_PROGRESS', 'COMPLETED');

-- CreateTable
CREATE TABLE "aia_learning_plans" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "teachingLanguage" TEXT NOT NULL,
    "goal" TEXT,
    "adjacentTool" TEXT,
    "diagnosticMode" "AiaDiagnosticMode",
    "diagnosticSummary" JSONB NOT NULL DEFAULT '[]',
    "weeklyDays" INTEGER,
    "sessionMinutes" INTEGER,
    "estimatedDays" INTEGER,
    "recommendedPackage" "AiaPackage",
    "showFinale" BOOLEAN NOT NULL DEFAULT false,
    "status" "AiaPlanStatus" NOT NULL DEFAULT 'ACTIVE',
    "progressPercent" INTEGER NOT NULL DEFAULT 0,
    "pausedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "lastActivityAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "aia_learning_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "aia_plan_modules" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "orderIndex" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "minutes" INTEGER NOT NULL,
    "startDay" INTEGER,
    "endDay" INTEGER,
    "resources" JSONB NOT NULL DEFAULT '{}',
    "practicalTask" TEXT NOT NULL DEFAULT '',
    "status" "AiaModuleStatus" NOT NULL DEFAULT 'LOCKED',
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "aia_plan_modules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "aia_chat_messages" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "moduleId" TEXT,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "aia_chat_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "aia_learning_plans_userId_status_idx" ON "aia_learning_plans"("userId", "status");

-- CreateIndex
CREATE INDEX "aia_learning_plans_userId_createdAt_idx" ON "aia_learning_plans"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "aia_plan_modules_planId_idx" ON "aia_plan_modules"("planId");

-- CreateIndex
CREATE UNIQUE INDEX "aia_plan_modules_planId_orderIndex_key" ON "aia_plan_modules"("planId", "orderIndex");

-- CreateIndex
CREATE INDEX "aia_chat_messages_planId_createdAt_idx" ON "aia_chat_messages"("planId", "createdAt");

-- CreateIndex
CREATE INDEX "aia_chat_messages_moduleId_createdAt_idx" ON "aia_chat_messages"("moduleId", "createdAt");

-- CreateIndex
CREATE INDEX "aia_chat_messages_createdAt_idx" ON "aia_chat_messages"("createdAt");

-- AddForeignKey
ALTER TABLE "aia_learning_plans" ADD CONSTRAINT "aia_learning_plans_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "aia_plan_modules" ADD CONSTRAINT "aia_plan_modules_planId_fkey" FOREIGN KEY ("planId") REFERENCES "aia_learning_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "aia_chat_messages" ADD CONSTRAINT "aia_chat_messages_planId_fkey" FOREIGN KEY ("planId") REFERENCES "aia_learning_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "aia_chat_messages" ADD CONSTRAINT "aia_chat_messages_moduleId_fkey" FOREIGN KEY ("moduleId") REFERENCES "aia_plan_modules"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- One open plan per user: a finished (COMPLETED) or ARCHIVED plan does not block a new one.
CREATE UNIQUE INDEX "aia_learning_plans_one_open_per_user" ON "aia_learning_plans"("userId") WHERE "status" IN ('ACTIVE', 'PAUSED');
