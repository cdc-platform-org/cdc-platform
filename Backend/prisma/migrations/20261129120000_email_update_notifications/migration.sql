-- E-mail update notifications (opt-in news about new courses, workshops and platform updates).
-- Additive only: four new nullable/defaulted columns on "users", one new enum, two new tables, new indexes.
-- Nothing existing is altered, renamed or dropped. Existing users stay opted OUT (emailUpdatesOptIn defaults to false).

-- CreateEnum
CREATE TYPE "UpdateNotificationStatus" AS ENUM ('PENDING', 'SENDING', 'SENT', 'FAILED', 'SKIPPED');

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "emailUpdatesOptIn" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "emailUpdatesOptInAt" TIMESTAMP(3),
ADD COLUMN     "emailUpdatesUnsubscribedAt" TIMESTAMP(3),
ADD COLUMN     "preferredLocale" TEXT;

-- CreateTable
CREATE TABLE "update_notification_logs" (
    "id" TEXT NOT NULL,
    "eventKey" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "UpdateNotificationStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "sentAt" TIMESTAMP(3),
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "update_notification_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_update_announcements" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "titleEn" TEXT,
    "body" TEXT NOT NULL,
    "bodyEn" TEXT,
    "linkPath" TEXT,
    "contentHash" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_update_announcements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "update_notification_logs_eventKey_userId_key" ON "update_notification_logs"("eventKey", "userId");

-- CreateIndex
CREATE INDEX "update_notification_logs_status_updatedAt_idx" ON "update_notification_logs"("status", "updatedAt");

-- CreateIndex
CREATE INDEX "update_notification_logs_userId_idx" ON "update_notification_logs"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "platform_update_announcements_contentHash_key" ON "platform_update_announcements"("contentHash");

-- CreateIndex
CREATE INDEX "platform_update_announcements_createdAt_idx" ON "platform_update_announcements"("createdAt");

-- CreateIndex
CREATE INDEX "users_emailUpdatesOptIn_idx" ON "users"("emailUpdatesOptIn");

-- AddForeignKey
ALTER TABLE "update_notification_logs" ADD CONSTRAINT "update_notification_logs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
