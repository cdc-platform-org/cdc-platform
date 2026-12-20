/**
 * Knowledge base - public entry point of the library behind "admin -> bot knowledge".
 *
 * What it is: cdc_knowledge_documents (uploaded and curator-drafted documents) organised in folders, with a status
 * (DRAFT / PUBLISHED / ARCHIVED) and a visibility (PUBLIC / INTERNAL), cut into chunks with Azure OpenAI embeddings and
 * searched by keywords + vectors. ONLY PUBLISHED + PUBLIC documents reach students, the homepage assistant and Aia.
 * Retrieval is "contextual" (design notes and the pgvector path: docs/AIA_RAG_RETRIEVAL.md).
 *   textTerms.ts       words, stems, topics (pure)
 *   chunking.ts        document row -> retrieval chunks (pure)
 *   chunkContext.ts    the title + folder context a chunk is embedded and keyword-matched with (pure)
 *   knowledgeIndex.ts  the cached in-memory index of the public chunks + verified install links
 *   hybridSearch.ts    contextual BM25 + vector ranking, folder filter, keyword-only fallback
 *   embeddingIndex.ts  chunk rows and embeddings, reindex
 *   folders.ts         the folder tree
 *   documents.ts       list / create / edit / publish / delete a document
 *   hubEntries.ts      Aia hub entries: tools, links, media (one row each in reserved folders)
 *   lifecycle.ts       VERIFIED / PENDING / TRASH and who may move a document (hard delete: admin, from the trash only); trash with a reason
 *   canonical.ts       a document's identity across versions (canonicalKey), its content fingerprint (sha256), Georgian trash reasons
 *   versioning.ts      write a new version: identical text = no-op, new text = new version, the old one to the trash
 *   mediaPolicy.ts     media tab = CDC's own media only; no third-party video address anywhere
 *   issues.ts          the RAG hygiene queue (broken / outdated / duplicate): list, trash the chosen ones, ignore
 * Callers: routes/admin/adminKnowledge.ts + adminKnowledgeLibrary.ts, services/aiaKnowledge (coverage + grounding),
 * services/knowledgeCurator (drafts).
 */
export { clearKnowledgeIndex, getKnowledgeIndex, officialInstallUrlFor, peekKnowledgeIndex } from './knowledgeIndex';
export type { IndexEntry, KnowledgeIndex } from './knowledgeIndex';
export { searchKnowledge, rankEntries, cosine, idf, queryWeights, CONTEXT_WEIGHT, VECTOR_COVER_THRESHOLD } from './hybridSearch';
export type { SearchHit, SearchOptions, SearchResult } from './hybridSearch';
export { embedPendingChunks, indexDocument, rebuildChunks, reindexPublished, EMBED_BATCH_LIMIT } from './embeddingIndex';
export { createFolder, listFolders, updateFolder, folderIdBySlug, DEFAULT_FOLDER_SLUG } from './folders';
export type { FolderNode } from './folders';
export { cleanChunks, createDocumentRows, deleteDocument, documentRowsData, listDocuments, updateDocument, linkStateOf, MAX_EDITABLE_CHARS } from './documents';
export type { DocumentFilter, DocumentPatch, DocumentView, LinkState, NewDocument } from './documents';
export { KnowledgeLibraryError } from './errors';
export { splitIntoChunks } from './chunking';
export { CONTEXT_VERSION, chunkContext, contextWords, embeddingTag } from './chunkContext';
export { HUB_CATEGORIES, createHubEntry, deleteHubEntry, listHubEntries, moveHubEntry, parseHubContent, renderHubContent, setHubEntryStage, trashDisallowedHubEntries, updateHubEntry } from './hubEntries';
export type { HubCategory, HubEntry, HubEntryInput, MediaKind } from './hubEntries';
export { KNOWLEDGE_STAGE, isAgentAutonomyOn, purgeDocument, retireOlderVersions, stageOf, statusOfStage, trashDocument } from './lifecycle';
export type { KnowledgeStage } from './lifecycle';
export { TRASH_REASON, canonicalKeyFor, contentHashOf, isTextSourceUrl, normalizeForHash, sha256Hex, topicSlug, versionedName } from './canonical';
export { writeVersionedDocument } from './versioning';
export { ISSUE_TYPE_LABEL, ignoreIssue, listIssues, trashIssues } from './issues';
export type { IssueView } from './issues';
export type { VersionOutcome, VersionedDocument } from './versioning';
export { assertHubUrlAllowed, isSitePath, firstPartyMediaHosts, isFirstPartyMediaUrl, isThirdPartyVideoUrl, mentionsVideoPlatform } from './mediaPolicy';
