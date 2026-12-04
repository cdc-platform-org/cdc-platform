/**
 * Free 7-day learning trial - one per account, no card.
 * Exports: LEARNING_TRIAL_DAYS, TRIAL_DAILY_MENTOR_LIMITS, LearningTrialError, LearningTrialStatus, activateLearningTrial, getLearningTrialStatus.
 *
 * The trial opens ONE published course (chosen when it is activated, usually from the skill-diagnosis screen) and the text-only AI mentor
 * for 7 days. "One account = one trial" is enforced by the database (learning_trials.userId is UNIQUE): clicking twice, switching to another
 * course or activating from another screen can never start a second one - the second insert fails with P2002 and becomes a clean 409.
 * AI cost is bounded by TRIAL_DAILY_MENTOR_LIMITS (no gpt-4o escalation, no avatar / voice) and by the monthly budget ledger
 * (courseMentorAgent/aiCostLedger.ts). When the 7 days end nothing is deleted; the status says EXPIRED and the UI offers the passes.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { checkTrialAbuse, recordTrialNetwork } from '../marketplace/trialAbuseGuard';

export const LEARNING_TRIAL_DAYS = 7;

/** Per-day AI mentor caps while only the trial is active (a paid pass uses the normal limits). 0 escalations = mini model only. */
export const TRIAL_DAILY_MENTOR_LIMITS = { messages: 20, aiCalls: 4, escalations: 0 } as const;

export class LearningTrialError extends Error {
  constructor(public readonly status: number, message: string, public readonly code: string) {
    super(message);
    this.name = 'LearningTrialError';
  }
}

export type LearningTrialState = 'NONE' | 'ACTIVE' | 'EXPIRED';

export interface LearningTrialStatus {
  state: LearningTrialState;
  startedAt: string | null;
  endsAt: string | null;
  /** Whole days left, rounded up (a trial with 5 days and 3 hours left shows 6): 0 when not active. */
  daysLeft: number;
  courseId: string | null;
  /** The account never started a trial. */
  canActivate: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export async function getLearningTrialStatus(userId: string, now = new Date()): Promise<LearningTrialStatus> {
  const trial = await prisma.learningTrial.findUnique({ where: { userId } });
  if (!trial) return { state: 'NONE', startedAt: null, endsAt: null, daysLeft: 0, courseId: null, canActivate: true };
  const active = trial.endsAt > now;
  return {
    state: active ? 'ACTIVE' : 'EXPIRED',
    startedAt: trial.startedAt.toISOString(),
    endsAt: trial.endsAt.toISOString(),
    daysLeft: active ? Math.ceil((trial.endsAt.getTime() - now.getTime()) / DAY_MS) : 0,
    courseId: trial.courseId,
    canActivate: false,
  };
}

export async function activateLearningTrial(userId: string, input: { courseId?: string | null; source?: string | null; ip?: string | null }, now = new Date()): Promise<LearningTrialStatus> {
  const existing = await prisma.learningTrial.findUnique({ where: { userId }, select: { id: true } });
  if (existing) throw new LearningTrialError(409, 'The free trial of this account was already used.', 'TRIAL_ALREADY_USED');

  // Same abuse checks as the AI tool trials (verified email, +tag/dot aliases, network limit).
  const abuse = await checkTrialAbuse({ userId, product: { kind: 'learning' }, ip: input.ip, now });
  if (abuse === 'TRIAL_EMAIL_UNVERIFIED') throw new LearningTrialError(403, 'Please confirm your email address before starting the free trial.', abuse);
  if (abuse === 'TRIAL_ALREADY_USED') throw new LearningTrialError(409, 'The free trial of this account was already used.', abuse);
  if (abuse === 'TRIAL_NETWORK_LIMIT') throw new LearningTrialError(409, 'Too many free trials were started from your network. You can buy a pass right away.', abuse);

  const courseId = input.courseId ?? null;
  if (courseId) {
    const course = await prisma.course.findUnique({ where: { id: courseId }, select: { status: true } });
    if (!course || course.status !== 'PUBLISHED') throw new LearningTrialError(404, 'This course is not available.', 'COURSE_NOT_FOUND');
    const enrolled = await prisma.courseEnrollment.findUnique({ where: { userId_courseId: { userId, courseId } }, select: { id: true } });
    if (enrolled) throw new LearningTrialError(409, 'You already have full access to this course.', 'ALREADY_ENROLLED');
  }

  try {
    await prisma.learningTrial.create({
      data: { userId, courseId, startedAt: now, endsAt: new Date(now.getTime() + LEARNING_TRIAL_DAYS * DAY_MS), source: input.source ? input.source.slice(0, 40) : null },
    });
  } catch (err) {
    // Two clicks at the same time both passed the check above: the unique index lets exactly one of them in.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new LearningTrialError(409, 'The free trial of this account was already used.', 'TRIAL_ALREADY_USED');
    }
    throw err;
  }
  await recordTrialNetwork(userId, input.ip);
  return getLearningTrialStatus(userId, now);
}
