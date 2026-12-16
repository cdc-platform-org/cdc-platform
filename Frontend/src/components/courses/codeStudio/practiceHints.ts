/**
 * The hint ladder of a lesson's practice task (PracticeCoach.tsx): the task text is cut into its steps, and each press of
 * "I'm stuck" points at the next step, then at the live result, then at the console. Pure, no AI call: a hint never gives code,
 * it only re-reads the task one step at a time and sends the learner back to the editor.
 */
export type HintTarget = 'editor' | 'preview' | 'console';

export const MAX_STEPS = 6;
const MAX_STEP_CHARS = 220;
/** Seconds without any typing in the workspace before the coach offers a hint on its own. */
export const IDLE_SECONDS = 120;

export function taskSteps(text: string | null | undefined): string[] {
  const clean = (text ?? '').replace(/\r/g, '').trim();
  if (!clean) return [];
  // Numbered or bulleted lines are already steps; otherwise one step per sentence.
  const lines = clean.split('\n').map((l) => l.replace(/^\s*(?:\d+[.)]|[-*•])\s*/, '').trim()).filter(Boolean);
  const parts = lines.length > 1 ? lines : clean.split(/(?<=[.!?។።])\s+/).map((s) => s.trim()).filter(Boolean);
  return parts.slice(0, MAX_STEPS).map((s) => (s.length > MAX_STEP_CHARS ? `${s.slice(0, MAX_STEP_CHARS - 1)}…` : s));
}

export interface Hint { kind: 'step' | 'run' | 'console' | 'done'; target: HintTarget; step?: string; index: number; total: number }

/** Hint number `level` (0 = the first press). Stays on the last hint once the ladder is used up. */
export function hintAt(steps: string[], level: number): Hint {
  const total = steps.length;
  if (level < total) return { kind: 'step', target: 'editor', step: steps[level], index: level + 1, total };
  const rest = level - total;
  if (rest === 0) return { kind: 'run', target: 'preview', index: total + 1, total };
  if (rest === 1) return { kind: 'console', target: 'console', index: total + 2, total };
  return { kind: 'done', target: 'editor', index: total + 2, total };
}
