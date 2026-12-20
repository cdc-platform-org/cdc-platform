/**
 * Group final exam — the learner's exam page and the teacher's results. Questions come from the shared lesson banks and
 * are graded by code (finalExam.ts / drillEngine.ts): an exam costs no model call. The only possible AI cost is writing a
 * missing lesson bank (one per request, startOneMissingBank) when the banks hold fewer than FINAL_EXAM.minQuestions.
 * Exports: getFinalExam, startFinalExam, getExamAttempt, getExamGuard, recordExamGuardEvent, submitFinalExam,
 * examGuardEventSchema, examSubmitSchema, listFinalExamResults, FinalExamView.
 *
 * Opens when every lesson is done and the "repeat your weak topics" gate is open (drillService.readinessFor). Always under
 * the Focus Guard: rules first (accepting them starts the timer), browser signals logged per attempt with the catalog
 * guard's rules (courseProctoring/state.ts); reaching the limit flags the attempt for the teacher, the timer keeps running.
 * AI-led catalog courses have their own exam (/courses/:id/exam) and are sent there. Off unless MENTOR_DRILL_ENABLED=true.
 */
import { randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { CourseMentorError } from './types';
import { assertTeacherOwnsCourse } from './courseService';
import { drillAccess, drillLocale, readinessFor, startOneMissingBank } from './drillService';
import { presentContent, shuffleOrder, type DrillAnswer, type DrillContent, type DrillItemType, type DrillKey } from './drillEngine';
import { FINAL_EXAM, examGuardState, examTiming, gradeExam, pickExamItems, startBlock, type ExamGuardAggregates, type StartBlock } from './finalExam';
import { COUNTED_EVENT_TYPES, MAX_UNCOUNTED_ROWS, MIN_REPEAT_GAP_MS, isCountedEvent, type ProctoringEventKind } from '../courseProctoring/state';

type Db = typeof prisma | Prisma.TransactionClient;

const RECENT_ATTEMPTS = 5;

export interface FinalExamView {
  state: 'CATALOG_EXAM' | 'IN_PROGRESS' | 'READY' | 'LOCKED' | 'PASSED' | 'PREPARING';
  catalogCourseId: string | null;
  block: StartBlock | null;
  gate: Awaited<ReturnType<typeof readinessFor>> | null;
  lessons: { done: number; total: number };
  available: number;
  bankBlocked: string | null;
  attempts: { id: string; status: string; scorePct: number | null; passed: boolean | null; flagged: number; startedAt: string; submittedAt: string | null }[];
  rules: { questions: number; minutes: number; passPct: number; maxWarnings: number; retakeHours: number };
}

const RULES = { questions: FINAL_EXAM.questions, minutes: FINAL_EXAM.minutes, passPct: FINAL_EXAM.passPct, maxWarnings: FINAL_EXAM.maxWarnings, retakeHours: FINAL_EXAM.retakeHours };

/** An IN_PROGRESS attempt whose time (plus grace) is over is closed as EXPIRED with what it has: nothing was sent, 0 %. */
async function closeIfExpired<T extends { id: string; status: string; deadlineAt: Date | null }>(attempt: T, now = new Date()): Promise<T> {
  if (attempt.status !== 'IN_PROGRESS' || !examTiming(attempt.deadlineAt, now).expired) return attempt;
  await prisma.mentorExamAttempt.updateMany({
    where: { id: attempt.id, status: 'IN_PROGRESS' },
    data: { status: 'EXPIRED', submittedAt: attempt.deadlineAt, correctCount: 0, scorePct: 0, passed: false },
  });
  // The copy says what the row now says, so a just-expired attempt starts the retake wait in this same request.
  return { ...attempt, status: 'EXPIRED', submittedAt: attempt.deadlineAt, correctCount: 0, scorePct: 0, passed: false };
}

// An AI-led catalog course (CourseAgentConfig) has its own exam at /courses/:id/exam: its id, or null.
async function catalogCourseOf(courseId: string): Promise<string | null> {
  const agent = await prisma.courseAgentConfig.findFirst({ where: { mentorCourseId: courseId }, select: { courseId: true } });
  return agent?.courseId ?? null;
}

// Everything the page and the start check need, read once (access already checked by the caller).
async function examContext(enrollmentId: string, courseId: string) {
  const [gate, lessons, completed, locale] = await Promise.all([
    readinessFor(enrollmentId, courseId),
    prisma.mentorLesson.findMany({ where: { courseId }, orderBy: { position: 'asc' }, select: { id: true } }),
    prisma.mentorLessonSession.findMany({ where: { enrollmentId, status: 'COMPLETED' }, distinct: ['lessonId'], select: { lessonId: true } }),
    drillLocale(courseId),
  ]);
  // Lessons of the course as it is now (a session of a lesson deleted since does not count).
  const lessonIds = new Set(lessons.map((l) => l.id));
  const done = completed.filter((c) => lessonIds.has(c.lessonId)).length;
  const banks = await prisma.mentorQuestionBank.findMany({ where: { courseId, locale }, select: { id: true, lessonId: true, status: true, startedAt: true, tries: true } });
  const ready = banks.filter((b) => b.status === 'READY').map((b) => b.id);
  const pool = ready.length
    ? await prisma.mentorQuestionItem.findMany({ where: { bankId: { in: ready }, status: 'ACTIVE' }, select: { id: true, topic: true, examOnly: true } })
    : [];
  const now = new Date();
  const recent = await prisma.mentorExamAttempt.findMany({ where: { enrollmentId }, orderBy: { startedAt: 'desc' }, take: RECENT_ATTEMPTS });
  const attempts = await Promise.all(recent.map((a) => closeIfExpired(a, now)));
  const passed = await prisma.mentorExamAttempt.count({ where: { enrollmentId, passed: true } });
  const lastFailed = attempts.find((a) => a.status !== 'IN_PROGRESS' && a.passed === false);
  const block = startBlock({
    inProgressId: attempts.find((a) => a.status === 'IN_PROGRESS')?.id ?? null,
    passed: passed > 0,
    lastFailedAt: lastFailed ? lastFailed.submittedAt ?? lastFailed.startedAt : null,
    gateOpen: gate.open,
    lessonsDone: done,
    lessonsTotal: lessons.length,
    available: pool.length,
    now,
  });
  return { gate, lessons, done, locale, banks, pool, attempts, block };
}

export async function getFinalExam(studentId: string, courseId: string): Promise<FinalExamView> {
  const { enrollment, seat } = await drillAccess(studentId, courseId);
  const catalogCourseId = await catalogCourseOf(courseId);
  if (catalogCourseId) {
    return { state: 'CATALOG_EXAM', catalogCourseId, block: null, gate: null, lessons: { done: 0, total: 0 }, available: 0, bankBlocked: null, attempts: [], rules: RULES };
  }
  const ctx = await examContext(enrollment.id, courseId);
  // Too few questions in the banks: write one more lesson bank per visit (lessons without a ready bank, in course order).
  let preparing = false;
  let bankBlocked: string | null = null;
  if (ctx.block?.code === 'NOT_ENOUGH_QUESTIONS') {
    const readyLessons = new Set(ctx.banks.filter((b) => b.status === 'READY').map((b) => b.lessonId));
    const started = await startOneMissingBank({
      studentId, courseId, lessonIds: ctx.lessons.map((l) => l.id).filter((id) => !readyLessons.has(id)), banks: ctx.banks, locale: ctx.locale, usage: { tier: seat.limits },
    });
    ({ preparing, bankBlocked } = started);
  }
  const state: FinalExamView['state'] = !ctx.block ? 'READY'
    : ctx.block.code === 'IN_PROGRESS' ? 'IN_PROGRESS'
    : ctx.block.code === 'PASSED' ? 'PASSED'
    : preparing ? 'PREPARING'
    : 'LOCKED';
  return {
    state,
    catalogCourseId: null,
    block: ctx.block,
    gate: ctx.gate,
    lessons: { done: ctx.done, total: ctx.lessons.length },
    available: ctx.pool.length,
    bankBlocked,
    attempts: ctx.attempts.map((a) => ({ id: a.id, status: a.status, scorePct: a.scorePct, passed: a.passed, flagged: a.flagged, startedAt: a.startedAt.toISOString(), submittedAt: a.submittedAt?.toISOString() ?? null })),
    rules: RULES,
  };
}

/** Creates an attempt: the questions are fixed now (and their option order), the timer starts when the rules are accepted. */
export async function startFinalExam(studentId: string, courseId: string): Promise<{ attemptId: string }> {
  const { enrollment } = await drillAccess(studentId, courseId);
  const catalogCourseId = await catalogCourseOf(courseId);
  if (catalogCourseId) throw new CourseMentorError(409, 'This course has its own final exam.', 'CATALOG_EXAM', { catalogCourseId });
  const ctx = await examContext(enrollment.id, courseId);
  if (ctx.block?.code === 'IN_PROGRESS') return { attemptId: ctx.block.attemptId };
  if (ctx.block) throw new CourseMentorError(409, 'The final exam is not open yet.', `EXAM_${ctx.block.code}`);

  const attemptId = randomUUID();
  const itemIds = pickExamItems(ctx.pool, FINAL_EXAM.questions, attemptId);
  const items = await prisma.mentorQuestionItem.findMany({ where: { id: { in: itemIds } }, select: { id: true, type: true, content: true, answerKey: true } });
  const byId = new Map(items.map((i) => [i.id, i]));
  const kept = itemIds.filter((id) => byId.has(id));
  const shownOrders = kept.map((id) => {
    const item = byId.get(id)!;
    return shuffleOrder(item.type as DrillItemType, item.content as unknown as DrillContent, item.answerKey as unknown as DrillKey, `${attemptId}:${id}`);
  });
  const enrollmentId = enrollment.id;
  await prisma.$transaction(async (tx) => {
    // One attempt at a time per learner: two clicks on "start" create one attempt.
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`mfe:${enrollmentId}`}))::text AS locked`;
    const open = await tx.mentorExamAttempt.findFirst({ where: { enrollmentId, status: 'IN_PROGRESS' }, select: { id: true } });
    if (open) throw new CourseMentorError(409, 'An attempt is already open.', 'EXAM_IN_PROGRESS', { attemptId: open.id });
    await tx.mentorExamAttempt.create({
      data: { id: attemptId, enrollmentId, courseId, itemIds: kept, shownOrders: shownOrders as unknown as Prisma.InputJsonValue, total: kept.length },
    });
  });
  return { attemptId };
}

// The learner's own attempt (an id of someone else's attempt is simply "not found").
async function ownAttempt(studentId: string, attemptId: string) {
  const attempt = await prisma.mentorExamAttempt.findUnique({ where: { id: attemptId }, include: { enrollment: { select: { studentId: true, courseId: true } } } });
  if (!attempt || attempt.enrollment.studentId !== studentId) throw new CourseMentorError(404, 'Exam attempt not found.', 'NOT_FOUND');
  await drillAccess(studentId, attempt.enrollment.courseId);
  return closeIfExpired(attempt);
}

async function guardAggregates(db: Db, attempt: { id: string; rulesAcceptedAt: Date | null }): Promise<ExamGuardAggregates> {
  const lastLimit = await db.mentorExamEvent.findFirst({ where: { attemptId: attempt.id, eventType: 'LIMIT_REACHED' }, orderBy: { occurredAt: 'desc' }, select: { occurredAt: true } });
  const [flagged, warningsSinceLimit] = await Promise.all([
    db.mentorExamEvent.count({ where: { attemptId: attempt.id, eventType: 'LIMIT_REACHED' } }),
    db.mentorExamEvent.count({ where: { attemptId: attempt.id, eventType: { in: [...COUNTED_EVENT_TYPES] }, ...(lastLimit ? { occurredAt: { gt: lastLimit.occurredAt } } : {}) } }),
  ]);
  return { rulesAccepted: !!attempt.rulesAcceptedAt, lastLimitAt: lastLimit?.occurredAt ?? null, flagged, warningsSinceLimit };
}

const guardView = (attempt: { id: string; courseId: string }, agg: ExamGuardAggregates, limitReached = false) =>
  ({ enabled: true as const, courseId: attempt.courseId, context: 'EXAM' as const, lessonId: null, ...examGuardState(agg, new Date()), ...(limitReached ? { limitReached } : {}) });

export async function getExamGuard(studentId: string, attemptId: string) {
  const attempt = await ownAttempt(studentId, attemptId);
  return guardView(attempt, await guardAggregates(prisma, attempt));
}

export const examGuardEventSchema = z.object({
  eventType: z.enum(['RULES_ACCEPTED', 'TAB_HIDDEN', 'WINDOW_BLUR', 'SCREENSHOT_KEY', 'COPY_ATTEMPT', 'PASTE_ATTEMPT', 'CUT_ATTEMPT', 'CONTEXT_MENU']),
});

/**
 * One Focus Guard report of the attempt, under a per-attempt advisory lock (two reports at once cannot both write
 * LIMIT_REACHED). RULES_ACCEPTED starts the timer. Reports on a finished attempt, or before the rules, change nothing.
 */
export async function recordExamGuardEvent(studentId: string, attemptId: string, eventType: Exclude<ProctoringEventKind, 'LIMIT_REACHED'>) {
  const attempt = await ownAttempt(studentId, attemptId);
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`mfe-guard:${attemptId}`}))::text AS locked`;
    const row = await tx.mentorExamAttempt.findUniqueOrThrow({ where: { id: attemptId }, select: { id: true, courseId: true, status: true, rulesAcceptedAt: true } });
    const now = new Date();
    if (eventType === 'RULES_ACCEPTED') {
      if (!row.rulesAcceptedAt && row.status === 'IN_PROGRESS') {
        await tx.mentorExamAttempt.update({ where: { id: attemptId }, data: { rulesAcceptedAt: now, deadlineAt: new Date(now.getTime() + FINAL_EXAM.minutes * 60_000) } });
        return guardView(row, await guardAggregates(tx, { ...row, rulesAcceptedAt: now }));
      }
      return guardView(row, await guardAggregates(tx, row));
    }
    const before = await guardAggregates(tx, row);
    if (row.status !== 'IN_PROGRESS' || !row.rulesAcceptedAt) return guardView(row, before);
    const repeat = await tx.mentorExamEvent.findFirst({ where: { attemptId, eventType, occurredAt: { gte: new Date(now.getTime() - MIN_REPEAT_GAP_MS) } }, select: { id: true } });
    if (repeat) return guardView(row, before);
    if (!isCountedEvent(eventType)) {
      // Right clicks are blocked in the browser and kept for the record, capped so a script cannot flood the table.
      if ((await tx.mentorExamEvent.count({ where: { attemptId, eventType } })) < MAX_UNCOUNTED_ROWS) await tx.mentorExamEvent.create({ data: { attemptId, eventType, occurredAt: now } });
      return guardView(row, before);
    }
    await tx.mentorExamEvent.create({ data: { attemptId, eventType, occurredAt: now } });
    let after = await guardAggregates(tx, row);
    let limitReached = false;
    if (after.warningsSinceLimit >= FINAL_EXAM.maxWarnings) {
      await tx.mentorExamEvent.create({ data: { attemptId, eventType: 'LIMIT_REACHED', occurredAt: now } });
      limitReached = true;
      after = await guardAggregates(tx, row);
    }
    await tx.mentorExamAttempt.update({ where: { id: attemptId }, data: { warnings: { increment: 1 }, flagged: after.flagged } });
    return guardView(row, after, limitReached);
  }, { timeout: 15_000 });
}

/** The questions while the attempt runs (after the rules), the result once it is over. Never a key. */
export async function getExamAttempt(studentId: string, attemptId: string) {
  const attempt = await ownAttempt(studentId, attemptId);
  if (attempt.status === 'IN_PROGRESS' && !attempt.rulesAcceptedAt) throw new CourseMentorError(409, 'Accept the exam rules first.', 'EXAM_RULES_FIRST');
  const base = { attemptId: attempt.id, courseId: attempt.courseId, status: attempt.status, total: attempt.total };
  if (attempt.status !== 'IN_PROGRESS') {
    return { ...base, result: { scorePct: attempt.scorePct ?? 0, passed: !!attempt.passed, correct: attempt.correctCount ?? 0, flagged: attempt.flagged, passPct: FINAL_EXAM.passPct }, questions: [] };
  }
  const items = await prisma.mentorQuestionItem.findMany({ where: { id: { in: attempt.itemIds } }, select: { id: true, topic: true, type: true, content: true } });
  const byId = new Map(items.map((i) => [i.id, i]));
  const orders = attempt.shownOrders as unknown as number[][];
  const questions = attempt.itemIds.flatMap((id, i) => {
    const item = byId.get(id);
    if (!item) return []; // a question deleted since (its lesson was removed): it is simply not asked
    return [{ itemId: id, topic: item.topic, type: item.type as DrillItemType, ...presentContent(item.type as DrillItemType, item.content as unknown as DrillContent, orders[i] ?? []) }];
  });
  return { ...base, remainingMs: examTiming(attempt.deadlineAt, new Date()).remainingMs, result: null, questions };
}

const displayAnswer = z.object({
  choice: z.number().int().min(0).max(10).optional(),
  text: z.string().max(200).optional(),
  order: z.array(z.number().int().min(0).max(10)).max(10).optional(),
  pairs: z.array(z.number().int().min(0).max(10)).max(10).optional(),
});
export const examSubmitSchema = z.object({ answers: z.array(z.object({ itemId: z.string().min(1).max(64), answer: displayAnswer })).max(60) });

/** Grades the sheet once (row lock); a sheet after the deadline + grace closes the attempt as EXPIRED instead. */
export async function submitFinalExam(studentId: string, attemptId: string, input: z.infer<typeof examSubmitSchema>) {
  const attempt = await ownAttempt(studentId, attemptId);
  if (attempt.status === 'EXPIRED') throw new CourseMentorError(409, 'The time of this attempt is over.', 'EXAM_EXPIRED');
  if (attempt.status !== 'IN_PROGRESS') throw new CourseMentorError(409, 'This attempt is already finished.', 'EXAM_FINISHED');
  if (!attempt.rulesAcceptedAt) throw new CourseMentorError(409, 'Accept the exam rules first.', 'EXAM_RULES_FIRST');
  const items = await prisma.mentorQuestionItem.findMany({ where: { id: { in: attempt.itemIds } }, select: { id: true, topic: true, type: true, answerKey: true } });
  const byId = new Map(items.map((i) => [i.id, i]));
  const orders = attempt.shownOrders as unknown as number[][];
  const questions = attempt.itemIds.flatMap((id, i) => {
    const item = byId.get(id);
    return item ? [{ itemId: id, topic: item.topic, type: item.type as DrillItemType, key: item.answerKey as unknown as DrillKey, shownOrder: orders[i] ?? [] }] : [];
  });
  const graded = gradeExam(questions, new Map(input.answers.map((a) => [a.itemId, a.answer as DrillAnswer])));
  const now = new Date();
  const done = await prisma.mentorExamAttempt.updateMany({
    where: { id: attemptId, status: 'IN_PROGRESS' },
    data: {
      status: 'SUBMITTED', submittedAt: now, answers: graded.answers as unknown as Prisma.InputJsonValue,
      correctCount: graded.correct, scorePct: graded.scorePct, passed: graded.passed, total: graded.total,
    },
  });
  if (done.count !== 1) throw new CourseMentorError(409, 'This attempt is already finished.', 'EXAM_FINISHED');
  return { attemptId, scorePct: graded.scorePct, passed: graded.passed, correct: graded.correct, total: graded.total, passPct: FINAL_EXAM.passPct, flagged: attempt.flagged, topics: graded.topics };
}

/** Teacher: every attempt of the group, newest first, with the Focus Guard flags to review. */
export async function listFinalExamResults(teacherId: string, courseId: string) {
  await assertTeacherOwnsCourse(teacherId, courseId);
  const rows = await prisma.mentorExamAttempt.findMany({
    where: { courseId },
    orderBy: { startedAt: 'desc' },
    take: 500,
    select: {
      id: true, status: true, scorePct: true, passed: true, warnings: true, flagged: true, startedAt: true, submittedAt: true, total: true, correctCount: true,
      enrollment: { select: { student: { select: { id: true, name: true, email: true } } } },
    },
  });
  return {
    passPct: FINAL_EXAM.passPct,
    attempts: rows.map(({ enrollment, ...a }) => ({ ...a, student: enrollment.student, startedAt: a.startedAt.toISOString(), submittedAt: a.submittedAt?.toISOString() ?? null })),
  };
}
