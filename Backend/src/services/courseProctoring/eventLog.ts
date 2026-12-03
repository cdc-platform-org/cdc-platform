/**
 * Course proctoring (Focus Guard) - reading and writing the CourseProctoringEvent log.
 * Exports: ProctoringView, getProctoringView, recordProctoringEvent, assertLessonNotPaused, PROCTORING_PAUSED_CODE.
 *
 * Who is guarded: a learner (enrolled / pass / trial) of a course whose policy is on. Admin-team accounts that preview a
 * course are never logged or paused. The server rejects a lesson id that does not belong to the course, ignores a repeat of
 * the same event within MIN_REPEAT_GAP_MS, ignores counted events while a lesson is already paused and stops storing right
 * clicks after MAX_UNCOUNTED_ROWS, so a script cannot flood the table.
 *
 * State comes from a few indexed queries (latest LIMIT_REACHED, counts) and never from a bounded read of the rows. A report is
 * handled inside one transaction under a per-learner advisory lock, so two reports arriving together (different event types)
 * cannot both write LIMIT_REACHED. The exam is scoped to the CURRENT attempt: only events after the learner's latest finished
 * ExamAttempt count, so a retake does not inherit the previous attempt's warnings or flag.
 * No AI call is made anywhere in this flow.
 */
import { CourseProctoringEventType, Prisma, PrismaClient } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { CourseMentorError } from '../courseMentorAgent/types';
import { resolveCourseAccess } from '../learning/learningAccessService';
import { ProctoringPolicy, proctoringPolicyForMentorCourse, resolveProctoringPolicy } from './policy';
import {
  COUNTED_EVENT_TYPES,
  MAX_UNCOUNTED_ROWS,
  MIN_REPEAT_GAP_MS,
  ProctoringEventKind,
  ProctoringState,
  pausedUntilOf,
  isCountedEvent,
  stateFromAggregates,
} from './state';

export const PROCTORING_PAUSED_CODE = 'PROCTORING_PAUSED';

export type ProctoringContextKind = 'LESSON' | 'EXAM';

export type ProctoringView =
  | { enabled: false }
  | ({ enabled: true; courseId: string; context: ProctoringContextKind; lessonId: string | null; limitReached?: boolean } & ProctoringState);

type Db = PrismaClient | Prisma.TransactionClient;

const COUNTED = COUNTED_EVENT_TYPES as readonly CourseProctoringEventType[];

async function learnerStanding(userId: string, courseId: string): Promise<'ADMIN' | 'LEARNER' | 'NONE'> {
  const [access, user] = await Promise.all([resolveCourseAccess(userId, courseId), prisma.user.findUnique({ where: { id: userId }, select: { adminRole: true } })]);
  if (user?.adminRole) return 'ADMIN';
  return access.allowed ? 'LEARNER' : 'NONE';
}

/** The exam is scoped to the current attempt: nothing before the learner's latest finished attempt counts. */
async function examWindowStart(db: Db, userId: string, courseId: string, context: ProctoringContextKind): Promise<Date | null> {
  if (context !== 'EXAM') return null;
  const last = await db.examAttempt.findFirst({ where: { userId, exam: { courseId } }, orderBy: { completedAt: 'desc' }, select: { completedAt: true } });
  return last?.completedAt ?? null;
}

const laterOf = (a: Date | null, b: Date | null): Date | null => (a && b ? (a > b ? a : b) : a ?? b);

async function loadState(db: Db, policy: ProctoringPolicy, userId: string, context: ProctoringContextKind, lessonId: string | null, now: Date): Promise<ProctoringState> {
  const courseId = policy.courseId;
  const since = await examWindowStart(db, userId, courseId, context);
  const inWindow = since ? { occurredAt: { gt: since } } : {};
  const [rules, lastLimit, flagged] = await Promise.all([
    db.courseProctoringEvent.findFirst({ where: { userId, courseId, context, eventType: 'RULES_ACCEPTED' }, select: { id: true } }),
    db.courseProctoringEvent.findFirst({ where: { userId, courseId, context, lessonId, eventType: 'LIMIT_REACHED', ...inWindow }, orderBy: { occurredAt: 'desc' }, select: { occurredAt: true } }),
    db.courseProctoringEvent.count({ where: { userId, courseId, context, lessonId, eventType: 'LIMIT_REACHED', ...inWindow } }),
  ]);
  const lower = laterOf(since, lastLimit?.occurredAt ?? null);
  const warningsSinceLimit = await db.courseProctoringEvent.count({
    where: { userId, courseId, context, lessonId, eventType: { in: [...COUNTED] }, ...(lower ? { occurredAt: { gt: lower } } : {}) },
  });
  return stateFromAggregates(
    { rulesAccepted: !!rules, lastLimitAt: lastLimit?.occurredAt ?? null, flagged, warningsSinceLimit },
    { maxWarnings: policy.maxWarnings, now, pausesLesson: context === 'LESSON' }
  );
}

async function assertLessonBelongsToCourse(policy: ProctoringPolicy, lessonId: string) {
  const lesson = policy.mentorCourseId ? await prisma.mentorLesson.findFirst({ where: { id: lessonId, courseId: policy.mentorCourseId }, select: { id: true } }) : null;
  if (!lesson) throw new CourseMentorError(404, 'Lesson not found.', 'NOT_FOUND');
}

/** The guard's current state for the learner. `enabled: false` = nothing to show (not guarded, or an admin previewing). */
export async function getProctoringView(userId: string, anyCourseId: string, opts: { context: ProctoringContextKind; lessonId: string | null }): Promise<ProctoringView> {
  const policy = await resolveProctoringPolicy(anyCourseId);
  // An ordinary teacher-made mentor course (or an unknown id) is simply not guarded: the lesson page asks on every open.
  if (!policy?.enabled) return { enabled: false };
  const standing = await learnerStanding(userId, policy.courseId);
  if (standing === 'NONE') throw new CourseMentorError(403, 'Enroll in this course first.', 'NOT_ENROLLED');
  if (standing === 'ADMIN') return { enabled: false };
  const state = await loadState(prisma, policy, userId, opts.context, opts.lessonId, new Date());
  return { enabled: true, courseId: policy.courseId, context: opts.context, lessonId: opts.lessonId, ...state };
}

/** Records one Focus Guard report and returns the recomputed state (what the browser shows as "warning n/max"). */
export async function recordProctoringEvent(
  userId: string,
  anyCourseId: string,
  input: { eventType: Exclude<ProctoringEventKind, 'LIMIT_REACHED'>; context: ProctoringContextKind; lessonId: string | null }
): Promise<ProctoringView> {
  const policy = await resolveProctoringPolicy(anyCourseId);
  if (!policy) throw new CourseMentorError(404, 'Course not found.', 'NOT_FOUND');
  if (!policy.enabled) return { enabled: false };
  const standing = await learnerStanding(userId, policy.courseId);
  if (standing === 'NONE') throw new CourseMentorError(403, 'Enroll in this course first.', 'NOT_ENROLLED');
  if (standing === 'ADMIN') return { enabled: false };

  // The exam has no lesson; a lesson report has to name a real lesson of this course (rules acceptance is course-wide).
  const lessonId = input.context === 'EXAM' ? null : input.lessonId;
  if (lessonId) await assertLessonBelongsToCourse(policy, lessonId);

  const courseId = policy.courseId;
  const { context, eventType } = input;
  const base = { enabled: true as const, courseId, context, lessonId };
  const row = (type: CourseProctoringEventType, at: Date, scoped = true) => ({ userId, courseId, lessonId: scoped ? lessonId : null, context, eventType: type, occurredAt: at });

  return prisma.$transaction(
    async (tx): Promise<ProctoringView> => {
      // One report at a time per learner and course: the checks below and the writes behind them cannot interleave.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`cpe:${userId}:${courseId}:${context}`}))::text AS locked`;
      const now = new Date();
      const before = await loadState(tx, policy, userId, context, lessonId, now);

      if (eventType === 'RULES_ACCEPTED') {
        if (!before.rulesAccepted) await tx.courseProctoringEvent.create({ data: row('RULES_ACCEPTED', now, false) });
        return { ...base, ...before, rulesAccepted: true };
      }

      // While a lesson is paused nothing more is counted (and nothing more is written).
      if (before.paused) return { ...base, ...before };

      const where = { userId, courseId, context, lessonId, eventType };
      const repeat = await tx.courseProctoringEvent.findFirst({ where: { ...where, occurredAt: { gte: new Date(now.getTime() - MIN_REPEAT_GAP_MS) } }, select: { id: true } });
      if (repeat) return { ...base, ...before };

      if (!isCountedEvent(eventType)) {
        // Right clicks are logged for the record but capped, so a script cannot fill the table with them.
        if ((await tx.courseProctoringEvent.count({ where })) >= MAX_UNCOUNTED_ROWS) return { ...base, ...before };
        await tx.courseProctoringEvent.create({ data: row(eventType, now) });
        return { ...base, ...before };
      }

      await tx.courseProctoringEvent.create({ data: row(eventType, now) });
      let after = await loadState(tx, policy, userId, context, lessonId, now);
      let limitReached = false;
      if (after.warnings >= policy.maxWarnings) {
        // Same instant as the report that tripped it: events counted from now on start the next cycle.
        await tx.courseProctoringEvent.create({ data: row('LIMIT_REACHED', now) });
        limitReached = true;
        after = await loadState(tx, policy, userId, context, lessonId, now);
      }
      return { ...base, ...after, limitReached };
    },
    { timeout: 15_000 }
  );
}

/**
 * Called by the AI lesson endpoints (start, chat message, tasks, answers, finish): a paused lesson costs no AI call.
 * Ordinary mentor courses and unguarded courses fall through after one lookup; a guarded one costs one more indexed query.
 */
export async function assertLessonNotPaused(userId: string, mentorCourseId: string, lessonId: string): Promise<void> {
  const policy = await proctoringPolicyForMentorCourse(mentorCourseId);
  if (!policy?.enabled) return;
  const lastLimit = await prisma.courseProctoringEvent.findFirst({
    where: { userId, courseId: policy.courseId, context: 'LESSON', lessonId, eventType: 'LIMIT_REACHED' },
    orderBy: { occurredAt: 'desc' },
    select: { occurredAt: true },
  });
  const until = pausedUntilOf(lastLimit?.occurredAt ?? null, true);
  if (until && until.getTime() > Date.now()) {
    throw new CourseMentorError(423, 'This lesson is paused because the focus rules were broken. Wait for the pause to end - an admin can see the record.', PROCTORING_PAUSED_CODE);
  }
}
