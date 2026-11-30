/**
 * Course proctoring (Focus Guard) - the pure rules: what counts as a warning and when a session is paused.
 * Exports: COUNTED_EVENT_TYPES, PAUSE_MINUTES, MIN_REPEAT_GAP_MS, MAX_UNCOUNTED_ROWS, ProctoringState, ScopeAggregates,
 * stateFromAggregates, isCountedEvent.
 *
 * Everything is derived from the event log, never from a number the browser sends:
 *  - a "warning" is a counted event (focus lost, screenshot key, copy / paste / cut);
 *  - once the warnings of one scope (one lesson, or the exam) reach the limit the server writes LIMIT_REACHED;
 *    the next cycle starts at zero again;
 *  - a lesson is paused for PAUSE_MINUTES after LIMIT_REACHED (enforced by the AI endpoints), the exam is only flagged
 *    for review - its timer keeps running, a pause would just fail the student.
 * The log is summarised by a few indexed COUNT / latest-row queries (eventLog.ts) instead of reading the rows, so a long
 * course can never push the newest events out of a read window. No I/O here so the rules are unit-testable.
 */
export type ProctoringEventKind =
  | 'RULES_ACCEPTED'
  | 'TAB_HIDDEN'
  | 'WINDOW_BLUR'
  | 'SCREENSHOT_KEY'
  | 'COPY_ATTEMPT'
  | 'PASTE_ATTEMPT'
  | 'CUT_ATTEMPT'
  | 'CONTEXT_MENU'
  | 'LIMIT_REACHED';

/** Events that cost the learner one warning. CONTEXT_MENU is blocked and logged but forgiven (a stray right click). */
export const COUNTED_EVENT_TYPES: readonly ProctoringEventKind[] = ['TAB_HIDDEN', 'WINDOW_BLUR', 'SCREENSHOT_KEY', 'COPY_ATTEMPT', 'PASTE_ATTEMPT', 'CUT_ATTEMPT'];

/** How long a lesson stays paused after the limit was reached. */
export const PAUSE_MINUTES = 10;

/** The same event type twice inside this window is one incident (blur + visibilitychange fire together). */
export const MIN_REPEAT_GAP_MS = 1500;

/** Uncounted rows (right clicks) kept per learner and scope: past this they are not stored, so they cannot flood the table. */
export const MAX_UNCOUNTED_ROWS = 50;

export function isCountedEvent(type: ProctoringEventKind): boolean {
  return COUNTED_EVENT_TYPES.includes(type);
}

/** What eventLog.ts reads from the database for one learner, course, context and scope. */
export interface ScopeAggregates {
  rulesAccepted: boolean;
  /** Time of the latest LIMIT_REACHED of this scope (null = never). */
  lastLimitAt: Date | null;
  /** Number of LIMIT_REACHED of this scope. */
  flagged: number;
  /** Counted events of this scope after the latest LIMIT_REACHED. */
  warningsSinceLimit: number;
}

export interface ProctoringState {
  /** Counted events of the current cycle. */
  warnings: number;
  maxWarnings: number;
  rulesAccepted: boolean;
  /** Lesson only: the learner has to wait until pausedUntil. */
  paused: boolean;
  pausedUntil: Date | null;
  /** Milliseconds of pause left, measured on the SERVER clock (0 when not paused). The browser counts down from this
   *  and never compares its own clock with pausedUntil, so a PC clock that is ahead or behind cannot stretch a pause. */
  remainingMs: number;
  /** How many times this scope reached the limit (the number the admin sees as "flagged"). */
  flagged: number;
}

export function pausedUntilOf(lastLimitAt: Date | null, pausesLesson: boolean): Date | null {
  return pausesLesson && lastLimitAt ? new Date(lastLimitAt.getTime() + PAUSE_MINUTES * 60_000) : null;
}

export function stateFromAggregates(agg: ScopeAggregates, opts: { maxWarnings: number; now: Date; pausesLesson: boolean }): ProctoringState {
  const until = pausedUntilOf(agg.lastLimitAt, opts.pausesLesson);
  const remainingMs = until ? Math.max(0, until.getTime() - opts.now.getTime()) : 0;
  const paused = remainingMs > 0;
  return {
    warnings: agg.warningsSinceLimit,
    maxWarnings: opts.maxWarnings,
    rulesAccepted: agg.rulesAccepted,
    paused,
    pausedUntil: paused ? until : null,
    remainingMs,
    flagged: agg.flagged,
  };
}
