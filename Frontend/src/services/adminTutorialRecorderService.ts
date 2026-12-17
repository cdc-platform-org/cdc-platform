// API client of the "record with the agent" panel (/admin/tutorials): the tutorial recorder job records the live site and the admin
// reviews and publishes each language. Backend: Backend/src/routes/admin/adminTutorialRecorder.ts.
import apiClient from './apiClient';
import type { LanguageResult, TutorialLanguage } from './adminVideoTutorialService';

export interface AgentStoryboard { slug: string; name: string; toolSlug?: string }
export type RecorderStatus = 'queued' | 'recording' | 'review' | 'failed' | 'closed';
export interface RecorderJob {
  id: string;
  itemKey: string;
  storyboard: string;
  languages: TutorialLanguage[];
  status: RecorderStatus;
  createdAt: string;
  launch?: 'started' | 'not-configured' | 'failed';
  finishedAt?: string;
  error?: string;
  results: Partial<Record<TutorialLanguage, LanguageResult & { publishedAt?: string }>>;
}

const BASE = '/admin/video-tutorials/recorder';

export async function getStoryboards(): Promise<{ storyboards: AgentStoryboard[]; configured: boolean }> {
  const { data } = await apiClient.get<{ data: { storyboards: AgentStoryboard[]; configured: boolean } }>(`${BASE}/storyboards`);
  return data.data;
}

export async function listRecordings(itemKey: string): Promise<RecorderJob[]> {
  const { data } = await apiClient.get<{ data: { jobs: RecorderJob[] } }>(`${BASE}/jobs`, { params: { itemKey } });
  return data.data.jobs;
}

export async function requestRecording(params: { itemKey: string; storyboard: string; languages: TutorialLanguage[] }): Promise<RecorderJob> {
  const { data } = await apiClient.post<{ data: { job: RecorderJob } }>(`${BASE}/jobs`, params);
  return data.data.job;
}

/** A waiting request whose Azure start failed or was missed: ask the job to start again. */
export async function relaunchRecording(id: string): Promise<{ launch: RecorderJob['launch']; jobs: RecorderJob[] }> {
  const { data } = await apiClient.post<{ data: { launch: RecorderJob['launch']; jobs: RecorderJob[] } }>(`${BASE}/jobs/${encodeURIComponent(id)}/launch`, {});
  return data.data;
}

export async function publishRecording(id: string, language: TutorialLanguage): Promise<RecorderJob[]> {
  const { data } = await apiClient.post<{ data: { jobs: RecorderJob[] } }>(`${BASE}/jobs/${encodeURIComponent(id)}/publish`, { language });
  return data.data.jobs;
}

export async function closeRecording(id: string): Promise<RecorderJob[]> {
  const { data } = await apiClient.post<{ data: { jobs: RecorderJob[] } }>(`${BASE}/jobs/${encodeURIComponent(id)}/close`, {});
  return data.data.jobs;
}
