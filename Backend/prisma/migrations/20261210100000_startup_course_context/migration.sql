-- Additive, nullable only (no data change, safe to apply while the old code runs):
-- source metadata of the knowledge base, and the learner's pitch deck text.
ALTER TABLE "cdc_knowledge_documents" ADD COLUMN "sourceType" TEXT;
ALTER TABLE "cdc_knowledge_documents" ADD COLUMN "moduleSlug" TEXT;

ALTER TABLE "pitch_projects" ADD COLUMN "deckText" TEXT;
ALTER TABLE "pitch_projects" ADD COLUMN "deckFileName" TEXT;
ALTER TABLE "pitch_projects" ADD COLUMN "deckUpdatedAt" TIMESTAMP(3);
