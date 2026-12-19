/**
 * Aia RAG auto-ingestion - public entry point. Teaching material uploaded in other tools is copied into Aia's knowledge
 * base (services/knowledgeBase) as a PENDING, AI_ONLY document in <subject> / <course> folders, deduplicated by sha256.
 *   policy.ts   pure rules: allowed tools, cleaning (secrets, personal data), fingerprint, subject, rows
 *   quality.ts  pure usefulness filter: rosters, grade sheets, contact lists, number tables, broken text are dropped
 *   roster.ts   pure: finds register rows (names + marks) and removes them from a longer material
 *   folders.ts  the course folder under its subject folder
 *   ingest.ts   the writer, the background queue and removal
 *   sources.ts  the upload hooks (Course Mentor / trainer material, IAKO assistant knowledge)
 */
export { ingestIntoAiaRag, isAutoIngestOn, isStaffUploader, isTeacherIngestOn, queueAiaRagIngestion, removeAutoIngested, uploaderStatus } from './ingest';
export type { AiaRagMaterial, IngestOutcome, SkipReason, UploaderStatus } from './ingest';
export { assessUsefulness } from './quality';
export type { QualityIssue } from './quality';
export { iakoSourceKey, queueIakoKnowledgeSync, queueMentorDocumentSync } from './sources';
export { classifySubject, contentHash, SOURCE_TOOLS } from './policy';
export type { SourceTool, SubjectSlug } from './policy';
