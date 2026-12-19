-- Knowledge base lifecycle (services/knowledgeBase/versioning.ts, knowledgeCurator/freshness.ts):
--  * versions of one document (canonicalKey + version), a fingerprint of its text (contentHash, sha256) so an identical re-upload
--    is skipped, why and when a document went to the trash (trashedReason, trashedAt, supersededById), the fingerprint of the
--    SOURCE page at the last check (originContentHash) and the last time the content was confirmed (reviewedAt);
--  * an optional staleness TTL per folder (stalenessDays).
-- Additive only; every existing row keeps working unchanged. Then three data steps, all idempotent.

ALTER TABLE "cdc_knowledge_documents"
  ADD COLUMN "canonicalKey" TEXT,
  ADD COLUMN "contentHash" TEXT,
  ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "supersededById" TEXT,
  ADD COLUMN "trashedReason" TEXT,
  ADD COLUMN "trashedAt" TIMESTAMP(3),
  ADD COLUMN "originContentHash" TEXT,
  ADD COLUMN "reviewedAt" TIMESTAMP(3);

ALTER TABLE "knowledge_folders" ADD COLUMN "stalenessDays" INTEGER;

CREATE INDEX "cdc_knowledge_documents_canonicalKey_idx" ON "cdc_knowledge_documents"("canonicalKey");
CREATE INDEX "cdc_knowledge_documents_contentHash_idx" ON "cdc_knowledge_documents"("contentHash");

-- 1. Fingerprint of every existing document: all rows of one sourceFilename joined by a blank line, every run of ASCII whitespace
--    made one space, outer spaces removed, sha256 as hex. Exactly what versioning.ts contentHashOf() computes.
WITH docs AS (
  SELECT "sourceFilename",
         encode(sha256(convert_to(btrim(regexp_replace(string_agg("content", E'\n\n' ORDER BY "chunkIndex"), '[ \t\n\r\f\v]+', ' ', 'g'), ' '), 'UTF8')), 'hex') AS hash
  FROM "cdc_knowledge_documents"
  GROUP BY "sourceFilename"
)
UPDATE "cdc_knowledge_documents" AS d
SET "contentHash" = docs.hash
FROM docs
WHERE d."sourceFilename" = docs."sourceFilename" AND d."contentHash" IS NULL;

-- 2. Identity across versions: a note the curator agent DERIVED from a page is that page ("url:" + the address without fragment and
--    trailing slash); everything else is its file name ("file:"), as the upload re-sync always treated it.
UPDATE "cdc_knowledge_documents"
SET "canonicalKey" = CASE
  WHEN "createdBy" = 'CURATOR_AGENT' AND "sourceUrl" IS NOT NULL AND "sourceFilename" NOT LIKE 'aia-hub/%'
    THEN 'url:' || regexp_replace(regexp_replace("sourceUrl", '#.*$', ''), '/+$', '')
  ELSE 'file:' || "sourceFilename"
END
WHERE "canonicalKey" IS NULL;

-- 3. The "Videos and photos" tab holds only CDC's own media, and no Aia link may point to a third-party video (owner rule
--    2026-12-18): such hub entries go to the trash with the reason (restorable only as PENDING; hubEntries.ts refuses to verify
--    them). First-party = a site path, *.cdc.org.ge, or the platform's own storage / CDN (Bunny, Azure Blob).
UPDATE "cdc_knowledge_documents"
SET "status" = 'ARCHIVED', "trashedReason" = 'მესამე მხარის ვიდეო ან ფოტო საიტზე არ ქვეყნდება', "trashedAt" = CURRENT_TIMESTAMP
WHERE "status" <> 'ARCHIVED'
  AND (
    ("sourceFilename" LIKE 'aia-hub/media/%'
      AND "sourceUrl" ~* '^https?://'
      AND "sourceUrl" !~* '^https://([a-z0-9-]+\.)*(cdc\.org\.ge|b-cdn\.net|blob\.core\.windows\.net)(:443)?(/|$)')
    OR ("sourceFilename" LIKE 'aia-hub/links/%'
      AND "sourceUrl" ~* '^https?://([a-z0-9-]+\.)*(youtube\.com|youtu\.be|youtube-nocookie\.com|vimeo\.com|tiktok\.com|dailymotion\.com|twitch\.tv|rutube\.ru|vk\.com|fb\.watch)(:\d+)?(/|$)')
  );

-- Trashed documents keep no retrieval chunks / vectors (lifecycle.ts trashDocument does the same from now on).
DELETE FROM "cdc_knowledge_chunks"
WHERE "documentId" IN (SELECT "id" FROM "cdc_knowledge_documents" WHERE "status" = 'ARCHIVED');
