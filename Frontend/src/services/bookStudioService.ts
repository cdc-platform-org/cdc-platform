// API client of the Book Studio admin console (standalone publishing studio, plan docs/plans/AI_BOOK_AUTHOR_AGENT.md §9B).
// Backend: routes/admin/bookStudio/index.ts at /api/admin/book-studio (SUPER_ADMIN / MANAGER; caps: SUPER_ADMIN only).
import apiClient from './apiClient';

export type StudioModuleKey = 'book-engine' | 'marketing' | 'audio' | 'film';
export type StudioLanguage = 'EN' | 'KA';
export type TrimPreset = '5.5x8.5' | '6x9' | '8.5x8.5' | '8.5x11';
export type PaperType = 'white' | 'cream' | 'premiumColor';
export type StudioProjectStatus = 'DRAFT' | 'ACTIVE' | 'PAUSED_BUDGET' | 'ARCHIVED';

export interface StudioModuleInfo {
  key: StudioModuleKey;
  phase: 'A' | 'B' | 'C' | 'D';
  labelEn: string;
  labelKa: string;
  implemented: boolean;
}

export interface StudioSettings {
  dailyCapUsd: number;
  monthlyCapUsd: number;
  projectCapEnUsd: number;
  projectCapKaUsd: number;
  modules: Record<StudioModuleKey, { enabled: boolean; capUsd: number }>;
  providers: { tts: { ka: string; en: string } };
}

export interface StudioProject {
  id: string;
  title: string;
  genre: string;
  language: StudioLanguage;
  trimPreset: TrimPreset;
  paperType: PaperType;
  bleed: boolean;
  modules: StudioModuleKey[];
  status: StudioProjectStatus;
  spendCapUsd: number;
  createdAt: string;
}

export interface StudioOverview {
  settings: StudioSettings;
  spend: { todayUsd: number; monthUsd: number };
  modules: StudioModuleInfo[];
  projects: StudioProject[];
}

export interface CreateProjectInput {
  title: string;
  genre: string;
  language: StudioLanguage;
  trimPreset: TrimPreset;
  paperType: PaperType;
  bleed: boolean;
  modules: StudioModuleKey[];
}

export interface KdpCalc {
  finalPages: number;
  gutterIn: number;
  minOuterMarginIn: number;
  interiorPage: { widthIn: number; heightIn: number };
  cover: { spineIn: number; widthIn: number; heightIn: number; bleedIn: number };
  spineTextAllowed: boolean;
  barcodeZone: { xIn: number; yIn: number; widthIn: number; heightIn: number };
}

const BASE = '/admin/book-studio';

export async function getOverview(): Promise<StudioOverview> {
  const { data } = await apiClient.get<{ data: StudioOverview }>(BASE);
  return data.data;
}

export async function createProject(input: CreateProjectInput): Promise<StudioProject> {
  const { data } = await apiClient.post<{ data: StudioProject }>(`${BASE}/projects`, input);
  return data.data;
}

export async function setProjectStatus(id: string, status: StudioProjectStatus): Promise<StudioProject> {
  const { data } = await apiClient.patch<{ data: StudioProject }>(`${BASE}/projects/${id}/status`, { status });
  return data.data;
}

export async function updateSettings(patch: {
  dailyCapUsd?: number;
  monthlyCapUsd?: number;
  projectCapEnUsd?: number;
  projectCapKaUsd?: number;
  modules?: Partial<Record<StudioModuleKey, { enabled?: boolean; capUsd?: number }>>;
}): Promise<StudioSettings> {
  const { data } = await apiClient.put<{ data: StudioSettings }>(`${BASE}/settings`, patch);
  return data.data;
}

export async function calcKdp(params: { trim: TrimPreset; pages: number; paper: PaperType; bleed: boolean }): Promise<KdpCalc> {
  const { data } = await apiClient.get<{ data: KdpCalc }>(`${BASE}/kdp/calc`, {
    params: { trim: params.trim, pages: params.pages, paper: params.paper, bleed: String(params.bleed) },
  });
  return data.data;
}

// ---- Phase A1: Bible, outline and chapters (routes/admin/bookStudio/pipeline.ts) ----
export interface BibleState { bible: unknown; version: number; contentHash: string; lockedParts: string[]; staleParts: string[] }
export interface BibleVersionRow { version: number; contentHash: string; note: string | null; createdAt: string }
export interface CostEstimate { estimateUsd?: number; worstCaseUsd: number; expectedUsd?: number; language?: StudioLanguage; parts?: Record<string, number> }
export interface OutlineChapter { number: number; title: string; summary: string; beats: string[]; targetWords: number }
export interface OutlineRow { status: 'DRAFT' | 'APPROVED'; json: { title: string; subtitle?: string; chapters: OutlineChapter[] }; bibleVersion: number }
export interface QaIssueRow { code: string; severity: 'ERROR' | 'WARNING'; detail: string; paragraph?: number }
export interface ChapterRow {
  id: string; number: number; title: string; status: 'DRAFT' | 'QA_FAILED' | 'READY_FOR_REVIEW' | 'APPROVED'; wordCount: number; bibleVersion: number;
  qaReport?: { ok: boolean; issues: QaIssueRow[]; editorFindings?: Array<{ span: string; category: string; suggestion: string }>; cycles: number; costUsd: number };
}

export async function getBible(projectId: string): Promise<BibleState> {
  return (await apiClient.get<{ data: BibleState }>(`${BASE}/projects/${projectId}/bible`)).data.data;
}
export async function saveBible(projectId: string, bible: unknown, expectedVersion: number, note?: string) {
  return (await apiClient.put<{ data: { version: number; changed: boolean } }>(`${BASE}/projects/${projectId}/bible`, { bible, expectedVersion, note })).data.data;
}
export async function listBibleVersions(projectId: string): Promise<BibleVersionRow[]> {
  return (await apiClient.get<{ data: BibleVersionRow[] }>(`${BASE}/projects/${projectId}/bible/versions`)).data.data;
}
export async function lockBiblePart(projectId: string, part: string, lock: boolean) {
  return (await apiClient.post<{ data: { lockedParts: string[]; staleParts: string[] } }>(`${BASE}/projects/${projectId}/bible/${lock ? 'lock' : 'unlock'}`, { part })).data.data;
}
export async function estimateOutline(projectId: string, chapters: number, wordsPerChapter: number): Promise<CostEstimate> {
  return (await apiClient.post<{ data: CostEstimate }>(`${BASE}/projects/${projectId}/outline/estimate`, { chapters, wordsPerChapter })).data.data;
}
export async function generateOutline(projectId: string, chapters: number, wordsPerChapter: number) {
  return (await apiClient.post<{ data: { costUsd: number } }>(`${BASE}/projects/${projectId}/outline`, { chapters, wordsPerChapter })).data.data;
}
export async function getOutline(projectId: string): Promise<OutlineRow | null> {
  return (await apiClient.get<{ data: OutlineRow | null }>(`${BASE}/projects/${projectId}/outline`)).data.data;
}
export async function approveOutline(projectId: string) {
  await apiClient.post(`${BASE}/projects/${projectId}/outline/approve`);
}
export async function listChapters(projectId: string): Promise<ChapterRow[]> {
  return (await apiClient.get<{ data: ChapterRow[] }>(`${BASE}/projects/${projectId}/chapters`)).data.data;
}
export async function getChapter(projectId: string, n: number): Promise<ChapterRow> {
  return (await apiClient.get<{ data: ChapterRow }>(`${BASE}/projects/${projectId}/chapters/${n}`)).data.data;
}
export async function estimateChapter(projectId: string, n: number): Promise<CostEstimate> {
  return (await apiClient.get<{ data: CostEstimate }>(`${BASE}/projects/${projectId}/chapters/${n}/estimate`)).data.data;
}
export async function draftChapter(projectId: string, n: number) {
  return (await apiClient.post<{ data: { status: string; costUsd: number } }>(`${BASE}/projects/${projectId}/chapters/${n}/draft`)).data.data;
}
export async function approveChapter(projectId: string, n: number) {
  await apiClient.post(`${BASE}/projects/${projectId}/chapters/${n}/approve`);
}
