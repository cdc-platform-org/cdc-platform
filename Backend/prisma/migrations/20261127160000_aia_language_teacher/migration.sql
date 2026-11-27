-- CreateEnum
CREATE TYPE "LanguageSkill" AS ENUM ('SPEAKING', 'LISTENING', 'READING', 'WRITING');

-- CreateEnum
CREATE TYPE "LanguageAttemptStatus" AS ENUM ('IN_PROGRESS', 'COMPLETED');

-- CreateTable
CREATE TABLE "avatar_usage_daily" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "llmPromptTokens" INTEGER NOT NULL DEFAULT 0,
    "llmCompletionTokens" INTEGER NOT NULL DEFAULT 0,
    "llmCostMicroUsd" INTEGER NOT NULL DEFAULT 0,
    "ttsChars" INTEGER NOT NULL DEFAULT 0,
    "sttSeconds" INTEGER NOT NULL DEFAULT 0,
    "speechCostMicroUsd" INTEGER NOT NULL DEFAULT 0,
    "videoSeconds" INTEGER NOT NULL DEFAULT 0,
    "videoCostMicroUsd" INTEGER NOT NULL DEFAULT 0,
    "practiceRounds" INTEGER NOT NULL DEFAULT 0,
    "totalCostMicroUsd" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "avatar_usage_daily_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "avatar_video_sessions" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastHeartbeatAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    "maxSeconds" INTEGER NOT NULL,
    "countedSeconds" INTEGER NOT NULL DEFAULT 0,
    "endReason" TEXT,

    CONSTRAINT "avatar_video_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "language_skill_attempts" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sourceLanguage" TEXT NOT NULL,
    "targetLanguage" TEXT NOT NULL,
    "skill" "LanguageSkill" NOT NULL,
    "level" TEXT,
    "topic" TEXT,
    "status" "LanguageAttemptStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "content" JSONB NOT NULL,
    "response" JSONB,
    "feedback" JSONB,
    "score" INTEGER,
    "mistakes" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "language_skill_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "avatar_usage_daily_userId_day_key" ON "avatar_usage_daily"("userId", "day");

-- CreateIndex
CREATE INDEX "avatar_video_sessions_userId_endedAt_idx" ON "avatar_video_sessions"("userId", "endedAt");

-- CreateIndex
CREATE INDEX "avatar_video_sessions_userId_startedAt_idx" ON "avatar_video_sessions"("userId", "startedAt");

-- CreateIndex
CREATE INDEX "language_skill_attempts_userId_createdAt_idx" ON "language_skill_attempts"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "language_skill_attempts_userId_targetLanguage_skill_idx" ON "language_skill_attempts"("userId", "targetLanguage", "skill");

-- AddForeignKey
ALTER TABLE "avatar_usage_daily" ADD CONSTRAINT "avatar_usage_daily_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "avatar_video_sessions" ADD CONSTRAINT "avatar_video_sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "language_skill_attempts" ADD CONSTRAINT "language_skill_attempts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

