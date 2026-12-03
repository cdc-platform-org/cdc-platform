-- CreateTable
CREATE TABLE "admin_copilot_actions" (
    "id" TEXT NOT NULL,
    "adminId" TEXT NOT NULL,
    "tool" TEXT NOT NULL,
    "args" JSONB NOT NULL,
    "preview" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "result" JSONB,
    "error" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "appliedAt" TIMESTAMP(3),

    CONSTRAINT "admin_copilot_actions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "admin_copilot_actions_adminId_createdAt_idx" ON "admin_copilot_actions"("adminId", "createdAt");

-- CreateIndex
CREATE INDEX "admin_copilot_actions_status_expiresAt_idx" ON "admin_copilot_actions"("status", "expiresAt");

