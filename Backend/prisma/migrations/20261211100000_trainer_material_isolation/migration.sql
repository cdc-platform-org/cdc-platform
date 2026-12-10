-- AlterEnum
ALTER TYPE "KnowledgeVisibility" ADD VALUE 'AI_ONLY';

-- AlterTable
ALTER TABLE "cdc_knowledge_documents" ADD COLUMN     "originConsentId" TEXT,
ADD COLUMN     "originDocumentId" TEXT;

-- AlterTable
ALTER TABLE "mentor_source_documents" ADD COLUMN     "rightsAttestedAt" TIMESTAMP(3),
ADD COLUMN     "rightsTermsVersion" TEXT;

-- CreateTable
CREATE TABLE "course_toolkits" (
    "courseId" TEXT NOT NULL,
    "libraryId" TEXT,
    "tools" JSONB NOT NULL DEFAULT '{}',
    "configVersion" INTEGER NOT NULL DEFAULT 1,
    "lecturerGradeRequired" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "course_toolkits_pkey" PRIMARY KEY ("courseId")
);

-- CreateTable
CREATE TABLE "material_consents" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "termsVersion" TEXT NOT NULL,
    "textHash" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "material_consents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "course_toolkits_libraryId_key" ON "course_toolkits"("libraryId");

-- CreateIndex
CREATE INDEX "material_consents_documentId_revokedAt_idx" ON "material_consents"("documentId", "revokedAt");

-- CreateIndex
CREATE INDEX "material_consents_userId_idx" ON "material_consents"("userId");

-- CreateIndex
CREATE INDEX "cdc_knowledge_documents_originDocumentId_idx" ON "cdc_knowledge_documents"("originDocumentId");

-- AddForeignKey
ALTER TABLE "course_toolkits" ADD CONSTRAINT "course_toolkits_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_toolkits" ADD CONSTRAINT "course_toolkits_libraryId_fkey" FOREIGN KEY ("libraryId") REFERENCES "mentor_courses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

