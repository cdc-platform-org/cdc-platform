// API client of Aia's knowledge hub (admin): tools, links and media Aia knows about.
// Backend: routes/admin/adminAiaHub.ts at /api/admin/knowledge/hub (SUPER_ADMIN / MANAGER). Documents use adminKnowledgeService.
import apiClient from './apiClient';

export type HubCategory = 'tools' | 'links' | 'media';
export type MediaKind = 'video' | 'image';

export interface HubEntry {
  id: string;
  category: HubCategory;
  title: string;
  url: string;
  description: string;
  topics: string;
  mediaKind: MediaKind | null;
  enabled: boolean;
  updatedAt: string;
}

export interface HubEntryInput {
  title: string;
  url: string;
  description: string;
  topics?: string;
  mediaKind?: MediaKind;
  enabled?: boolean;
}

const BASE = '/admin/knowledge/hub';

export async function listHubEntries(category: HubCategory): Promise<HubEntry[]> {
  const { data } = await apiClient.get<{ data: HubEntry[] }>(BASE, { params: { category } });
  return data.data;
}

export async function createHubEntry(category: HubCategory, input: HubEntryInput): Promise<string> {
  const { data } = await apiClient.post<{ data: { id: string } }>(BASE, { category, ...input });
  return data.data.id;
}

export async function updateHubEntry(id: string, input: HubEntryInput): Promise<void> {
  await apiClient.put(`${BASE}/entry`, input, { params: { id } });
}

export async function setHubEntryEnabled(id: string, enabled: boolean): Promise<void> {
  await apiClient.patch(`${BASE}/entry`, { enabled }, { params: { id } });
}

export async function deleteHubEntry(id: string): Promise<void> {
  await apiClient.delete(`${BASE}/entry`, { params: { id } });
}

/** The server's message for a rejected change (400 / 422), or null. */
export function hubErrorMessage(err: unknown): string | null {
  const data = (err as { response?: { data?: { message?: unknown } } })?.response?.data;
  return typeof data?.message === 'string' ? data.message : null;
}
