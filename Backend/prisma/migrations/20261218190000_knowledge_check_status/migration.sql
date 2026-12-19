-- Knowledge base lifecycle, part 2 (services/knowledgeCurator/freshness.ts).
-- 1. lastCheckStatus: the HTTP answer of a document's source page at the last freshness check. A derived note goes to the trash as
--    "ბმული აღარ არის ხელმისაწვდომი (404)" only when the page answered 404 / 410 at two checks in a row, not after a timeout
--    followed by one 404.
ALTER TABLE "cdc_knowledge_documents" ADD COLUMN "lastCheckStatus" INTEGER;

-- 2. reviewedAt for the documents that existed before versioning: the folder staleness period counts from it, and without a value
--    it falls back to createdAt, which would age out a document an admin verified last week. The best known confirmation is
--    the last verification, else the last change.
UPDATE "cdc_knowledge_documents"
SET "reviewedAt" = COALESCE("verifiedAt", "updatedAt")
WHERE "reviewedAt" IS NULL AND "status" <> 'ARCHIVED';

-- Third-party media / video hub entries: 20261218170000 trashed the obvious ones in SQL; the exact policy (the platform's own CDN and
-- storage hosts come from the environment) is applied in code by knowledgeBase/hubEntries.ts trashDisallowedHubEntries, at server
-- start and at every freshness run.
