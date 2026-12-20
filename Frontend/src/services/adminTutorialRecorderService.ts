// API client of the "record with the agent" panel (/admin/tutorials), in two stages: (1) the script of each language is prepared,
// edited and saved (no recording, no voice); (2) the tutorial recorder job records the live site with exactly the saved script, and
// the admin reviews and publishes each language. Backend: Backend/src/routes/admin/adminTutorialRecorder.ts.
import apiClient from './apiClient';
import type { LanguageResult, TutorialLanguage } from './adminVideoTutorialService';

export interface AgentStoryboard { slug: string; name: string; toolSlug?: string }

/** One thing the recorder does on the page; same shapes as Backend/src/schemas/agentScriptSchemas.ts. */
export type AgentAction =
  | { type: 'navigate'; url: string }
  | { type: 'click' | 'highlight' | 'hover'; selector: string; sideEffect?: boolean }
  | { type: 'fill'; selector: string; value: string; sideEffect?: boolean }
  | { type: 'wait'; ms: number }
  | { type: 'signIn' }
  | { type: 'scroll'; selector?: string; by?: number; ms?: number };
export type AgentActionType = AgentAction['type'];
export interface AgentStep { narration: string; actions: AgentAction[] }
export interface SavedAgentScript { storyboard: string; language: TutorialLanguage; steps: AgentStep[]; savedAt: string }
/** 'tool-config' = the curated text of the walkthrough, 'ai' = adapted by the model (read it first), 'manual' = empty narration. */
export type ScriptOrigin = 'tool-config' | 'ai' | 'manual';
/** reference: the English line of each step, a guide while typing the text by hand. */
export interface ScriptDraft { steps: AgentStep[]; origin: ScriptOrigin; uiLocale: string; reference: string[] }
export type RecorderStatus = 'queued' | 'recording' | 'review' | 'failed' | 'closed';
export interface RecorderJob {
  id: string;
  itemKey: string;
  storyboard: string;
  languages: TutorialLanguage[];
  /** The approved script copied into the job (absent on jobs made before scripts existed). */
  scripts?: Partial<Record<TutorialLanguage, AgentStep[]>>;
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

// ---- Stage 1: the script (never records or voices) ----

export async function getScripts(storyboard: string): Promise<SavedAgentScript[]> {
  const { data } = await apiClient.get<{ data: { scripts: SavedAgentScript[] } }>(`${BASE}/scripts`, { params: { storyboard } });
  return data.data.scripts;
}

/** An unsaved starting draft: the walkthrough's own text, or (mode 'default', a language without written text) a model draft. */
export async function prepareScript(params: { storyboard: string; language: TutorialLanguage; mode: 'default' | 'manual' }): Promise<ScriptDraft> {
  const { data } = await apiClient.post<{ data: { draft: ScriptDraft } }>(`${BASE}/scripts/prepare`, params);
  return data.data.draft;
}

export async function saveScript(params: { storyboard: string; language: TutorialLanguage; steps: AgentStep[] }): Promise<SavedAgentScript> {
  const { data } = await apiClient.put<{ data: { script: SavedAgentScript } }>(`${BASE}/scripts`, params);
  return data.data.script;
}

// ---- Stage 2: the recording ----

/** scriptVersions: savedAt of each language's script as shown, so a script changed elsewhere since is refused, never recorded unseen. */
export async function requestRecording(params: { itemKey: string; storyboard: string; languages: TutorialLanguage[]; scriptVersions: Partial<Record<TutorialLanguage, string>> }): Promise<RecorderJob> {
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
