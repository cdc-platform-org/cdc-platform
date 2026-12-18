/**
 * Aia RAG auto-ingestion - public entry point. Teaching material uploaded in other tools is copied into Aia's knowledge
 * base (services/knowledgeBase) as a PENDING, AI_ONLY document in <subject> / <course> folders, deduplicated by sha256.
 *   policy.ts   pure rules: allowed tools, cleaning (secrets, personal data), fingerprint, subject, rows
 *   folders.ts  the course folder under its subject folder
 *   ingest.ts   the writer, the background queue and removal
 *   sources.ts  the upload hooks (Course Mentor / trainer material, IAKO assistant knowledge)
 */
export { ingestIntoAiaRag, isAutoIngestOn, isStaffUploader, queueAiaRagIngestion, removeAutoIngested } from './ingest';
export type { AiaRagMaterial, IngestOutcome, SkipReason } from './ingest';
export { iakoSourceKey, queueIakoKnowledgeSync, queueMentorDocumentSync } from './sources';
export { classifySubject, contentHash, SOURCE_TOOLS } from './policy';
export type { SourceTool, SubjectSlug } from './policy';
