-- CreateEnum
CREATE TYPE "LearningPassKind" AS ENUM ('PAYG_7_DAY', 'MONTHLY_30_DAY');

-- CreateTable
CREATE TABLE "learning_trials" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "courseId" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "source" TEXT,
    "convertedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "learning_trials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "learning_passes" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" "LearningPassKind" NOT NULL,
    "courseId" TEXT,
    "startsAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "paymentRef" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "learning_passes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mentor_ai_usage" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "promptTokens" INTEGER NOT NULL DEFAULT 0,
    "completionTokens" INTEGER NOT NULL DEFAULT 0,
    "costMicroUsd" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mentor_ai_usage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "learning_trials_userId_key" ON "learning_trials"("userId");

-- CreateIndex
CREATE INDEX "learning_trials_endsAt_idx" ON "learning_trials"("endsAt");

-- CreateIndex
CREATE UNIQUE INDEX "learning_passes_paymentRef_key" ON "learning_passes"("paymentRef");

-- CreateIndex
CREATE INDEX "learning_passes_userId_endsAt_idx" ON "learning_passes"("userId", "endsAt");

-- CreateIndex
CREATE INDEX "mentor_ai_usage_userId_createdAt_idx" ON "mentor_ai_usage"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "learning_trials" ADD CONSTRAINT "learning_trials_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "learning_passes" ADD CONSTRAINT "learning_passes_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mentor_ai_usage" ADD CONSTRAINT "mentor_ai_usage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

