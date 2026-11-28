/**
 * API client for the saved personal learning plan of the Aia stage page - Backend routes/aiaPlans.ts
 * (/api/aia-plan, closed test: admin tier only). The server owns the plan: it re-validates the canvas, computes the
 * schedule, the package and the progress percentage, and answers 404 for anything that is not the caller's own.
 * The page only restores what was saved, saves what Aia built, marks modules and pauses/resumes.
 */
import apiClient from './apiClient';
import type { DemoCanvas, DemoLine } from './aiaDemoService';

export type PlanStatus = 'ACTIVE' | 'PAUSED' | 'COMPLETED' | 'ARCHIVED';
export type ModuleStatus = 'LOCKED' | 'IN_PROGRESS' | 'COMPLETED';

/** What the page needs to know about the saved plan next to the canvas. */
export interface PlanInfo {
  id: string;
  status: PlanStatus;
  /** Completed modules / modules, 0-100 - NOT the exam-readiness score of the courses. */
  progressPercent: number;
}

export interface SavedPlanView {
  plan: PlanInfo & { teachingLanguage: string; pausedAt: string | null; completedAt: string | null };
  canvas: DemoCanvas;
  messages: DemoLine[];
}

const LINE_MAX = 900;
const clip = (lines: DemoLine[]): DemoLine[] => lines.map((l) => ({ role: l.role, text: l.text.slice(0, LINE_MAX) }));

export async function getCurrentPlan(): Promise<SavedPlanView | null> {
  const res = await apiClient.get<{ data: SavedPlanView | null }>('/aia-plan/current');
  return res.data.data;
}

export async function createPlan(body: { canvas: DemoCanvas; language: string; lines: DemoLine[] }): Promise<SavedPlanView> {
  const res = await apiClient.post<{ data: SavedPlanView }>('/aia-plan', { ...body, lines: clip(body.lines).slice(-20) });
  return res.data.data;
}

export async function syncPlan(body: { canvas: DemoCanvas; language: string }): Promise<SavedPlanView> {
  const res = await apiClient.put<{ data: SavedPlanView }>('/aia-plan/current', body);
  return res.data.data;
}

export async function setModuleCompleted(moduleId: string, completed: boolean): Promise<SavedPlanView> {
  const res = await apiClient.patch<{ data: SavedPlanView }>(`/aia-plan/modules/${encodeURIComponent(moduleId)}`, { completed });
  return res.data.data;
}

export async function pausePlan(): Promise<SavedPlanView> {
  const res = await apiClient.post<{ data: SavedPlanView }>('/aia-plan/pause', {});
  return res.data.data;
}

export async function resumePlan(): Promise<SavedPlanView> {
  const res = await apiClient.post<{ data: SavedPlanView }>('/aia-plan/resume', {});
  return res.data.data;
}

/** "New diagnostic": the current plan moves to the archive. */
export async function archivePlan(): Promise<void> {
  await apiClient.post('/aia-plan/archive', {});
}

/** The server takes at most four lines per call. */
export async function appendLines(lines: DemoLine[]): Promise<void> {
  const clipped = clip(lines);
  for (let i = 0; i < clipped.length; i += 4) await apiClient.post('/aia-plan/messages', { lines: clipped.slice(i, i + 4) });
}

export async function getModuleMessages(moduleId: string): Promise<DemoLine[]> {
  const res = await apiClient.get<{ data: DemoLine[] }>(`/aia-plan/modules/${encodeURIComponent(moduleId)}/messages`);
  return res.data.data.map((m) => ({ role: m.role, text: m.text }));
}

/** The machine-readable `code` of a plan API error (NOT_FOUND, PLAN_PAUSED, ...), or null. */
export function planErrorCode(err: unknown): string | null {
  const code = (err as { response?: { data?: { code?: unknown } } })?.response?.data?.code;
  return typeof code === 'string' ? code : null;
}
