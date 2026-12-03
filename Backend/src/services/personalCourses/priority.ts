/**
 * Personal courses - Aia's priority advice and the daily "next step". Pure functions: no database, no model.
 * Exports: Urgency, ReasonCode, Counts, Advice, allowedPriorities, adviseSlot, daysUntil, lockReasonOf, LockReason, nextStepOf, lessonBudget.
 *
 * Aia RECOMMENDS a priority from what the learner said (how urgent, the deadline) and from the slots they already
 * use; deterministic code decides what is ALLOWED. The learner may pick any allowed priority (and change it later).
 * Reasons are codes, not prose: the browser translates them, so every language gets the same advice.
 */
import { LIMITS, Priority } from './types';
import { PersonalPlan, PersonalTier } from './plan';

export type Urgency = 'NOW' | 'SOON' | 'SOMEDAY';

export type ReasonCode =
  | 'URGENT_DEADLINE' // a near deadline and the focus slot is free
  | 'URGENT_REPLACES_FOCUS' // a near deadline: it should take the focus slot from the current focus course
  | 'FIRST_COURSE' // nothing is in focus yet
  | 'PARALLEL' // monthly pass: learn it next to the focus course
  | 'SLOT_TAKEN' // single-course plan, the learning slot is busy: keep it as a syllabus preview
  | 'SAVE_FOR_LATER' // not urgent: Aia offers it when the focus course is done
  | 'NO_PLAN'; // no trial / pass: nothing can be built

export interface Counts {
  /** Open (ACTIVE status) courses per priority, the course being changed excluded. */
  focus: number;
  active: number;
  backlog: number;
  open: number;
}

export interface Advice {
  recommended: Priority;
  reason: ReasonCode;
  /** Priorities the learner may choose right now. */
  allowed: Priority[];
  /** Choosing FOCUS_NOW moves the current focus course out of the slot (to ACTIVE with a monthly pass, otherwise to BACKLOG). */
  swapNeeded: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days from `now` to the end of the deadline day (0 = today). Null without a deadline. */
export function daysUntil(deadline: Date | null, now = new Date()): number | null {
  if (!deadline) return null;
  const end = Date.UTC(deadline.getUTCFullYear(), deadline.getUTCMonth(), deadline.getUTCDate());
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.round((end - today) / DAY_MS);
}

/** Lessons the syllabus should have: a short deadline gets a shorter, denser course. */
export function lessonBudget(days: number | null): number {
  if (days === null) return 12;
  if (days <= 7) return 6;
  if (days <= LIMITS.urgentDays) return 9;
  return 12;
}

/**
 * What the learner may choose right now. FOCUS_NOW needs a free slot OR room for the course that would have to leave it (a swap that
 * cannot happen is not offered); a plan without room for anything offers nothing.
 */
export function allowedPriorities(tier: PersonalTier, counts: Counts): Priority[] {
  if (tier === 'NONE' || counts.open >= LIMITS.totalOpen) return [];
  const backlogCap = tier === 'MONTHLY' ? LIMITS.backlogMonthly : LIMITS.backlogSingle;
  const demotionRoom = tier === 'MONTHLY' ? counts.active < LIMITS.activeParallel || counts.backlog < backlogCap : counts.backlog < backlogCap;
  const allowed: Priority[] = [];
  if (counts.focus === 0 || demotionRoom) allowed.push('FOCUS_NOW');
  if (tier === 'MONTHLY' && counts.active < LIMITS.activeParallel) allowed.push('ACTIVE');
  if (counts.backlog < backlogCap) allowed.push('BACKLOG');
  return allowed;
}

export function adviseSlot(input: { plan: PersonalPlan; counts: Counts; urgency: Urgency; deadline: Date | null; now?: Date }): Advice {
  const { plan, counts, urgency } = input;
  const allowed = allowedPriorities(plan.tier, counts);
  const hasFocus = counts.focus > 0;
  if (plan.tier === 'NONE') return { recommended: 'BACKLOG', reason: 'NO_PLAN', allowed, swapNeeded: false };

  const days = daysUntil(input.deadline, input.now);
  const urgent = urgency === 'NOW' || (days !== null && days <= LIMITS.urgentDays);

  let recommended: Priority;
  let reason: ReasonCode;
  if (!hasFocus) {
    if (urgency === 'SOMEDAY' && !urgent) {
      recommended = 'BACKLOG';
      reason = 'SAVE_FOR_LATER';
    } else {
      recommended = 'FOCUS_NOW';
      reason = urgent ? 'URGENT_DEADLINE' : 'FIRST_COURSE';
    }
  } else if (urgent) {
    recommended = 'FOCUS_NOW';
    reason = 'URGENT_REPLACES_FOCUS';
  } else if (urgency === 'SOON' && plan.tier === 'MONTHLY') {
    recommended = 'ACTIVE';
    reason = 'PARALLEL';
  } else {
    recommended = 'BACKLOG';
    reason = plan.tier === 'SINGLE' ? 'SLOT_TAKEN' : 'SAVE_FOR_LATER';
  }
  // The advice must be something the learner can actually pick (a full parallel list falls back to the backlog).
  if (!allowed.includes(recommended)) recommended = allowed.includes('BACKLOG') ? 'BACKLOG' : (allowed[0] ?? 'BACKLOG');
  return { recommended, reason, allowed, swapNeeded: hasFocus && recommended === 'FOCUS_NOW' };
}

export type LockReason = 'NO_PLAN' | 'BACKLOG' | 'NEEDS_MONTHLY' | 'COMPLETED' | 'ARCHIVED';

/** Why a course cannot be learned right now (null = it can). Derived, never stored: access can come back. */
export function lockReasonOf(course: { status: 'ACTIVE' | 'COMPLETED' | 'ARCHIVED'; priority: Priority }, tier: PersonalTier): LockReason | null {
  if (course.status === 'ARCHIVED') return 'ARCHIVED';
  if (course.status === 'COMPLETED') return 'COMPLETED';
  if (tier === 'NONE') return 'NO_PLAN';
  if (course.priority === 'BACKLOG') return 'BACKLOG';
  if (tier === 'SINGLE' && course.priority !== 'FOCUS_NOW') return 'NEEDS_MONTHLY';
  return null;
}

export interface NextStep {
  lessonId: string;
  lessonTitle: string;
  moduleTitle: string;
  /** Lessons still to do in the course. */
  remaining: number;
  /** Days to the deadline (null without one) and the pace that reaches it: lessons per day, one decimal. */
  daysLeft: number | null;
  lessonsPerDay: number | null;
  /** The deadline is today or in the past while lessons remain. */
  behind: boolean;
}

/** The one thing Aia proposes today for the focus course: its first unfinished lesson, with the pace that meets the deadline. */
export function nextStepOf(
  lessons: Array<{ id: string; title: string; moduleTitle: string; completedAt: Date | null }>,
  deadline: Date | null,
  now = new Date()
): NextStep | null {
  const open = lessons.filter((l) => !l.completedAt);
  if (open.length === 0) return null;
  const daysLeft = daysUntil(deadline, now);
  const perDay = daysLeft === null ? null : Math.round((open.length / Math.max(1, daysLeft)) * 10) / 10;
  return {
    lessonId: open[0].id,
    lessonTitle: open[0].title,
    moduleTitle: open[0].moduleTitle,
    remaining: open.length,
    daysLeft,
    lessonsPerDay: perDay,
    behind: daysLeft !== null && daysLeft <= 0,
  };
}
