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

export async function uploadKnowledgeSource(file: File): Promise<{ sourceFilename: string; totalChunks: number }> {
  const formData = new FormData();
  formData.append('file', file);
  const response = await apiClient.post<{ data: { sourceFilename: string; totalChunks: number } }>(
    '/admin/knowledge/upload',
    formData
  );
  return response.data.data;
}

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
