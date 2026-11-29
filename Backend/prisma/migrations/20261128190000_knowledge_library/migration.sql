-- Knowledge library for the platform knowledge base (admin -> bot knowledge): folders, document status /
-- visibility / source fields on cdc_knowledge_documents, and retrieval chunks with embeddings.
-- Additive only: 4 new enums, 2 new tables, new columns WITH defaults on cdc_knowledge_documents (every existing
-- row becomes PUBLISHED + PUBLIC + MANUAL_UPLOAD + ADMIN, i.e. exactly what it was), nothing is dropped or
-- rewritten except that existing rows are put into the "uncategorized" folder (UPDATE ... WHERE folderId IS NULL).
-- No pgvector: embeddings are DOUBLE PRECISION[] like course_mentor's source chunks.

-- CreateEnum
CREATE TYPE "KnowledgeDocStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "KnowledgeVisibility" AS ENUM ('PUBLIC', 'INTERNAL');

-- CreateEnum
CREATE TYPE "KnowledgeResourceType" AS ENUM ('OFFICIAL_INSTALL', 'OFFICIAL_DOCS', 'TUTORIAL', 'AI_TOOL', 'MANUAL_UPLOAD');

-- CreateEnum
CREATE TYPE "KnowledgeCreator" AS ENUM ('ADMIN', 'CURATOR_AGENT');

-- CreateTable
CREATE TABLE "knowledge_folders" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "nameKa" TEXT NOT NULL,
    "nameEn" TEXT NOT NULL,
    "parentId" TEXT,
    "description" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "knowledge_folders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "knowledge_folders_slug_key" ON "knowledge_folders"("slug");

-- CreateIndex
CREATE INDEX "knowledge_folders_parentId_idx" ON "knowledge_folders"("parentId");

-- AddForeignKey
ALTER TABLE "knowledge_folders" ADD CONSTRAINT "knowledge_folders_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "knowledge_folders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Standard categories (fixed ids so the migration is repeatable on every database).
INSERT INTO "knowledge_folders" ("id", "slug", "nameKa", "nameEn", "description", "sortOrder", "updatedAt") VALUES
  ('5d1f3a0e-6b6a-4c53-9a47-0a1b2c3d4e01', 'design-graphics', 'დიზაინი და გრაფიკა', 'Design & Graphics', 'Photoshop, Illustrator, Figma, Canva, GIMP, Inkscape და გრაფიკული დიზაინის საფუძვლები.', 10, CURRENT_TIMESTAMP),
  ('5d1f3a0e-6b6a-4c53-9a47-0a1b2c3d4e02', 'programming-web', 'პროგრამირება და ვებ-დეველოპმენტი', 'Programming & Web Development', 'VS Code, Git, Node.js, Python, HTML/CSS/JavaScript და ვებ-განვითარების მასალა.', 20, CURRENT_TIMESTAMP),
  ('5d1f3a0e-6b6a-4c53-9a47-0a1b2c3d4e03', 'video-audio-3d', 'ვიდეო, აუდიო და 3D', 'Video, Audio & 3D', 'DaVinci Resolve, OBS, Blender და მონტაჟის, ხმისა და 3D მოდელირების მასალა.', 30, CURRENT_TIMESTAMP),
  ('5d1f3a0e-6b6a-4c53-9a47-0a1b2c3d4e04', 'ai-tools', 'AI ინსტრუმენტები და ავტომატიზაცია', 'AI Tools & Automation', 'AI ასისტენტები, პრომპტინგი, ავტომატიზაცია და AI ინსტრუმენტების ოფიციალური დოკუმენტაცია.', 40, CURRENT_TIMESTAMP),
  ('5d1f3a0e-6b6a-4c53-9a47-0a1b2c3d4e05', 'business-office', 'ბიზნესი, მარკეტინგი და საოფისე', 'Business, Marketing & Office', 'ბიზნესი, მარკეტინგი, საოფისე პროგრამები და პროდუქტიულობა.', 50, CURRENT_TIMESTAMP),
  ('5d1f3a0e-6b6a-4c53-9a47-0a1b2c3d4e06', 'uncategorized', 'ზოგადი / დაუხარისხებელი', 'General / Uncategorized', 'არსებული და ჯერ დაუხარისხებელი ჩანაწერები.', 900, CURRENT_TIMESTAMP)
ON CONFLICT ("slug") DO NOTHING;

-- AlterTable: every existing row keeps behaving as before (PUBLISHED, PUBLIC, an admin upload).
ALTER TABLE "cdc_knowledge_documents"
  ADD COLUMN "folderId" TEXT,
  ADD COLUMN "status" "KnowledgeDocStatus" NOT NULL DEFAULT 'PUBLISHED',
  ADD COLUMN "visibility" "KnowledgeVisibility" NOT NULL DEFAULT 'PUBLIC',
  ADD COLUMN "resourceType" "KnowledgeResourceType" NOT NULL DEFAULT 'MANUAL_UPLOAD',
  ADD COLUMN "title" TEXT,
  ADD COLUMN "toolKey" TEXT,
  ADD COLUMN "sourceUrl" TEXT,
  ADD COLUMN "officialInstallUrl" TEXT,
  ADD COLUMN "sourceDomain" TEXT,
  ADD COLUMN "verifiedAt" TIMESTAMP(3),
  ADD COLUMN "freshnessCheckedAt" TIMESTAMP(3),
  ADD COLUMN "createdBy" "KnowledgeCreator" NOT NULL DEFAULT 'ADMIN',
  ADD COLUMN "sourceGapId" TEXT;

-- Existing documents go to the "uncategorized" folder.
UPDATE "cdc_knowledge_documents"
   SET "folderId" = (SELECT "id" FROM "knowledge_folders" WHERE "slug" = 'uncategorized')
 WHERE "folderId" IS NULL;

-- CreateIndex
CREATE INDEX "cdc_knowledge_documents_status_visibility_idx" ON "cdc_knowledge_documents"("status", "visibility");

-- CreateIndex
CREATE INDEX "cdc_knowledge_documents_folderId_idx" ON "cdc_knowledge_documents"("folderId");

-- CreateIndex
CREATE INDEX "cdc_knowledge_documents_sourceGapId_idx" ON "cdc_knowledge_documents"("sourceGapId");

-- AddForeignKey
ALTER TABLE "cdc_knowledge_documents" ADD CONSTRAINT "cdc_knowledge_documents_folderId_fkey" FOREIGN KEY ("folderId") REFERENCES "knowledge_folders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cdc_knowledge_documents" ADD CONSTRAINT "cdc_knowledge_documents_sourceGapId_fkey" FOREIGN KEY ("sourceGapId") REFERENCES "aia_knowledge_gaps"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateTable
CREATE TABLE "cdc_knowledge_chunks" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "chunkIndex" INTEGER NOT NULL,
    "content" TEXT NOT NULL,
    "embedding" DOUBLE PRECISION[],
    "embeddingModel" TEXT,
    "tokenCount" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cdc_knowledge_chunks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "cdc_knowledge_chunks_documentId_chunkIndex_key" ON "cdc_knowledge_chunks"("documentId", "chunkIndex");

-- CreateIndex
CREATE INDEX "cdc_knowledge_chunks_documentId_idx" ON "cdc_knowledge_chunks"("documentId");

-- AddForeignKey
ALTER TABLE "cdc_knowledge_chunks" ADD CONSTRAINT "cdc_knowledge_chunks_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "cdc_knowledge_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;
