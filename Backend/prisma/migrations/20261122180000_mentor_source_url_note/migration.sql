-- mentor_source_documents.sourceUrl / note were added by editing the already-applied
-- 20261119140000_course_mentor_agent migration (restored to its applied form), so
-- databases that ran it first never got them. Additive and idempotent.
ALTER TABLE "mentor_source_documents" ADD COLUMN IF NOT EXISTS "sourceUrl" TEXT;
ALTER TABLE "mentor_source_documents" ADD COLUMN IF NOT EXISTS "note" TEXT;
