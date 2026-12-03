// Pure helpers for the progress of a saved Aia plan (no React, no network): the optimistic update that
// runs the instant a module is ticked (the server's answer replaces it), and how the module list maps to
// "modules done / total". The percentage is the share of completed modules - the same rule as the server
// (Backend services/aiaPlan/planService.ts) - and is NOT the exam-readiness score of the courses.
import type { DemoCanvas, DemoModule } from '../../services/aiaDemoService';
import type { ModuleStatus, PlanInfo } from '../../services/aiaPlanService';

export function progressOf(modules: Pick<DemoModule, 'status'>[]): { done: number; total: number; percent: number } {
  const total = modules.length;
  const done = modules.filter((m) => m.status === 'COMPLETED').length;
  return { done, total, percent: total === 0 ? 0 : Math.round((done / total) * 100) };
}

/** Marks one module and re-derives the others: the first unfinished module is "in progress", the rest "locked". */
export function withModuleCompleted(canvas: DemoCanvas, moduleId: string, completed: boolean): DemoCanvas {
  let firstOpen = true;
  const modules = canvas.modules.map((m) => {
    const isDone = m.id === moduleId ? completed : m.status === 'COMPLETED';
    const status: ModuleStatus = isDone ? 'COMPLETED' : firstOpen ? 'IN_PROGRESS' : 'LOCKED';
    if (!isDone) firstOpen = false;
    return { ...m, status };
  });
  return { ...canvas, modules };
}

/** The plan info that goes with a canvas after an optimistic change (a paused plan stays paused). */
export function planInfoFor(plan: PlanInfo, canvas: DemoCanvas): PlanInfo {
  const { done, total, percent } = progressOf(canvas.modules);
  const finished = total > 0 && done === total;
  const status = plan.status === 'PAUSED' ? 'PAUSED' : finished ? 'COMPLETED' : 'ACTIVE';
  return { ...plan, status, progressPercent: percent };
}

/** The first week of the plan as day numbers 1-7: which of them are study days, spread like the server does. */
export function studyDaysOfWeekOne(daysPerWeek: number | null | undefined): Set<number> {
  const days = new Set<number>();
  if (!daysPerWeek) return days;
  for (let k = 1; k <= daysPerWeek; k++) days.add(Math.floor(((k - 1) * 7) / daysPerWeek) + 1);
  return days;
}
