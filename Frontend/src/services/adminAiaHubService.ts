// API client of Aia's knowledge hub (admin): tools, links and media Aia knows about.
// Backend: routes/admin/adminAiaHub.ts at /api/admin/knowledge/hub (SUPER_ADMIN / MANAGER). Documents use adminKnowledgeService.
import { at } from '../i18n/admin';
import apiClient from './apiClient';

export type HubCategory = 'tools' | 'links' | 'media';
export type MediaKind = 'video' | 'image';
/** VERIFIED: Aia uses it. PENDING: waits for a human check. TRASH: Aia ignores it; restorable; only here can it be deleted for good. */
export type KnowledgeStage = 'VERIFIED' | 'PENDING' | 'TRASH';

export interface HubEntry {
  id: string;
  category: HubCategory;
  title: string;
  url: string;
  description: string;
  topics: string;
  mediaKind: MediaKind | null;
  stage: KnowledgeStage;
  updatedAt: string;
}

export interface HubEntryInput {
  title: string;
  url: string;
  description: string;
  topics?: string;
  mediaKind?: MediaKind;
  stage?: KnowledgeStage;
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

export async function setHubEntryStage(id: string, stage: KnowledgeStage): Promise<void> {
  await apiClient.patch(`${BASE}/entry`, { stage }, { params: { id } });
}

/** Moves an entry to another category (its folder); answers the entry's new id. */
export async function moveHubEntry(id: string, category: HubCategory): Promise<string> {
  const { data } = await apiClient.post<{ data: { id: string } }>(`${BASE}/entry/move`, { category }, { params: { id } });
  return data.data.id;
}

/** Deletes for good - the server accepts it only for an entry in the trash. */
export async function deleteHubEntry(id: string): Promise<void> {
  await apiClient.delete(`${BASE}/entry`, { params: { id } });
}

/** The server's message for a rejected change (400 / 422), or null. */
// The media rules (Backend services/knowledgeBase/mediaPolicy.ts) answer with a code: shown in the admin's language.
const MEDIA_RULE_MESSAGES: Record<string, string> = {
  THIRD_PARTY_MEDIA: "Only CDC's own videos and photos can be added here (a site path or a file on CDC's storage).",
  THIRD_PARTY_VIDEO: 'A video of another site is never linked. Paste its transcript under Knowledge sources instead.',
};

export function hubErrorMessage(err: unknown): string | null {
  const data = (err as { response?: { data?: { message?: unknown; code?: unknown } } })?.response?.data;
  if (typeof data?.code === 'string' && MEDIA_RULE_MESSAGES[data.code]) return at(MEDIA_RULE_MESSAGES[data.code]);
  return typeof data?.message === 'string' ? data.message : null;
}
