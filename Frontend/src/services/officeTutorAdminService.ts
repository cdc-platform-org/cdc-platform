/**
 * API client for the CDC Office Tutor browser extension.
 *  - Admin (SUPER_ADMIN): /admin/office-tutor/* — status + switch, knowledge base, question log,
 *    curated answers, lessons, usage/cost. Page: pages/admin/office-tutor.tsx.
 *  - Learner: POST /office-tutor/device-token — a sign-in token for the extension, issued to the
 *    logged-in website user. Page: pages/office-tutor/connect.tsx.
 * Backend: routes/admin/adminOfficeTutor.ts and routes/officeTutor.ts.
 */
import apiClient from './apiClient';

export type OfficeApp = 'excel' | 'word' | 'powerpoint' | 'other';

export interface OfficeTutorSettings {
  enabled: boolean;
  dailyFreeLimit: number;
  kaModel: 'main' | 'mini';
  mainDailyCap: number;
  updatedByEmail: string | null;
  updatedAt: string | null;
}

export interface IngestRun {
  id: string;
  trigger: string;
  status: 'running' | 'ok' | 'failed' | string;
  docsSeen: number;
  docsChanged: number;
  chunksEmbedded: number;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface OfficeTutorStatus {
  settings: OfficeTutorSettings;
  envEnabled: boolean;
  live: boolean;
  models: { mini: string; main: string | null };
  embeddingsConfigured: boolean;
  knowledge: { docs: number; chunks: number; embedded: number };
  runs: IngestRun[];
}

export interface KnowledgeDoc {
  id: string;
  source: string;
  sourceUrl: string;
  app: string;
  title: string;
  license: string | null;
  chunkCount: number;
  fetchedAt: string;
}

export interface ShowMeStep {
  target: { strategies: Array<Record<string, unknown>> };
  text: { ka: string; en: string };
  shortcut?: string;
}

export interface QuestionRow {
  id: string;
  app: OfficeApp;
  lang: string;
  question: string;
  answer: string | null;
  answerSource: 'curated' | 'cache' | 'model' | 'none' | 'pending' | 'error';
  model: string | null;
  rating: number | null;
  citations: Array<{ title: string; url: string }> | null;
  createdAt: string;
  userEmail: string | null;
}

export type QuestionFilter = 'attention' | 'unanswered' | 'down' | 'up' | 'all';

export interface CuratedAnswer {
  id: string;
  app: OfficeApp;
  question: string;
  answerKa: string;
  answerEn: string;
  showMe: ShowMeStep[] | null;
  approved: boolean;
  createdAt: string;
  updatedAt: string;
}
export type CuratedInput = Pick<CuratedAnswer, 'app' | 'question' | 'answerKa' | 'answerEn'> & { showMe?: ShowMeStep[] | null; approved?: boolean; sourceLogId?: string | null };

export interface LessonInfo {
  id: string;
  app: string;
  level: string;
  order: number;
  title: { ka: string; en: string };
  summary: { ka: string; en: string };
  steps: number;
}

export interface UsageDay {
  day: string;
  questions: number;
  modelAnswers: number;
  curated: number;
  cached: number;
  limited: number;
  errors: number;
  thumbsUp: number;
  thumbsDown: number;
  costGel: number;
}

const A = '/admin/office-tutor';

export async function getStatus(): Promise<OfficeTutorStatus> {
  return (await apiClient.get<{ data: OfficeTutorStatus }>(`${A}/status`)).data.data;
}
export async function updateSettings(patch: Partial<Pick<OfficeTutorSettings, 'enabled' | 'dailyFreeLimit' | 'kaModel' | 'mainDailyCap'>>): Promise<OfficeTutorSettings> {
  return (await apiClient.put<{ data: OfficeTutorSettings }>(`${A}/settings`, patch)).data.data;
}
export async function getDocs(): Promise<KnowledgeDoc[]> {
  return (await apiClient.get<{ data: KnowledgeDoc[] }>(`${A}/docs`)).data.data;
}
export async function startIngest(): Promise<string> {
  return (await apiClient.post<{ data: { runId: string } }>(`${A}/ingest`)).data.data.runId;
}
export async function getQuestions(filter: QuestionFilter, app: OfficeApp | '', page = 1) {
  const params = { filter, page, ...(app ? { app } : {}) };
  return (await apiClient.get<{ data: { total: number; page: number; pageSize: number; items: QuestionRow[] } }>(`${A}/questions`, { params })).data.data;
}
export async function getCurated(): Promise<CuratedAnswer[]> {
  return (await apiClient.get<{ data: CuratedAnswer[] }>(`${A}/curated`)).data.data;
}
export async function createCurated(input: CuratedInput): Promise<CuratedAnswer> {
  return (await apiClient.post<{ data: CuratedAnswer }>(`${A}/curated`, input)).data.data;
}
export async function updateCurated(id: string, input: Partial<CuratedInput>): Promise<CuratedAnswer> {
  return (await apiClient.put<{ data: CuratedAnswer }>(`${A}/curated/${encodeURIComponent(id)}`, input)).data.data;
}
export async function deleteCurated(id: string): Promise<void> {
  await apiClient.delete(`${A}/curated/${encodeURIComponent(id)}`);
}
export async function getLessons(): Promise<LessonInfo[]> {
  return (await apiClient.get<{ data: LessonInfo[] }>(`${A}/lessons`)).data.data;
}
export async function getUsage(days = 30): Promise<{ days: UsageDay[]; totalCostGel: number }> {
  return (await apiClient.get<{ data: { days: UsageDay[]; totalCostGel: number } }>(`${A}/usage`, { params: { days } })).data.data;
}

/** Learner: a sign-in token for the browser extension (website session required). */
export async function issueExtensionToken(): Promise<string> {
  return (await apiClient.post<{ data: { token: string } }>('/office-tutor/device-token')).data.data.token;
}
/** Learner: sign out the extension everywhere. */
export async function revokeExtensionTokens(): Promise<number> {
  return (await apiClient.delete<{ data: { revoked: number } }>('/office-tutor/device-token')).data.data.revoked;
}
