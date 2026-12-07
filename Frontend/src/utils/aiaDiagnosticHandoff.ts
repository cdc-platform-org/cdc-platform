// What the goal-based diagnostic (/skill-test) hands to the "Lego Aia" screening dialog
// (src/components/personalCourses/ScreeningDialog.tsx), next to the goal itself (utils/aiaGoal.ts): the starting level and a short
// gap summary, so the syllabus is built from what the visitor is missing instead of from zero.
// sessionStorage only (gone when the tab closes). The record remembers the goal it was made for: if the visitor changes the goal in
// between, it is ignored. The note is plain text in the diagnostic's language and fits the screening's 500-character note field.
import type { ExperienceLevel } from '../services/personalCourseService';

const KEY = 'cdc_aia_diagnostic';
const NOTE_MAX = 480;
const LEVELS: ExperienceLevel[] = ['NONE', 'BASIC', 'INTERMEDIATE', 'ADVANCED'];

export interface DiagnosticHandoff {
  goal: string;
  level: ExperienceLevel;
  note: string;
}

/** Diagnostic level (BEGINNER..ADVANCED) -> the screening's experience level. */
export function experienceFromDiagnostic(level: string): ExperienceLevel {
  if (level === 'ADVANCED') return 'ADVANCED';
  if (level === 'INTERMEDIATE') return 'INTERMEDIATE';
  if (level === 'ELEMENTARY') return 'BASIC';
  return 'NONE';
}

export function saveDiagnosticHandoff(handoff: DiagnosticHandoff): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify({ ...handoff, note: handoff.note.slice(0, NOTE_MAX) }));
  } catch {
    // Storage blocked (private mode): the syllabus is simply built without the gap summary.
  }
}

export function clearDiagnosticHandoff(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    // nothing to clean up
  }
}

/** The saved handoff, only when it was made for `goal` (and is well formed). */
export function readDiagnosticHandoff(goal: string): DiagnosticHandoff | null {
  if (typeof window === 'undefined') return null;
  try {
    const parsed = JSON.parse(window.sessionStorage.getItem(KEY) ?? 'null') as Partial<DiagnosticHandoff> | null;
    if (!parsed || typeof parsed.goal !== 'string' || typeof parsed.note !== 'string' || !LEVELS.includes(parsed.level as ExperienceLevel)) return null;
    if (parsed.goal.trim() !== goal.trim()) return null;
    return { goal: parsed.goal, level: parsed.level as ExperienceLevel, note: parsed.note.slice(0, NOTE_MAX) };
  } catch {
    return null;
  }
}
