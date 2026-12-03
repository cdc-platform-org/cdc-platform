-- AlterTable
ALTER TABLE "course_agent_configs" ALTER COLUMN "supportedLocales" SET DEFAULT ARRAY['ka', 'en', 'uk', 'az', 'hy', 'de', 'fr', 'es', 'tr']::TEXT[];

-- CreateTable
CREATE TABLE "pitch_projects" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "startupName" TEXT NOT NULL,
    "oneLiner" TEXT,
    "profile" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pitch_projects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pitch_draft_versions" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "evaluation" JSONB,
    "overallScore" DOUBLE PRECISION,
    "explanationLocale" TEXT NOT NULL DEFAULT 'ka',
    "knowledgeVersionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pitch_draft_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "investor_qa_sessions" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "persona" TEXT NOT NULL,
    "maxTurns" INTEGER NOT NULL DEFAULT 6,
    "explanationLocale" TEXT NOT NULL DEFAULT 'ka',
    "knowledgeVersionId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'IN_PROGRESS',
    "score" DOUBLE PRECISION,
    "report" JSONB,
    "lessonSessionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "investor_qa_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "investor_qa_turns" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "question" TEXT NOT NULL,
    "answer" TEXT,
    "feedback" JSONB,
    "score" DOUBLE PRECISION,
    "askedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "answeredAt" TIMESTAMP(3),

    CONSTRAINT "investor_qa_turns_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "pitch_projects_userId_courseId_key" ON "pitch_projects"("userId", "courseId");

-- CreateIndex
CREATE INDEX "pitch_draft_versions_projectId_createdAt_idx" ON "pitch_draft_versions"("projectId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "pitch_draft_versions_projectId_section_version_key" ON "pitch_draft_versions"("projectId", "section", "version");

-- CreateIndex
CREATE INDEX "investor_qa_sessions_projectId_createdAt_idx" ON "investor_qa_sessions"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "investor_qa_sessions_userId_idx" ON "investor_qa_sessions"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "investor_qa_turns_sessionId_position_key" ON "investor_qa_turns"("sessionId", "position");

-- AddForeignKey
ALTER TABLE "pitch_projects" ADD CONSTRAINT "pitch_projects_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pitch_projects" ADD CONSTRAINT "pitch_projects_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pitch_draft_versions" ADD CONSTRAINT "pitch_draft_versions_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "pitch_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "investor_qa_sessions" ADD CONSTRAINT "investor_qa_sessions_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "pitch_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "investor_qa_sessions" ADD CONSTRAINT "investor_qa_sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "investor_qa_turns" ADD CONSTRAINT "investor_qa_turns_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "investor_qa_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

