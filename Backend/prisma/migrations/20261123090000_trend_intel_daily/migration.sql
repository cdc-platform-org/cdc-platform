-- Daily trend intelligence (services/trendIntel/): additive only, two new tables.
-- CreateTable
CREATE TABLE "trend_briefs_daily" (
    "id" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RUNNING',
    "brief" JSONB,
    "sources" JSONB NOT NULL DEFAULT '{}',
    "costUsd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "error" TEXT,
    "trigger" TEXT NOT NULL DEFAULT 'SCHEDULE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "trend_briefs_daily_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trend_signals" (
    "id" TEXT NOT NULL,
    "briefId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "keyword" TEXT,
    "data" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "trend_signals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "trend_briefs_daily_day_key" ON "trend_briefs_daily"("day");

-- CreateIndex
CREATE INDEX "trend_signals_briefId_idx" ON "trend_signals"("briefId");

-- AddForeignKey
ALTER TABLE "trend_signals" ADD CONSTRAINT "trend_signals_briefId_fkey" FOREIGN KEY ("briefId") REFERENCES "trend_briefs_daily"("id") ON DELETE CASCADE ON UPDATE CASCADE;

