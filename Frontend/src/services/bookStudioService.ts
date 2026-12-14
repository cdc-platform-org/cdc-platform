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
