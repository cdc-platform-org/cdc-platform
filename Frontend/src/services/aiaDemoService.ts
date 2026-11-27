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
 */
import apiClient from './apiClient';
import { UsageSnapshot, toApiError } from './liveAvatarService';

export type DemoScene = 'who' | 'design' | 'free';
export type DemoPackage = 'payg7' | 'payg14' | 'monthly';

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
  diagnostic: DiagnosticItem[];
  profile: DemoProfile | null;
  modules: DemoModule[];
  showFinale: boolean;
  plan: DemoPlan | null;
}

export const EMPTY_CANVAS: DemoCanvas = { diagnostic: [], profile: null, modules: [], showFinale: false, plan: null };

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
  /** The prepared design scenario was used because the model was unavailable. */
  fallback: boolean;
}

export interface DemoConfig {
  aiAvailable: boolean;
  speechAvailable: boolean;
  usage: UsageSnapshot;
}

export async function getDemoConfig(): Promise<DemoConfig> {
  const res = await apiClient.get<{ data: DemoConfig }>('/aia-demo/config');
  return res.data.data;
}

export async function demoTurn(body: { message?: string; history: DemoLine[]; canvas: DemoCanvas | null; scene?: DemoScene }): Promise<{ data: DemoTurnResult; usage: UsageSnapshot }> {
  try {
    const res = await apiClient.post<{ data: DemoTurnResult; usage: UsageSnapshot }>('/aia-demo/turn', body);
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
}

export async function askAboutModule(body: ModuleQuestion): Promise<{ answer: string; usage: UsageSnapshot }> {
  try {
    const res = await apiClient.post<{ data: { answer: string }; usage: UsageSnapshot }>('/aia-demo/module-ask', body);
    return { answer: res.data.data.answer, usage: res.data.usage };
  } catch (err) {
    return toApiError(err);
  }
}
