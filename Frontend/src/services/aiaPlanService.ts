/**
 * API client for the saved personal learning plan of the Aia stage page - Backend routes/aiaPlans.ts
 * (/api/aia-plan, closed test: admin tier only). The server owns the plan: it re-validates the canvas, computes the
 * schedule, the package and the progress percentage, and answers 404 for anything that is not the caller's own.
 * Every write names the plan the page shows (`planId`): if another window archived or replaced it, the answer is a
 * 404 and the page reloads the real plan instead of overwriting it. The page only restores what was saved, saves
 * what Aia built, marks modules and pauses/resumes.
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

/** Refused with PLAN_EXISTS while another plan is open: it is never replaced without the student's "yes" (archivePlan first). */
export async function createPlan(body: { canvas: DemoCanvas; language: string; lines: DemoLine[] }): Promise<SavedPlanView> {
  const res = await apiClient.post<{ data: SavedPlanView }>('/aia-plan', { ...body, lines: clip(body.lines).slice(-20) });
  return res.data.data;
}

export async function syncPlan(body: { planId: string; canvas: DemoCanvas; language: string }): Promise<SavedPlanView> {
  const res = await apiClient.put<{ data: SavedPlanView }>('/aia-plan/current', body);
  return res.data.data;
}

export async function setModuleCompleted(moduleId: string, completed: boolean): Promise<SavedPlanView> {
  const res = await apiClient.patch<{ data: SavedPlanView }>(`/aia-plan/modules/${encodeURIComponent(moduleId)}`, { completed });
  return res.data.data;
}

export async function pausePlan(planId: string): Promise<SavedPlanView> {
  const res = await apiClient.post<{ data: SavedPlanView }>('/aia-plan/pause', { planId });
  return res.data.data;
}

export async function resumePlan(planId: string): Promise<SavedPlanView> {
  const res = await apiClient.post<{ data: SavedPlanView }>('/aia-plan/resume', { planId });
  return res.data.data;
}

/** "New diagnostic": that plan moves to the archive; without an id, whatever plan is open (the student confirmed replacing it). */
export async function archivePlan(planId?: string): Promise<void> {
  await apiClient.post('/aia-plan/archive', planId ? { planId } : {});
}

/**
 * The server takes at most four lines per call. `onSaved` reports how many of `lines` are stored after each call, so a
 * failure half way still lets the caller remember what already arrived (and not send it twice).
 */
export async function appendLines(planId: string, lines: DemoLine[], onSaved: (savedSoFar: number) => void): Promise<void> {
  const clipped = clip(lines);
  for (let i = 0; i < clipped.length; i += 4) {
    const chunk = clipped.slice(i, i + 4);
    await apiClient.post('/aia-plan/messages', { planId, lines: chunk });
    onSaved(i + chunk.length);
  }
}

export async function getModuleMessages(moduleId: string): Promise<DemoLine[]> {
  const res = await apiClient.get<{ data: DemoLine[] }>(`/aia-plan/modules/${encodeURIComponent(moduleId)}/messages`);
  return res.data.data.map((m) => ({ role: m.role, text: m.text }));
}

/** The machine-readable `code` of a plan API error (NOT_FOUND, PLAN_PAUSED, PLAN_EXISTS, ...), or null. */
export function planErrorCode(err: unknown): string | null {
  const code = (err as { response?: { data?: { code?: unknown } } })?.response?.data?.code;
  return typeof code === 'string' ? code : null;
}
