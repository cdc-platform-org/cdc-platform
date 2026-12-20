/**
 * API client for the Aia "Lego architect" stage demo - Backend routes/aiaDemo.ts
 * (/api/aia-demo, closed test: admin tier only). Speech in and out goes through
 * the existing liveAvatarService (Azure Speech); this file only talks to the
 * demo endpoints. The browser keeps the conversation and the canvas and sends
 * them back on every turn; the server re-validates both.
 *
 * A daily limit (HTTP 429) becomes an AvatarApiError carrying the limit details,
 * the same as the other Aia clients (see liveAvatarService.ts), so the page can
 * fall back to text-only instead of failing.
 *
 * Effort tiers (auto / fast / deep, Backend services/ai/aiQuotaService.ts): every turn and module question sends
 * the picked `tier`; an exhausted deep quota is not an error - the fast model answers and `effort.fallbackApplied`
 * says so - and every answer carries the fresh tier list (`effortTiers`).
 */
import apiClient from './apiClient';
import { UsageSnapshot, toApiError } from './liveAvatarService';

export type DemoScene = 'who' | 'design' | 'free';
export type DemoPackage = 'payg7' | 'payg14' | 'monthly';

/** AI effort tier: auto routes by the message, fast is the cheap model, deep the strong one (rolling-window quota). */
export type EffortTier = 'auto' | 'fast' | 'deep';
export const EFFORT_TIERS: EffortTier[] = ['auto', 'fast', 'deep'];

export interface EffortTierStatus {
  tier: EffortTier;
  available: boolean;
  /** null = not limited. */
  remaining: number | null;
  limit: number | null;
  /** ISO time the next deep slot frees up; only while deep is used up. */
  resetAt: string | null;
}

/** The tier that really answered one request. */
export interface EffortMeta {
  requestedTier: EffortTier;
  usedTier: 'fast' | 'deep';
  /** Deep was asked for, its quota is used up, and the fast model answered instead. */
  fallbackApplied: boolean;
  resetAt: string | null;
}

export interface DiagnosticItem {
  topic: string;
  status: 'confirmed' | 'partial' | 'gap';
  note: string;
}

export interface DemoModule {
  id: string;
  title: string;
  minutes: number;
  resource: { kind: 'video' | 'text'; title: string };
  toolKey: string | null;
  practice: string;
  /** Study days (1-based) the schedule gives this module; null until days and minutes are known. */
  startDay: number | null;
  endDay: number | null;
  /** An official https page, only when the module needs a program installed. */
  installUrl: string | null;
  /** Only on modules of a saved plan (aiaPlanService.ts): the progress of this module. */
  status?: 'LOCKED' | 'IN_PROGRESS' | 'COMPLETED';
}

export interface DemoProfile {
  goal: string | null;
  adjacentTool: string | null;
  daysPerWeek: number | null;
  minutesPerSession: number | null;
}

export interface DemoPlan {
  totalMinutes: number;
  sessions: number;
  calendarDays: number;
  package: DemoPackage;
}

export interface DemoCanvas {
  /** The entry path the student chose: a thorough diagnostic test, or a light simple test plus naming a goal. */
  diagnosticMode: 'thorough' | 'light' | null;
  diagnostic: DiagnosticItem[];
  profile: DemoProfile | null;
  modules: DemoModule[];
  showFinale: boolean;
  plan: DemoPlan | null;
}

export const EMPTY_CANVAS: DemoCanvas = { diagnosticMode: null, diagnostic: [], profile: null, modules: [], showFinale: false, plan: null };

export interface DemoLine {
  role: 'aia' | 'guest';
  text: string;
}

export interface DemoTurnResult {
  say: string;
  canvas: DemoCanvas;
  /** The guest's line when the server supplied it (the design scene). */
  guestLine: string | null;
  /** Fixed copy: no model call, no cost. */
  scripted: boolean;
  /** The prepared design scenario (always Georgian) was used because the model was unavailable. */
  fallback: boolean;
  /** The language the text above is really in: the chosen teaching language, or 'ka' for the prepared fallback. */
  language: string;
  /** The platform knowledge base has no material on the topic and blocking is on: `say` explains it and the canvas has no modules. */
  knowledgeGap?: boolean;
  /** The tier that answered; null when no model was called (scripted copy, prepared fallback). */
  effort?: EffortMeta | null;
}

/** The nine site languages Aia can teach in (Backend config/languageTeacher/languages.ts), with their own names. */
export const DEMO_LANGUAGES = [
  { code: 'ka', native: 'ქართული' },
  { code: 'en', native: 'English' },
  { code: 'de', native: 'Deutsch' },
  { code: 'es', native: 'Español' },
  { code: 'fr', native: 'Français' },
  { code: 'uk', native: 'Українська' },
  { code: 'tr', native: 'Türkçe' },
  { code: 'hy', native: 'Հայերեն' },
  { code: 'az', native: 'Azərbaycanca' },
] as const;
export type DemoLanguage = (typeof DEMO_LANGUAGES)[number]['code'];

export interface DemoConfig {
  aiAvailable: boolean;
  speechAvailable: boolean;
  usage: UsageSnapshot;
  effortTiers?: EffortTierStatus[];
}

export async function getDemoConfig(): Promise<DemoConfig> {
  const res = await apiClient.get<{ data: DemoConfig }>('/aia-demo/config');
  return res.data.data;
}

/** Only the tier list - re-read when a used-up deep window frees up. */
export async function getEffortStatus(): Promise<EffortTierStatus[]> {
  const res = await apiClient.get<{ data: { tiers: EffortTierStatus[] } }>('/aia-demo/effort');
  return res.data.data.tiers;
}

export interface DemoTurnResponse {
  data: DemoTurnResult;
  usage: UsageSnapshot;
  effortTiers?: EffortTierStatus[];
}

export async function demoTurn(body: { message?: string; history: DemoLine[]; canvas: DemoCanvas | null; scene?: DemoScene; language: DemoLanguage; tier?: EffortTier }): Promise<DemoTurnResponse> {
  try {
    const res = await apiClient.post<DemoTurnResponse>('/aia-demo/turn', body);
    return res.data;
  } catch (err) {
    return toApiError(err);
  }
}

export interface ModuleQuestion {
  moduleTitle: string;
  resourceTitle: string;
  practice: string;
  goal: string | null;
  question: string;
  language: DemoLanguage;
  /** A module of the saved plan: the server keeps the question and the answer in that module's mini chat. */
  moduleId?: string;
  tier?: EffortTier;
}

export interface ModuleAnswer {
  answer: string;
  usage: UsageSnapshot;
  effort: EffortMeta | null;
  effortTiers?: EffortTierStatus[];
}

export async function askAboutModule(body: ModuleQuestion): Promise<ModuleAnswer> {
  try {
    const res = await apiClient.post<{ data: { answer: string; effort?: EffortMeta }; usage: UsageSnapshot; effortTiers?: EffortTierStatus[] }>('/aia-demo/module-ask', body);
    return { answer: res.data.data.answer, usage: res.data.usage, effort: res.data.data.effort ?? null, effortTiers: res.data.effortTiers };
  } catch (err) {
    return toApiError(err);
  }
}
