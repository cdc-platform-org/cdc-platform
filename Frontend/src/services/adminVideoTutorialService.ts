// API client for the video tutorial agent page (/admin/video-tutorials).
// Backend: Backend/src/routes/admin/adminVideoTutorials.ts.
import apiClient from './apiClient';

export type TutorialLanguage = 'ka' | 'en';

export interface TutorialItemSummary { key: string; kind: 'tool' | 'product'; title: string; subtitle: string; hasKa: boolean; hasEn: boolean }
export interface TutorialItemFacts {
  key: string;
  kind: 'tool' | 'product';
  title: Record<TutorialLanguage, string>;
  description: Record<TutorialLanguage, string>;
  features: Record<TutorialLanguage, string[]>;
  pricing: Record<TutorialLanguage, string>;
}
export interface LanguageResult { mp4Url: string; srt: string; seconds: number; renderedAt: string }
export interface ItemRecord { title: string; ka?: LanguageResult; en?: LanguageResult; musicName?: string }
export interface TutorialJob {
  id: string;
  itemKey: string;
  title: string;
  languages: TutorialLanguage[];
  status: 'queued' | 'running' | 'done' | 'failed';
  current: { language: TutorialLanguage; done: number; total: number } | null;
  results: Partial<Record<TutorialLanguage, LanguageResult>>;
  errors: Partial<Record<TutorialLanguage, string>>;
  createdAt: string;
}

/** Same limits as the server (routes/admin/adminVideoTutorials.ts); checked here only to answer before uploading. */
export const MUSIC_LIMIT = { maxBytes: 20 * 1024 * 1024, extensions: ['mp3', 'wav', 'm4a', 'ogg'] } as const;

export function musicFileError(file: File): string | null {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (!(MUSIC_LIMIT.extensions as readonly string[]).includes(ext)) return 'მხარდაჭერილია მხოლოდ MP3, WAV, M4A ან OGG.';
  if (file.size === 0) return 'ფაილი ცარიელია.';
  if (file.size > MUSIC_LIMIT.maxBytes) return 'ფაილი 20 MB-ს აღემატება.';
  return null;
}

export async function searchItems(q: string): Promise<TutorialItemSummary[]> {
  const { data } = await apiClient.get<{ data: TutorialItemSummary[] }>('/admin/video-tutorials/items', { params: { q } });
  return data.data;
}

export async function getItem(key: string): Promise<{ item: TutorialItemFacts; record: ItemRecord | null; busy: boolean }> {
  const { data } = await apiClient.get(`/admin/video-tutorials/items/${encodeURIComponent(key)}`);
  return data.data;
}

export async function draftScripts(itemKey: string): Promise<{ ka: string; en: string; source: 'ai' | 'template' }> {
  const { data } = await apiClient.post('/admin/video-tutorials/draft', { itemKey }, { timeout: 90_000 });
  return data.data;
}

export async function startRender(params: {
  itemKey: string;
  scriptKa: string;
  scriptEn: string;
  languages: TutorialLanguage[];
  musicVolume: number;
  music: File | null;
  onProgress?: (percent: number) => void;
}): Promise<TutorialJob> {
  const form = new FormData();
  form.append('itemKey', params.itemKey);
  form.append('scriptKa', params.scriptKa);
  form.append('scriptEn', params.scriptEn);
  form.append('languages', params.languages.join(','));
  form.append('musicVolume', String(params.musicVolume));
  if (params.music) form.append('music', params.music);
  const { data } = await apiClient.post<{ data: { job: TutorialJob } }>('/admin/video-tutorials/render', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 5 * 60 * 1000,
    onUploadProgress: (e) => { if (params.onProgress && e.total) params.onProgress(Math.min(100, Math.round((e.loaded / e.total) * 100))); },
  });
  return data.data.job;
}

export async function getJob(id: string): Promise<TutorialJob> {
  const { data } = await apiClient.get<{ data: { job: TutorialJob } }>(`/admin/video-tutorials/jobs/${id}`);
  return data.data.job;
}
