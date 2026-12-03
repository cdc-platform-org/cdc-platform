-- CDC Office Tutor: knowledge base, curated answers, question log, extension device tokens, settings, ingest runs.
-- Additive only (new tables + FKs to users); no existing table or column changes.
-- CreateTable
CREATE TABLE "office_tutor_settings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "dailyFreeLimit" INTEGER NOT NULL DEFAULT 20,
    "kaModel" TEXT NOT NULL DEFAULT 'main',
    "mainDailyCap" INTEGER NOT NULL DEFAULT 200,
    "updatedByEmail" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "office_tutor_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "office_tutor_docs" (
    "id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "sourceUrl" TEXT NOT NULL,
    "app" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "lang" TEXT NOT NULL DEFAULT 'en',
    "license" TEXT,
    "contentHash" TEXT NOT NULL,
    "chunkCount" INTEGER NOT NULL DEFAULT 0,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "office_tutor_docs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "office_tutor_chunks" (
    "id" TEXT NOT NULL,
    "docId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "embedding" DOUBLE PRECISION[],
    "embeddingModel" TEXT,

    CONSTRAINT "office_tutor_chunks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "office_tutor_curated_answers" (
    "id" TEXT NOT NULL,
    "app" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "questionNorm" TEXT NOT NULL,
    "answerKa" TEXT NOT NULL,
    "answerEn" TEXT NOT NULL,
    "showMe" JSONB,
    "approved" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT,
    "sourceLogId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "office_tutor_curated_answers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "office_tutor_question_logs" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "app" TEXT NOT NULL,
    "lang" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "answer" TEXT,
    "answerSource" TEXT NOT NULL,
    "curatedId" TEXT,
    "citations" JSONB,
    "model" TEXT,
    "inputTokens" INTEGER,
    "outputTokens" INTEGER,
    "rating" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "office_tutor_question_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "office_tutor_device_tokens" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "office_tutor_device_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "office_tutor_ingest_runs" (
    "id" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'running',
    "docsSeen" INTEGER NOT NULL DEFAULT 0,
    "docsChanged" INTEGER NOT NULL DEFAULT 0,
    "chunksEmbedded" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "office_tutor_ingest_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "office_tutor_docs_sourceUrl_key" ON "office_tutor_docs"("sourceUrl");

-- CreateIndex
CREATE INDEX "office_tutor_docs_app_idx" ON "office_tutor_docs"("app");

-- CreateIndex
CREATE INDEX "office_tutor_docs_source_idx" ON "office_tutor_docs"("source");

-- CreateIndex
CREATE INDEX "office_tutor_chunks_docId_idx" ON "office_tutor_chunks"("docId");

-- CreateIndex
CREATE INDEX "office_tutor_curated_answers_app_approved_idx" ON "office_tutor_curated_answers"("app", "approved");

-- CreateIndex
CREATE INDEX "office_tutor_question_logs_createdAt_idx" ON "office_tutor_question_logs"("createdAt");

-- CreateIndex
CREATE INDEX "office_tutor_question_logs_userId_createdAt_idx" ON "office_tutor_question_logs"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "office_tutor_question_logs_rating_idx" ON "office_tutor_question_logs"("rating");

-- CreateIndex
CREATE UNIQUE INDEX "office_tutor_device_tokens_tokenHash_key" ON "office_tutor_device_tokens"("tokenHash");

-- CreateIndex
CREATE INDEX "office_tutor_device_tokens_userId_idx" ON "office_tutor_device_tokens"("userId");

-- CreateIndex
CREATE INDEX "office_tutor_ingest_runs_startedAt_idx" ON "office_tutor_ingest_runs"("startedAt");

-- AddForeignKey
ALTER TABLE "office_tutor_chunks" ADD CONSTRAINT "office_tutor_chunks_docId_fkey" FOREIGN KEY ("docId") REFERENCES "office_tutor_docs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "office_tutor_curated_answers" ADD CONSTRAINT "office_tutor_curated_answers_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "office_tutor_question_logs" ADD CONSTRAINT "office_tutor_question_logs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "office_tutor_device_tokens" ADD CONSTRAINT "office_tutor_device_tokens_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

