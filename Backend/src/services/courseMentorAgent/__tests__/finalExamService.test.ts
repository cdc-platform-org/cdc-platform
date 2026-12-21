/**
 * Group final exam service with a mocked database (the Focus Guard events live in a small in-memory list): AI-led
 * courses are sent to their own exam, the page states, one extra lesson bank when questions are short, starting an attempt
 * (questions and option order fixed, refused while blocked), the guard (rules start the timer, reports before the rules are
 * ignored, the third warning flags the attempt and never pauses it), and grading the sheet exactly once.
 */
type Ev = { attemptId: string; eventType: string; occurredAt: Date };
let events: Ev[] = [];
const matches = (e: Ev, where: Record<string, unknown>) => {
  if (where.attemptId && e.attemptId !== where.attemptId) return false;
  const type = where.eventType as string | { in: string[] } | undefined;
  if (typeof type === 'string' && e.eventType !== type) return false;
  if (type && typeof type === 'object' && !type.in.includes(e.eventType)) return false;
  const at = where.occurredAt as { gt?: Date; gte?: Date } | undefined;
  if (at?.gt && !(e.occurredAt > at.gt)) return false;
  if (at?.gte && !(e.occurredAt >= at.gte)) return false;
  return true;
};
const db = {
  $transaction: jest.fn(),
  $queryRaw: jest.fn(),
  courseAgentConfig: { findFirst: jest.fn() },
  mentorLesson: { findMany: jest.fn() },
  mentorLessonSession: { findMany: jest.fn() },
  mentorQuestionBank: { findMany: jest.fn() },
  mentorQuestionItem: { findMany: jest.fn() },
  mentorExamAttempt: { findMany: jest.fn(), count: jest.fn(), findFirst: jest.fn(), findUnique: jest.fn(), findUniqueOrThrow: jest.fn(), create: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
  mentorExamEvent: {
    findFirst: jest.fn(async ({ where }: { where: Record<string, unknown> }) => [...events].reverse().find((e) => matches(e, where)) ?? null),
    count: jest.fn(async ({ where }: { where: Record<string, unknown> }) => events.filter((e) => matches(e, where)).length),
    create: jest.fn(async ({ data }: { data: Ev }) => { events.push(data); return data; }),
  },
};
jest.mock('../../../lib/prisma', () => ({ prisma: db }));
jest.mock('../courseService', () => ({ assertTeacherOwnsCourse: jest.fn() }));
const mockGate = jest.fn();
const mockStartBank = jest.fn();
jest.mock('../drillService', () => ({
  drillAccess: jest.fn(async () => ({ enrollment: { id: 'E1' }, seat: { limits: { daily: {} } } })),
  drillLocale: jest.fn(async () => 'ka'),
  readinessFor: (...a: unknown[]) => mockGate(...a),
  startOneMissingBank: (...a: unknown[]) => mockStartBank(...a),
}));

import { getExamAttempt, getFinalExam, recordExamGuardEvent, startFinalExam, submitFinalExam } from '../finalExamService';
import { FINAL_EXAM } from '../finalExam';

const openGate = { open: true, pending: [], mastered: 3, total: 3, notStarted: [] };
const items = Array.from({ length: 10 }, (_, i) => ({ id: `I${i}`, topic: `T${i % 3}`, examOnly: i < 3 }));
const fullItem = (id: string) => ({ id, topic: 'T0', type: 'MCQ', content: { prompt: `Q ${id}`, options: ['a', 'b', 'c', 'd'] }, answerKey: { correct: 1 } });
const attemptRow = (over: Record<string, unknown> = {}) => ({
  id: 'A1', courseId: 'C1', status: 'IN_PROGRESS', startedAt: new Date(), rulesAcceptedAt: new Date(), deadlineAt: new Date(Date.now() + 600_000),
  submittedAt: null, itemIds: ['I0', 'I1'], shownOrders: [[1, 0, 2, 3], [0, 1, 2, 3]], total: 2, flagged: 0, warnings: 0, scorePct: null, passed: null, correctCount: null,
  enrollment: { studentId: 'S1', courseId: 'C1' }, ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  events = [];
  db.$transaction.mockImplementation(async (fn: (tx: typeof db) => unknown) => fn(db));
  db.courseAgentConfig.findFirst.mockResolvedValue(null);
  db.mentorLesson.findMany.mockResolvedValue([{ id: 'L1' }, { id: 'L2' }]);
  db.mentorLessonSession.findMany.mockResolvedValue([{ lessonId: 'L1' }, { lessonId: 'L2' }, { lessonId: 'GONE' }]);
  db.mentorQuestionBank.findMany.mockResolvedValue([{ id: 'B1', lessonId: 'L1', status: 'READY', startedAt: new Date(0), tries: 1 }]);
  db.mentorQuestionItem.findMany.mockImplementation(async (args: { where: { id?: { in: string[] } } }) =>
    args.where.id ? args.where.id.in.map(fullItem) : items);
  db.mentorExamAttempt.findMany.mockResolvedValue([]);
  db.mentorExamAttempt.count.mockResolvedValue(0);
  db.mentorExamAttempt.findFirst.mockResolvedValue(null);
  db.mentorExamAttempt.updateMany.mockResolvedValue({ count: 1 });
  mockGate.mockResolvedValue(openGate);
  mockStartBank.mockResolvedValue({ preparing: false, bankBlocked: null });
});

describe('getFinalExam', () => {
  it('sends an AI-led catalog course to its own exam', async () => {
    db.courseAgentConfig.findFirst.mockResolvedValue({ courseId: 'CAT1' });
    expect(await getFinalExam('S1', 'C1')).toMatchObject({ state: 'CATALOG_EXAM', catalogCourseId: 'CAT1' });
  });

  it('is READY when lessons are done, weak topics repeated and the banks hold enough questions', async () => {
    const view = await getFinalExam('S1', 'C1');
    expect(view).toMatchObject({ state: 'READY', block: null, available: 10, lessons: { done: 2, total: 2 }, rules: { passPct: FINAL_EXAM.passPct } });
    expect(mockStartBank).not.toHaveBeenCalled();
  });

  it('stays LOCKED while weak topics remain, naming the reason', async () => {
    mockGate.mockResolvedValue({ ...openGate, open: false });
    expect(await getFinalExam('S1', 'C1')).toMatchObject({ state: 'LOCKED', block: { code: 'WEAK_TOPICS' } });
  });

  it('with too few questions, writes one more bank for a lesson without one (PREPARING)', async () => {
    db.mentorQuestionItem.findMany.mockResolvedValue(items.slice(0, 3));
    mockStartBank.mockResolvedValue({ preparing: true, bankBlocked: null });
    const view = await getFinalExam('S1', 'C1');
    expect(view.state).toBe('PREPARING');
    expect(mockStartBank).toHaveBeenCalledWith(expect.objectContaining({ courseId: 'C1', lessonIds: ['L2'], locale: 'ka' }));
  });
});

describe('startFinalExam', () => {
  it('fixes the questions and their option order in one attempt', async () => {
    const { attemptId } = await startFinalExam('S1', 'C1');
    const data = db.mentorExamAttempt.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ id: attemptId, enrollmentId: 'E1', courseId: 'C1', total: 10 });
    expect(new Set(data.itemIds).size).toBe(10);
    expect(data.shownOrders).toHaveLength(10);
    expect(data.shownOrders[0]).toHaveLength(4);
    expect(db.$queryRaw).toHaveBeenCalled(); // the per-learner lock
  });

  it('refuses while blocked, and hands back the attempt already open', async () => {
    mockGate.mockResolvedValue({ ...openGate, open: false });
    await expect(startFinalExam('S1', 'C1')).rejects.toMatchObject({ status: 409, code: 'EXAM_WEAK_TOPICS' });
    db.mentorExamAttempt.findMany.mockResolvedValue([attemptRow()]);
    expect(await startFinalExam('S1', 'C1')).toEqual({ attemptId: 'A1' });
    expect(db.mentorExamAttempt.create).not.toHaveBeenCalled();
  });
});

describe('Focus Guard of an attempt', () => {
  it('accepting the rules starts the timer', async () => {
    db.mentorExamAttempt.findUnique.mockResolvedValue(attemptRow({ rulesAcceptedAt: null, deadlineAt: null }));
    db.mentorExamAttempt.findUniqueOrThrow.mockResolvedValue({ id: 'A1', courseId: 'C1', status: 'IN_PROGRESS', rulesAcceptedAt: null });
    const view = await recordExamGuardEvent('S1', 'A1', 'RULES_ACCEPTED');
    expect(view).toMatchObject({ enabled: true, context: 'EXAM', rulesAccepted: true, paused: false });
    const data = db.mentorExamAttempt.update.mock.calls[0][0].data;
    expect(data.deadlineAt.getTime() - data.rulesAcceptedAt.getTime()).toBe(FINAL_EXAM.minutes * 60_000);
  });

  it('ignores reports before the rules; the third warning flags the attempt, the timer keeps running', async () => {
    db.mentorExamAttempt.findUnique.mockResolvedValue(attemptRow());
    db.mentorExamAttempt.findUniqueOrThrow.mockResolvedValue({ id: 'A1', courseId: 'C1', status: 'IN_PROGRESS', rulesAcceptedAt: null });
    await recordExamGuardEvent('S1', 'A1', 'TAB_HIDDEN');
    expect(events).toHaveLength(0);

    db.mentorExamAttempt.findUniqueOrThrow.mockResolvedValue({ id: 'A1', courseId: 'C1', status: 'IN_PROGRESS', rulesAcceptedAt: new Date() });
    await recordExamGuardEvent('S1', 'A1', 'TAB_HIDDEN');
    const repeat = await recordExamGuardEvent('S1', 'A1', 'TAB_HIDDEN'); // same incident (blur + hidden fire together)
    expect(repeat.warnings).toBe(1);
    await recordExamGuardEvent('S1', 'A1', 'COPY_ATTEMPT');
    const third = await recordExamGuardEvent('S1', 'A1', 'SCREENSHOT_KEY');
    expect(third).toMatchObject({ limitReached: true, flagged: 1, warnings: 0, paused: false });
    expect(events.map((e) => e.eventType)).toEqual(['TAB_HIDDEN', 'COPY_ATTEMPT', 'SCREENSHOT_KEY', 'LIMIT_REACHED']);
    expect(db.mentorExamAttempt.update).toHaveBeenLastCalledWith({ where: { id: 'A1' }, data: { warnings: { increment: 1 }, flagged: 1 } });
  });

  it("someone else's attempt is not found", async () => {
    db.mentorExamAttempt.findUnique.mockResolvedValue(attemptRow({ enrollment: { studentId: 'OTHER', courseId: 'C1' } }));
    await expect(recordExamGuardEvent('S1', 'A1', 'TAB_HIDDEN')).rejects.toMatchObject({ status: 404 });
  });
});

describe('questions and the answer sheet', () => {
  it('shows no question before the rules, and never the key', async () => {
    db.mentorExamAttempt.findUnique.mockResolvedValue(attemptRow({ rulesAcceptedAt: null }));
    await expect(getExamAttempt('S1', 'A1')).rejects.toMatchObject({ code: 'EXAM_RULES_FIRST' });
    db.mentorExamAttempt.findUnique.mockResolvedValue(attemptRow());
    const view = await getExamAttempt('S1', 'A1');
    expect(view.questions[0]).toMatchObject({ itemId: 'I0', options: ['b', 'a', 'c', 'd'] });
    expect(JSON.stringify(view)).not.toContain('answerKey');
    // getExamAttempt returns a union: a finished attempt has a result and no timer, an open one has
    // result null and remainingMs. Narrow on result so the timer is typed (and the test fails if the branch is wrong).
    if (view.result !== null) throw new Error(`expected an open attempt, got status ${view.status}`);
    expect(view.remainingMs).toBeGreaterThan(0);
  });

  it('grades the sheet once, in display terms', async () => {
    db.mentorExamAttempt.findUnique.mockResolvedValue(attemptRow());
    // I0 shown as [1, 0, 2, 3]: the key (stored 1) is displayed first; I1 unchanged: stored 1 is displayed second.
    const res = await submitFinalExam('S1', 'A1', { answers: [{ itemId: 'I0', answer: { choice: 0 } }, { itemId: 'I1', answer: { choice: 3 } }] });
    expect(res).toMatchObject({ correct: 1, total: 2, scorePct: 50, passed: false });
    expect(db.mentorExamAttempt.updateMany.mock.calls[0][0]).toMatchObject({ where: { id: 'A1', status: 'IN_PROGRESS' }, data: { status: 'SUBMITTED', scorePct: 50, passed: false } });
    db.mentorExamAttempt.updateMany.mockResolvedValue({ count: 0 }); // a second click
    await expect(submitFinalExam('S1', 'A1', { answers: [] })).rejects.toMatchObject({ code: 'EXAM_FINISHED' });
  });

  it('a sheet after the deadline and its grace closes the attempt as expired', async () => {
    db.mentorExamAttempt.findUnique.mockResolvedValue(attemptRow({ deadlineAt: new Date(Date.now() - FINAL_EXAM.graceMs - 5000) }));
    await expect(submitFinalExam('S1', 'A1', { answers: [] })).rejects.toMatchObject({ code: 'EXAM_EXPIRED' });
    expect(db.mentorExamAttempt.updateMany.mock.calls[0][0]).toMatchObject({ data: { status: 'EXPIRED', scorePct: 0, passed: false } });
  });
});
