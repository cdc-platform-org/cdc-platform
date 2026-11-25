-- Additive tables only; no existing columns, enums or rows are modified.
CREATE TABLE "cmo_campaigns" (
  "id" TEXT NOT NULL, "productId" TEXT NOT NULL, "market" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PREPARING', "destination" TEXT NOT NULL,
  "assets" JSONB NOT NULL DEFAULT '{}', "error" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "cmo_campaigns_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "cmo_campaigns_productId_market_key" ON "cmo_campaigns"("productId", "market");
CREATE INDEX "cmo_campaigns_status_updatedAt_idx" ON "cmo_campaigns"("status", "updatedAt");
CREATE TABLE "cmo_tasks" (
  "id" TEXT NOT NULL, "campaignId" TEXT NOT NULL, "stage" TEXT NOT NULL, "channel" TEXT NOT NULL,
  "format" TEXT NOT NULL, "scheduledAt" TIMESTAMP(3) NOT NULL, "status" TEXT NOT NULL DEFAULT 'SCHEDULED',
  "payload" JSONB NOT NULL, "externalId" TEXT, "error" TEXT, "startedAt" TIMESTAMP(3),
  "publishedAt" TIMESTAMP(3), "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "cmo_tasks_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "cmo_tasks_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "cmo_campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "cmo_tasks_campaignId_stage_channel_key" ON "cmo_tasks"("campaignId", "stage", "channel");
CREATE INDEX "cmo_tasks_status_scheduledAt_idx" ON "cmo_tasks"("status", "scheduledAt");
CREATE INDEX "cmo_tasks_externalId_idx" ON "cmo_tasks"("externalId");
CREATE TABLE "cmo_leads" (
  "id" TEXT NOT NULL, "channel" TEXT NOT NULL, "accountId" TEXT NOT NULL, "senderId" TEXT NOT NULL,
  "productId" TEXT, "market" TEXT NOT NULL DEFAULT 'GE', "optedOut" BOOLEAN NOT NULL DEFAULT false,
  "lastInboundAt" TIMESTAMP(3) NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "cmo_leads_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "cmo_leads_channel_accountId_senderId_key" ON "cmo_leads"("channel", "accountId", "senderId");
CREATE INDEX "cmo_leads_lastInboundAt_idx" ON "cmo_leads"("lastInboundAt");
CREATE TABLE "cmo_webhook_events" (
  "id" TEXT NOT NULL, "eventKey" TEXT NOT NULL, "channel" TEXT NOT NULL, "accountId" TEXT NOT NULL,
  "senderId" TEXT NOT NULL, "kind" TEXT NOT NULL, "objectId" TEXT NOT NULL, "mediaId" TEXT, "text" TEXT NOT NULL,
  "occurredAt" TIMESTAMP(3) NOT NULL, "status" TEXT NOT NULL DEFAULT 'QUEUED', "error" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "cmo_webhook_events_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "cmo_webhook_events_eventKey_key" ON "cmo_webhook_events"("eventKey");
CREATE INDEX "cmo_webhook_events_status_createdAt_idx" ON "cmo_webhook_events"("status", "createdAt");
CREATE INDEX "cmo_webhook_events_senderId_createdAt_idx" ON "cmo_webhook_events"("senderId", "createdAt");
CREATE TABLE "cmo_metric_snapshots" (
  "id" TEXT NOT NULL, "source" TEXT NOT NULL, "externalId" TEXT NOT NULL, "productId" TEXT NOT NULL,
  "bucket" TEXT NOT NULL, "metrics" JSONB NOT NULL,
  "collectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "cmo_metric_snapshots_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "cmo_metric_snapshots_source_externalId_bucket_key" ON "cmo_metric_snapshots"("source", "externalId", "bucket");
CREATE INDEX "cmo_metric_snapshots_productId_collectedAt_idx" ON "cmo_metric_snapshots"("productId", "collectedAt");
CREATE TABLE "cmo_jobs" (
  "key" TEXT NOT NULL, "status" TEXT NOT NULL DEFAULT 'RUNNING', "error" TEXT, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "cmo_jobs_pkey" PRIMARY KEY ("key")
);
