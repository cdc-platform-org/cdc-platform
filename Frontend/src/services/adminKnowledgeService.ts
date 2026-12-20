import apiClient from './apiClient';

export interface KnowledgeSource {
  sourceFilename: string;
  totalChunks: number;
  totalChars: number;
  updatedAt: string;
}

export async function getKnowledgeSources(): Promise<KnowledgeSource[]> {
  const response = await apiClient.get<{ data: KnowledgeSource[] }>('/admin/knowledge/sources');
  return response.data.data;
}

// `folderId` and `visibility` are optional: a re-upload of an existing file keeps what that document already has.
/** Versioned on the server: the same text again is DUPLICATE (nothing changes), a new text is the next version (the old one to the trash). */
export interface UploadResult {
  sourceFilename: string;
  totalChunks: number;
  outcome?: 'CREATED' | 'NEW_VERSION' | 'DUPLICATE';
  version?: number;
}

export async function uploadKnowledgeSource(file: File, options: { folderId?: string; visibility?: KnowledgeVisibility } = {}): Promise<UploadResult> {
  const formData = new FormData();
  if (options.folderId) formData.append('folderId', options.folderId); // text fields BEFORE the file, as multer reads them in order
  if (options.visibility) formData.append('visibility', options.visibility);
  formData.append('file', file);
  const response = await apiClient.post<{ data: UploadResult }>(
    '/admin/knowledge/upload',
    formData
  );
  return response.data.data;
}

/** Deletes a document for good - the server accepts it only when the document is in the trash (ARCHIVED). */
export async function deleteKnowledgeSource(sourceFilename: string): Promise<void> {
  await apiClient.delete(`/admin/knowledge/sources/${encodeURIComponent(sourceFilename)}`);
}

// "Resources to add": topics Aia was asked to build a course on while the knowledge base held no material
// (Backend services/aiaKnowledge, routes/admin/adminKnowledge.ts).
export type KnowledgeGapStatus = 'OPEN' | 'ADDED' | 'DISMISSED';

export interface KnowledgeGap {
  id: string;
  topic: string;
  language: string;
  /** Module titles Aia planned for the latest request: a hint of what material to look for. */
  moduleHints: string[];
  requestCount: number;
  /** How many requests were really refused (only when AIA_REQUIRE_KNOWLEDGE is on). */
  blockedCount: number;
  status: KnowledgeGapStatus;
  lastSeenAt: string;
  note: string | null;
  /** The base covers the topic right now (checked live, open rows only). */
  coveredNow: boolean;
  passagesNow: number;
}

export interface KnowledgeGapList {
  items: KnowledgeGap[];
  openCount: number;
  /** Aia currently refuses such topics (true) or only records them (false). */
  blocking: boolean;
}

export async function getKnowledgeGaps(status: KnowledgeGapStatus | 'ALL' = 'OPEN'): Promise<KnowledgeGapList> {
  const response = await apiClient.get<{ data: KnowledgeGapList }>('/admin/knowledge/gaps', { params: { status } });
  return response.data.data;
}

export async function updateKnowledgeGap(id: string, status: KnowledgeGapStatus): Promise<void> {
  await apiClient.patch(`/admin/knowledge/gaps/${encodeURIComponent(id)}`, { status });
}

// ---------------------------------------------------------------------------------------------------------------
// The knowledge library: folders, documents with status / visibility, Publish + Reindex, the curator agent and the
// freshness check (Backend routes/admin/adminKnowledgeLibrary.ts). Only PUBLISHED + PUBLIC documents are ever shown
// to visitors, the homepage assistant or Aia; everything else is visible here only.
// ---------------------------------------------------------------------------------------------------------------
export type KnowledgeDocStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
export type KnowledgeVisibility = 'PUBLIC' | 'INTERNAL' | 'AI_ONLY';
export type KnowledgeResourceType = 'OFFICIAL_INSTALL' | 'OFFICIAL_DOCS' | 'TUTORIAL' | 'AI_TOOL' | 'MANUAL_UPLOAD';
export type KnowledgeLinkState = 'none' | 'unverified' | 'verified' | 'broken';

export interface KnowledgeFolder {
  id: string;
  slug: string;
  nameKa: string;
  nameEn: string;
  parentId: string | null;
  description: string | null;
  sortOrder: number;
  /** Documents not confirmed for this many days go to the trash as outdated; null = never. */
  stalenessDays: number | null;
  counts: { published: number; draft: number; archived: number; internal: number };
}

export interface KnowledgeDocument {
  sourceFilename: string;
  title: string;
  folderId: string | null;
  folderSlug: string | null;
  folderNameKa: string | null;
  status: KnowledgeDocStatus;
  visibility: KnowledgeVisibility;
  resourceType: KnowledgeResourceType;
  sourceUrl: string | null;
  sourceDomain: string | null;
  officialInstallUrl: string | null;
  toolKey: string | null;
  verifiedAt: string | null;
  freshnessCheckedAt: string | null;
  linkState: KnowledgeLinkState;
  createdBy: 'ADMIN' | 'CURATOR_AGENT';
  sourceGapId: string | null;
  rows: number;
  totalChars: number;
  preview: string;
  /** The full text of a single-part document within the editing limit; null otherwise. */
  content: string | null;
  editable: boolean;
  chunks: { total: number; embedded: number };
  updatedAt: string;
  /** Identity across versions ("url:..." / "topic:..." / "file:..."). */
  canonicalKey: string | null;
  version: number;
  /** The newer version that replaced this one (set when it went to the trash as superseded). */
  supersededBy: { sourceFilename: string; title: string; version: number } | null;
  /** Why it is in the trash (Georgian, shown as is), and since when. */
  trashedReason: string | null;
  trashedAt: string | null;
  /** The last link / freshness check (= freshnessCheckedAt). */
  lastCheckedAt: string | null;
  reviewedAt: string | null;
}

export interface KnowledgeDocumentFilter {
  folderId?: string;
  status?: KnowledgeDocStatus;
  visibility?: KnowledgeVisibility;
  type?: KnowledgeResourceType;
  q?: string;
}

export interface KnowledgeDocumentPatch {
  status?: KnowledgeDocStatus;
  visibility?: KnowledgeVisibility;
  folderId?: string;
  title?: string | null;
  resourceType?: KnowledgeResourceType;
  toolKey?: string | null;
  sourceUrl?: string | null;
  officialInstallUrl?: string | null;
  content?: string;
}

export interface CuratorStatus {
  aiConfigured: boolean;
  embeddingsConfigured: boolean;
  searchProvider: 'brave' | 'tavily' | null;
  registryEntries: number;
  maxPagesPerRun: number;
  runsLeftToday: number;
}

export interface CuratorRunResult {
  topic: string;
  created: Array<{ sourceFilename: string; title: string; folderSlug: string; resourceType: string; stage?: 'VERIFIED' | 'PENDING' }>;
  skipped: Array<{ source: string; reason: string }>;
  failed: Array<{ source: string; reason: string }>;
  pagesFetched: number;
  maxPages: number;
  usedSearch: boolean;
}

export interface FreshnessResult {
  checked: number;
  ok: number;
  broken: Array<{ sourceFilename: string; url: string; reason: string; status?: number | null }>;
  /** Documents the run moved to the trash (superseded versions, third-party media); broken / outdated ones are only queued now. */
  trashed?: string[];
  trashedDetails?: Array<{ sourceFilename: string; reason: string }>;
  /** New versions written because the source changed (they wait as PENDING). */
  updated?: Array<{ sourceFilename: string; version: number; stage: 'VERIFIED' | 'PENDING' }>;
  changedNotUpdated?: string[];
  notDue: number;
  /** The "problem materials" queue after the run (null when the hygiene step failed). */
  issues?: KnowledgeIssueSummary | null;
}

// RAG hygiene queue (Backend services/knowledgeBase/issues.ts, knowledgeCurator/hygiene.ts): the agent only queues, an admin decides.
export type KnowledgeIssueType = 'BROKEN_LINK' | 'OUTDATED' | 'DUPLICATE';

export interface KnowledgeIssueSummary {
  open: number;
  externalChecked: number;
  brokenLinks: number;
  outdated: number;
  duplicates: number;
}

export interface KnowledgeIssue {
  id: string;
  sourceFilename: string;
  title: string;
  folderId: string | null;
  /** "Parent / Child" folder names, the reserved aia-tools / aia-links / aia-media included. */
  folderPath: string | null;
  issueType: KnowledgeIssueType;
  reason: string;
  docStatus: 'PUBLISHED' | 'DRAFT';
  detail: unknown;
  checkedAt: string;
  firstSeenAt: string;
}

export type VersionOutcomeKind = 'CREATED' | 'NEW_VERSION' | 'DUPLICATE';

export interface BulkImportItem {
  title: string;
  folderId?: string;
  folderSlug?: string;
  content?: string;
  originUrl?: string;
  topic?: string;
  resourceType?: KnowledgeResourceType;
  stage?: 'VERIFIED' | 'PENDING';
}

export interface BulkImportResult {
  results: Array<{ index: number; title: string; outcome: VersionOutcomeKind | 'FAILED'; sourceFilename?: string; version?: number; stage?: 'VERIFIED' | 'PENDING'; reason?: string }>;
  created: number;
  duplicates: number;
  failed: number;
}

export interface DiscoveryResult {
  folder: { id: string; slug: string; nameKa: string };
  created: Array<{ sourceFilename: string; title: string; source: string; stage: 'PENDING' }>;
  skipped: Array<{ source: string; reason: string }>;
  failed: Array<{ source: string; reason: string }>;
  pagesFetched: number;
  maxPages: number;
}

export interface DistillResult {
  outcome: VersionOutcomeKind;
  sourceFilename: string;
  version: number;
  title: string;
  trashed: string[];
}

export interface ReindexResult {
  chunkedDocuments: number;
  embedded: number;
  remaining: number;
  configured: boolean;
  failed: boolean;
}

const KNOWLEDGE = '/admin/knowledge';

export async function getKnowledgeFolders(): Promise<KnowledgeFolder[]> {
  return (await apiClient.get<{ data: KnowledgeFolder[] }>(`${KNOWLEDGE}/folders`)).data.data;
}

export async function createKnowledgeFolder(input: { nameKa: string; nameEn?: string; parentId?: string | null }): Promise<KnowledgeFolder> {
  return (await apiClient.post<{ data: KnowledgeFolder }>(`${KNOWLEDGE}/folders`, input)).data.data;
}

export async function updateKnowledgeFolder(id: string, patch: { nameKa?: string; nameEn?: string; description?: string | null; stalenessDays?: number | null }): Promise<void> {
  await apiClient.patch(`${KNOWLEDGE}/folders/${encodeURIComponent(id)}`, patch);
}

export async function getKnowledgeDocuments(filter: KnowledgeDocumentFilter = {}): Promise<KnowledgeDocument[]> {
  return (await apiClient.get<{ data: KnowledgeDocument[] }>(`${KNOWLEDGE}/documents`, { params: filter })).data.data;
}

export async function updateKnowledgeDocument(sourceFilename: string, patch: KnowledgeDocumentPatch): Promise<{ status: KnowledgeDocStatus; visibility: KnowledgeVisibility; indexing: { chunks: number; embedding: 'done' | 'pending' | 'unavailable' } | null }> {
  return (await apiClient.patch<{ data: { status: KnowledgeDocStatus; visibility: KnowledgeVisibility; indexing: { chunks: number; embedding: 'done' | 'pending' | 'unavailable' } | null } }>(`${KNOWLEDGE}/documents`, { sourceFilename, ...patch })).data.data;
}

export async function reindexKnowledge(): Promise<ReindexResult> {
  return (await apiClient.post<{ data: ReindexResult }>(`${KNOWLEDGE}/reindex`, {})).data.data;
}

export async function getCuratorStatus(): Promise<CuratorStatus> {
  return (await apiClient.get<{ data: CuratorStatus }>(`${KNOWLEDGE}/curator/status`)).data.data;
}

// The curator reads official pages and writes DRAFTS only - nothing is published without an admin.
export type CuratorMaterialType = 'TEXT' | 'DOCS' | 'PHOTO' | 'VIDEO';

export async function runKnowledgeCurator(target: { gapId: string } | { topic: string; materialType?: CuratorMaterialType; folderId?: string }): Promise<CuratorRunResult> {
  return (await apiClient.post<{ data: CuratorRunResult }>(`${KNOWLEDGE}/curator/run`, target, { timeout: 120_000 })).data.data;
}

export async function checkKnowledgeFreshness(force = true): Promise<FreshnessResult> {
  return (await apiClient.post<{ data: FreshnessResult }>(`${KNOWLEDGE}/curator/freshness`, { force }, { timeout: 120_000 })).data.data;
}

export async function getKnowledgeIssues(): Promise<{ total: number; items: KnowledgeIssue[] }> {
  return (await apiClient.get<{ data: { total: number; items: KnowledgeIssue[] } }>(`${KNOWLEDGE}/issues`)).data.data;
}

/** Moves the chosen problems' documents to the trash; the server drops their vectors at once. */
export async function trashKnowledgeIssues(ids: string[]): Promise<{ trashed: Array<{ sourceFilename: string; title: string | null }>; skipped: string[] }> {
  return (await apiClient.post<{ data: { trashed: Array<{ sourceFilename: string; title: string | null }>; skipped: string[] } }>(`${KNOWLEDGE}/issues/trash`, { ids }, { timeout: 60_000 })).data.data;
}

export async function ignoreKnowledgeIssue(id: string): Promise<void> {
  await apiClient.post(`${KNOWLEDGE}/issues/${encodeURIComponent(id)}/ignore`, {});
}

// Ingestion (Backend routes/admin/adminKnowledgeIngestion.ts): a page fetch + model call can take a while, hence the long timeouts.
export async function bulkImportKnowledge(items: BulkImportItem[]): Promise<BulkImportResult> {
  return (await apiClient.post<{ data: BulkImportResult }>(`${KNOWLEDGE}/bulk-import`, { items }, { timeout: 150_000 })).data.data;
}

export async function discoverKnowledgeForFolder(folderId: string): Promise<DiscoveryResult> {
  return (await apiClient.post<{ data: DiscoveryResult }>(`${KNOWLEDGE}/discover`, { folderId }, { timeout: 150_000 })).data.data;
}

export async function distillKnowledgeText(input: { title: string; text: string; kind: 'transcript' | 'diagram'; folderId: string; originUrl?: string }): Promise<DistillResult> {
  return (await apiClient.post<{ data: DistillResult }>(`${KNOWLEDGE}/distill`, input, { timeout: 120_000 })).data.data;
}
