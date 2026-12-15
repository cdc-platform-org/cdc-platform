-- Universal ecosystem tool access (additive only: one new enum, two new tables, no change to existing rows).
-- CreateEnum
CREATE TYPE "ToolAccessStatus" AS ENUM ('trial', 'active', 'expired', 'revoked');

-- CreateTable
CREATE TABLE "user_tool_access" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "toolKey" TEXT NOT NULL,
    "status" "ToolAccessStatus" NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "isUnlimited" BOOLEAN NOT NULL DEFAULT false,
    "trialUsedAt" TIMESTAMP(3),
    "grantedByAdminId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_tool_access_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tool_access_configs" (
    "toolKey" TEXT NOT NULL,
    "autoTrialEnabled" BOOLEAN NOT NULL DEFAULT true,
    "defaultTrialDays" INTEGER NOT NULL DEFAULT 7,
    "trialCredits" INTEGER NOT NULL DEFAULT 0,
    "updatedByAdminId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tool_access_configs_pkey" PRIMARY KEY ("toolKey")
);

-- CreateIndex
CREATE UNIQUE INDEX "user_tool_access_userId_toolKey_key" ON "user_tool_access"("userId", "toolKey");

-- CreateIndex
CREATE INDEX "user_tool_access_toolKey_status_idx" ON "user_tool_access"("toolKey", "status");

-- AddForeignKey
ALTER TABLE "user_tool_access" ADD CONSTRAINT "user_tool_access_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
