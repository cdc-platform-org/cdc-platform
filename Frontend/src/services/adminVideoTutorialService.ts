// API client for the video tutorial agent page (/admin/video-tutorials).
// Backend: Backend/src/routes/admin/adminVideoTutorials.ts.
import apiClient from './apiClient';

export type TutorialLanguage = 'ka' | 'en' | 'de' | 'es' | 'fr' | 'uk' | 'tr' | 'hy' | 'az';
export interface LanguageInfo { code: TutorialLanguage; english: string; native: string }

/** Used until /languages answers (and if it fails): the nine site locales, same list as next-i18next.config.js. */
export const FALLBACK_LANGUAGES: LanguageInfo[] = [
  { code: 'ka', english: 'Georgian', native: 'ქართული' }, { code: 'en', english: 'English', native: 'English' },
  { code: 'de', english: 'German', native: 'Deutsch' }, { code: 'es', english: 'Spanish', native: 'Español' },
  { code: 'fr', english: 'French', native: 'Français' }, { code: 'uk', english: 'Ukrainian', native: 'Українська' },
  { code: 'tr', english: 'Turkish', native: 'Türkçe' }, { code: 'hy', english: 'Armenian', native: 'Հայերեն' },
  { code: 'az', english: 'Azerbaijani', native: 'Azərbaycanca' },
];

export type SlideKind = 'title' | 'bullets' | 'steps' | 'callout';
export interface TutorialSlide { kind: SlideKind; title: string; bullets: string[]; narration: string }
export interface TutorialCheckpoint {
  afterSlide: number;
  timestampSec?: number;
  question: string;
  options: string[];
  correctIndex: number;
  praiseText: string;
  explanationText: string;
}
export interface TutorialPlan { slides: TutorialSlide[]; checkpoints: TutorialCheckpoint[] }

export interface TutorialItemSummary { key: string; kind: 'tool' | 'product' | 'custom'; title: string; subtitle: string; languages: TutorialLanguage[] }
export interface TutorialItemFacts {
  key: string;
  kind: 'tool' | 'product' | 'custom';
  title: Record<'ka' | 'en', string>;
  description: Record<'ka' | 'en', string>;
  features: Record<'ka' | 'en', string[]>;
  pricing: Record<'ka' | 'en', string>;
}
/** Which engine and voice really spoke a video: mirrors Backend services/learning/lessonNarration.ts VoiceReport (Georgian = 'gemini'). */
export interface VoiceReport { engine: 'gemini' | 'azure' | 'edge'; voice: string; fallbackVoice: boolean }
export interface LanguageResult { source?: 'screen-recording'; voice?: VoiceReport; mp4Url: string; coverUrl?: string; srt: string; seconds: number; renderedAt: string; plan?: TutorialPlan; slideTimings?: { start: number; end: number }[]; music?: { url: string; volume: number } }
export type ItemRecord = { title: string; musicName?: string } & Partial<Record<TutorialLanguage, LanguageResult>>;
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

/** A custom walkthrough: a general platform guide that is neither an AI tool nor a product. */
export async function createCustomItem(input: { titleKa: string; titleEn: string; descriptionKa: string; descriptionEn: string }): Promise<TutorialItemSummary> {
  const { data } = await apiClient.post<{ data: TutorialItemSummary }>('/admin/video-tutorials/custom', input);
  return { ...data.data, languages: [] };
}

export type VoiceEngineState = 'gemini' | 'azure' | 'edge' | 'blocked';
/**
 * What speaks each language on the next render. Georgian is always Gemini TTS (`gemini`: model + voice; 'blocked' without its key, never Azure);
 * `engine` is the state of the other languages (Azure Neural 48 kHz, the free Edge fallback, or blocked).
 */
export interface VoiceStatus {
  azureConfigured: boolean;
  engine: 'azure' | 'edge' | 'blocked';
  engines?: Partial<Record<TutorialLanguage, VoiceEngineState>>;
  /** Absent on a backend older than the Gemini-only rule. */
  gemini?: { configured: boolean; model: string; voice: string; languages: string[] };
  format: string;
  voices: { code: TutorialLanguage; voice: string; fallbackVoice: string | null }[];
}

/** What speaks each language (Gemini TTS for Georgian, Azure Neural for the rest); null when the check itself failed (no warning is shown then). */
export async function getVoiceStatus(): Promise<VoiceStatus | null> {
  try {
    const { data } = await apiClient.get<{ data: VoiceStatus }>('/admin/video-tutorials/voice-status');
    return data.data;
  } catch {
    return null;
  }
}

export async function getItem(key: string): Promise<{ item: TutorialItemFacts; record: ItemRecord | null; busy: boolean }> {
  const { data } = await apiClient.get(`/admin/video-tutorials/items/${encodeURIComponent(key)}`);
  return data.data;
}

export async function getLanguages(): Promise<LanguageInfo[]> {
  try {
    const { data } = await apiClient.get<{ data: LanguageInfo[] }>('/admin/video-tutorials/languages');
    return data.data.length ? data.data : FALLBACK_LANGUAGES;
  } catch {
    return FALLBACK_LANGUAGES;
  }
}

/** A plan in `language`: generated from the item, or translated from `basePlan` when one is given. */
export async function draftPlan(itemKey: string, language: TutorialLanguage, basePlan?: TutorialPlan): Promise<{ plan: TutorialPlan; source: 'ai' | 'template' }> {
  const { data } = await apiClient.post('/admin/video-tutorials/draft', { itemKey, language, basePlan }, { timeout: 120_000 });
  return data.data;
}

export async function startRender(params: {
  itemKey: string;
  plans: Partial<Record<TutorialLanguage, TutorialPlan>>;
  musicVolume: number;
  music: File | null;
  onProgress?: (percent: number) => void;
}): Promise<TutorialJob> {
  const form = new FormData();
  form.append('itemKey', params.itemKey);
  form.append('plans', JSON.stringify(params.plans));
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

/** Publishes a screen recording made with scripts/tutorial-agent (MP4 + optional .srt and cover) as the item's video in one language. */
export async function uploadRecording(params: { itemKey: string; language: TutorialLanguage; video: File; srt?: File | null; cover?: File | null; onProgress?: (percent: number) => void }): Promise<ItemRecord> {
  const form = new FormData();
  form.append('language', params.language);
  form.append('video', params.video);
  if (params.srt) form.append('srt', params.srt);
  if (params.cover) form.append('cover', params.cover);
  const { data } = await apiClient.post<{ data: { record: ItemRecord } }>(`/admin/video-tutorials/items/${encodeURIComponent(params.itemKey)}/recording`, form, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 10 * 60 * 1000,
    onUploadProgress: (e) => { if (params.onProgress && e.total) params.onProgress(Math.min(100, Math.round((e.loaded / e.total) * 100))); },
  });
  return data.data.record;
}

/** The site-wide background music: played under every tutorial without its own music (screen recordings included). */
export interface DefaultMusic { url: string; volume: number; name: string; enabled: boolean }

export async function getDefaultMusic(): Promise<DefaultMusic | null> {
  const { data } = await apiClient.get<{ data: { music: DefaultMusic | null } }>('/admin/video-tutorials/default-music');
  return data.data.music;
}

/** Replaces the file (when given) and/or changes volume (0-100) and on/off. */
export async function saveDefaultMusic(params: { file: File | null; volume: number; enabled: boolean; onProgress?: (percent: number) => void }): Promise<DefaultMusic> {
  const form = new FormData();
  form.append('volume', String(params.volume));
  form.append('enabled', String(params.enabled));
  if (params.file) form.append('music', params.file);
  const { data } = await apiClient.put<{ data: { music: DefaultMusic } }>('/admin/video-tutorials/default-music', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 5 * 60 * 1000,
    onUploadProgress: (e) => { if (params.onProgress && e.total) params.onProgress(Math.min(100, Math.round((e.loaded / e.total) * 100))); },
  });
  return data.data.music;
}
