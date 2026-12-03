/**
 * Learning passes - what is sold, for how long, at what price, and the voice budget each one carries (owner decisions, 2026-11-29).
 * Exports: LearningPassKindKey, LEARNING_PASS_CATALOG, LEARNING_PASS_KINDS, PASS_VOICE_DAILY_BUDGET_GEL, PAYG_DAILY_VIDEO_SECONDS,
 *          passReference, parsePassReference, isPassKind.
 *
 * Prices are in tetri (1 GEL = 100) and come ONLY from here: checkout never reads a price or a period from the browser. A pass is a plain
 * manual purchase (no auto-charge); buying again while one is running appends the new period after the end of the running one.
 *   PAYG_7_DAY      79 GEL, 7 days: ONE chosen course + the AI mentor (no certification).
 *   MONTHLY_30_DAY 199 GEL, 30 days: every course + the AI mentor + certification.
 * The reference stored on the BogPayment is "PAYG_7_DAY:<courseId>" or "MONTHLY_30_DAY".
 * Voice / avatar: a pass carries a daily money budget for speech and the live avatar (services/liveAvatar/planDailyCap.ts); the 7-day pass
 * gets only a minute of avatar video a day. The mentor's own AI cost stays under the 35 GEL monthly ledger (config/aiCostBudget.ts).
 */
export type LearningPassKindKey = 'PAYG_7_DAY' | 'MONTHLY_30_DAY';

export const LEARNING_PASS_KINDS: readonly LearningPassKindKey[] = ['PAYG_7_DAY', 'MONTHLY_30_DAY'];

export const LEARNING_PASS_CATALOG: Record<LearningPassKindKey, { priceMinor: number; days: number; needsCourse: boolean }> = {
  PAYG_7_DAY: { priceMinor: 7900, days: 7, needsCourse: true },
  MONTHLY_30_DAY: { priceMinor: 19900, days: 30, needsCourse: false },
};

/** GEL per day for speech (TTS / STT) and the live avatar together, per pass kind. */
export const PASS_VOICE_DAILY_BUDGET_GEL: Record<LearningPassKindKey, number> = { PAYG_7_DAY: 0.6, MONTHLY_30_DAY: 1.2 };

/** Live avatar video seconds per day on the 7-day pass ("minimal"); the monthly pass keeps the platform default. */
export const PAYG_DAILY_VIDEO_SECONDS = 60;

export const isPassKind = (value: unknown): value is LearningPassKindKey => typeof value === 'string' && (LEARNING_PASS_KINDS as readonly string[]).includes(value);

export const passReference = (kind: LearningPassKindKey, courseId?: string | null): string => (LEARNING_PASS_CATALOG[kind].needsCourse ? `${kind}:${courseId ?? ''}` : kind);

/** Reads a stored reference back; null when it is not one of ours (wrong kind, a course id missing or present where it must not be). */
export function parsePassReference(reference: string): { kind: LearningPassKindKey; courseId: string | null } | null {
  const [kind, courseId, extra] = reference.split(':');
  if (!isPassKind(kind) || extra !== undefined) return null;
  const needsCourse = LEARNING_PASS_CATALOG[kind].needsCourse;
  if (needsCourse ? !courseId : courseId !== undefined) return null;
  return { kind, courseId: needsCourse ? courseId : null };
}
