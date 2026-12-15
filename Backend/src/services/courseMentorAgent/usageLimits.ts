/**
 * Course Mentor Agent — per-student daily AI limits.
 * Exports: DAILY_LIMITS, UsageKind, UsageOptions, dailyLimitsFor, consumeUsage, remainingToday, tryConsumeUsage, utcDay.
 * A mentor-course call passes its seat's tier limits (seats/seatAccess.ts, config/courseMentorPricing.ts): those daily caps and that
 * monthly AI ceiling replace the defaults below; every other caller (AI-led courses, personal courses) is unchanged.
 *
 * The seat price assumes a bounded worst case (~14 GEL/student/month incl.
 * gpt-4o escalations; see README.md "ხარჯი").
 * These caps make that bound real: a student can chat a lot during a
 * 3-hour lesson, but scripts or abuse can't run up an unbounded bill.
 */
import { prisma } from '../../lib/prisma';
import { CourseMentorError } from './types';
import { assertWithinMonthlyBudget } from './aiCostLedger';
import { resolveLearningPlan } from '../learning/learningAccessService';
import { getAiaSettings } from '../aia/aiaSettings';
import type { TierLimits } from '../../config/courseMentorPricing';

export const DAILY_LIMITS = {
  messages: 80, // tutor chat turns
  aiCalls: 60, // task generation + grading + evaluations
  // Turns answered by gpt-4o instead of mini when the student is stuck or the
  // code is hard. Each costs ~0.04 GEL more than a mini turn; 6/day keeps the
  // worst case well inside the 19 GEL seat price.
  escalations: 6,
} as const;

export function utcDay(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

// Atomically increments and checks; throws 429 once the cap is reached.
export type UsageKind = keyof typeof DAILY_LIMITS;

// The daily caps that apply to this learner today: the small trial caps while only the free trial is active, the normal ones otherwise
// (a paid pass, a purchased course, a teacher's class).
export async function dailyLimitsFor(studentId: string): Promise<Record<UsageKind, number>> {
  // The numbers are admin-editable (Admin -> AIA -> Settings, services/aia/aiaSettings.ts); untouched they equal DAILY_LIMITS / the trial caps.
  const [plan, s] = await Promise.all([resolveLearningPlan(studentId), getAiaSettings()]);
  return plan === 'TRIAL'
    ? { messages: s.trial.dailyMessages, aiCalls: s.trial.dailyAiCalls, escalations: 0 }
    : { messages: s.mentor.dailyMessages, aiCalls: s.mentor.dailyAiCalls, escalations: s.mentor.dailyEscalations };
}

export interface UsageOptions {
  amount?: number;
  /** The seat's tier limits (mentor courses). null / absent = the defaults of this file. */
  tier?: TierLimits | null;
}

export async function consumeUsage(studentId: string, kind: UsageKind, opts: UsageOptions = {}): Promise<void> {
  const amount = opts.amount ?? 1;
  // The month's AI budget is checked on every metered action, whatever the daily caps say (35 GEL default, the tier's own ceiling otherwise).
  await assertWithinMonthlyBudget(studentId, new Date(), opts.tier?.monthlyCapGel);
  const limits = opts.tier ? opts.tier.daily : await dailyLimitsFor(studentId);
  if (limits[kind] < amount) throw new CourseMentorError(429, 'This feature is not part of your current plan.', 'NOT_IN_PLAN');
  const day = utcDay();
  const row = await prisma.mentorUsageDay.upsert({
    where: { studentId_day: { studentId, day } },
    create: { studentId, day, [kind]: amount },
    update: { [kind]: { increment: amount } },
  });
  if (row[kind] > limits[kind]) {
    // Give the unit back so the counter reflects real usage.
    await prisma.mentorUsageDay.update({ where: { studentId_day: { studentId, day } }, data: { [kind]: { decrement: amount } } });
    throw new CourseMentorError(429, 'Daily limit reached for today. Continue tomorrow or ask your teacher.', 'DAILY_LIMIT');
  }
}

// How many units of `kind` the learner can still use today (the cap that applies to them minus today's counter, never below 0).
// Read-only: the number behind the "N messages left today" hint next to the lesson mentor (the hard stop itself is consumeUsage).
export async function remainingToday(studentId: string, kind: UsageKind): Promise<number> {
  const [limits, row] = await Promise.all([
    dailyLimitsFor(studentId),
    prisma.mentorUsageDay.findUnique({ where: { studentId_day: { studentId, day: utcDay() } } }),
  ]);
  return Math.max(0, limits[kind] - (row?.[kind] ?? 0));
}

// Like consumeUsage but returns false instead of throwing — used for the
// optional gpt-4o escalation, which silently falls back to mini when spent.
export async function tryConsumeUsage(studentId: string, kind: UsageKind, opts: UsageOptions = {}): Promise<boolean> {
  try {
    await consumeUsage(studentId, kind, opts);
    return true;
  } catch (err) {
    if (err instanceof CourseMentorError && err.status === 429) return false;
    throw err;
  }
}
