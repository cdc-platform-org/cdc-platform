/**
 * Weak-points & mastery loop: the before/after fields of a topic, topic snapping, the append-only answer history
 * (one transaction, never an overwrite, one answer per quiz), the queue/progress view, and the queue practice door
 * (ownership, the daily cap after the lesson ended, one round at a time). The database is a mock; no model is called.
 */
const db = {
  $transaction: jest.fn(),
  $queryRaw: jest.fn(),
  $executeRaw: jest.fn(),
  mentorTaskAttempt: { aggregate: jest.fn(), create: jest.fn(), findFirst: jest.fn(), count: jest.fn() },
  mentorTask: { update: jest.fn(), findMany: jest.fn(), count: jest.fn() },
  mentorTopicMastery: { update: jest.fn(), findUnique: jest.fn() },
  mentorLessonSession: { findUnique: jest.fn() },
  mentorRemediation: { count: jest.fn(), findFirst: jest.fn(), create: jest.fn(), update: jest.fn(), deleteMany: jest.fn() },
};
const mockConsume = jest.fn();
jest.mock('../../../lib/prisma', () => ({ prisma: db, Prisma: {} }));
jest.mock('../enrollmentService', () => ({ assertCourseServing: jest.fn(), assertEnrolled: jest.fn() }));
jest.mock('../../courseAgent/progressBridge', () => ({ assertLinkedCourseAccess: jest.fn() }));
jest.mock('../../courseProctoring/eventLog', () => ({ assertLessonNotPaused: jest.fn() }));
jest.mock('../seats/seatAccess', () => ({ requireSeat: jest.fn(async () => ({ tier: 'MENTOR', limits: null })) }));
jest.mock('../usageLimits', () => ({ consumeUsage: (...a: unknown[]) => mockConsume(...a) }));
jest.mock('../lessonRunner', () => ({ loadLessonContext: jest.fn() }));
const mockModel = jest.fn();
jest.mock('../mentorModels', () => ({ jsonWithModel: (...a: unknown[]) => mockModel(...a) }));

import { MASTERY_BAR, MasteryRecord, masteryStatus, nextMasteryRecord, snapTopic } from '../topicMastery';
import { attemptKind, saveAnswer } from '../attemptHistory';
import { buildMasteryView, MasteryInputRow } from '../reinforcementService';
import { practiceWeakTopic, REVIEW_ROUNDS_PER_DAY } from '../remedialService';

const t0 = new Date('2026-12-19T10:00:00Z');
const later = (min: number) => new Date(t0.getTime() + min * 60_000);

describe('topic mastery record (before / after)', () => {
  const at = (min: number) => ({ now: later(min), lessonId: 'L1' });
  it('a wrong first answer keeps the before: first score, when and in which lesson it was missed', () => {
    let m: MasteryRecord = nextMasteryRecord(null, 0, at(0));
    expect(m).toMatchObject({ firstScore: 0, firstFailedAt: later(0), sourceLessonId: 'L1', masteredAt: null, bestScore: 0 });
    m = nextMasteryRecord(m, 90, { now: later(5), lessonId: 'L2' });
    expect(masteryStatus(m)).toBe('PRACTICING');
    m = nextMasteryRecord(m, 100, { now: later(9), lessonId: 'L2' });
    expect(masteryStatus(m)).toBe('MASTERED');
    // the before never moves; mastered is stamped when it happened
    expect(m).toMatchObject({ firstScore: 0, firstFailedAt: later(0), sourceLessonId: 'L1', masteredAt: later(9), bestScore: 100, lastAttemptAt: later(9) });
  });
  it('a relapse keeps the mastered date and reopens the topic; a later re-mastery stamps it again', () => {
    let m = nextMasteryRecord(null, 0, at(0));
    m = nextMasteryRecord(m, 100, at(1));
    m = nextMasteryRecord(m, 100, at(2));
    m = nextMasteryRecord(m, 10, at(3));
    expect(masteryStatus(m)).toBe('WEAK');
    expect(m.masteredAt).toEqual(later(2));
    m = nextMasteryRecord(m, 100, at(4));
    m = nextMasteryRecord(m, 100, at(5));
    expect(m.masteredAt).toEqual(later(5));
  });
  it('a topic never failed is a strength: no failure date, no mastered stamp', () => {
    const m = nextMasteryRecord(null, MASTERY_BAR, at(0));
    expect(masteryStatus(m)).toBe('MASTERED');
    expect(m).toMatchObject({ firstFailedAt: null, sourceLessonId: null, masteredAt: null, firstScore: MASTERY_BAR });
  });
  it('an empty row (created by the lock step) counts as new', () => {
    const empty: MasteryRecord = { attempts: 0, failures: 0, streak: 0, lastScore: null, firstScore: null, bestScore: null, firstFailedAt: null, sourceLessonId: null, masteredAt: null, lastAttemptAt: null };
    expect(nextMasteryRecord(empty, 40, at(0))).toEqual(nextMasteryRecord(null, 40, at(0)));
  });
});

describe('snapTopic', () => {
  const lesson = ['Variables', 'For loops', 'If / else'];
  it('snaps case and punctuation variants to the lesson topic', () => {
    expect(snapTopic('variables', lesson, 'x')).toBe('Variables');
    expect(snapTopic('If/Else!', lesson, 'x')).toBe('If / else');
  });
  it('snaps a longer or shorter spelling when exactly one lesson topic matches', () => {
    expect(snapTopic('Variables in Python', lesson, 'x')).toBe('Variables');
    expect(snapTopic('loops', ['For loops', 'While loops'], 'x')).toBe('loops'); // ambiguous: kept as written
  });
  it('keeps unknown tags and falls back when empty', () => {
    expect(snapTopic('Recursion', lesson, 'x')).toBe('Recursion');
    expect(snapTopic('', lesson, 'Lesson 3')).toBe('Lesson 3');
    expect(snapTopic('Arrays', [], 'x')).toBe('Arrays');
  });
});

describe('attempt history (saveAnswer)', () => {
  const input = {
    taskId: 'T1', enrollmentId: 'E1', lessonId: 'L1', topic: 'Variables', isRemedial: false, answer: 'my answer', attachment: null,
    score: 40, feedback: 'missing x', mistakes: ['x'], gradedBy: 'AI' as const, answerOnce: false,
  };
  beforeEach(() => {
    jest.clearAllMocks();
    db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(db));
    db.mentorTaskAttempt.aggregate.mockResolvedValue({ _max: { attemptNo: 1 } });
    db.mentorTask.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: 'T1', ...data }));
    db.$executeRaw.mockResolvedValue(1);
    db.mentorTaskAttempt.count.mockResolvedValue(0);
  });

  it('a resubmission becomes attempt 2 (RESUBMIT); the first answer row is never touched', async () => {
    db.$queryRaw
      .mockResolvedValueOnce([{ gradedAt: t0 }]) // task lock
      .mockResolvedValueOnce([{ id: 'M1', attempts: 1, failures: 1, streak: 0, lastScore: 20, firstScore: 20, bestScore: 20, firstFailedAt: t0, sourceLessonId: 'L1', masteredAt: null, lastAttemptAt: t0 }]);
    const r = await saveAnswer(input);
    expect(db.mentorTaskAttempt.create).toHaveBeenCalledWith({ data: expect.objectContaining({ taskId: 'T1', attemptNo: 2, kind: 'RESUBMIT', score: 40, answer: 'my answer' }) });
    expect(db.mentorTask.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'T1' } }));
    expect(r.weakSpot).toMatchObject({ topic: 'Variables', status: 'WEAK', masteryId: 'M1' });
    // the before stays: firstScore 20 even though this answer scored 40
    expect(db.mentorTopicMastery.update).toHaveBeenCalledWith({ where: { id: 'M1' }, data: expect.objectContaining({ firstScore: 20, attempts: 2, failures: 2 }) });
    expect(db.mentorTaskAttempt.create.mock.calls.length).toBe(1);
  });

  it('a resubmission of a task already answered above the bar is history only: the streak does not move', async () => {
    db.$queryRaw.mockResolvedValueOnce([{ gradedAt: t0 }]);
    db.mentorTaskAttempt.count.mockResolvedValue(1); // attempt 1 scored >= the bar
    const r = await saveAnswer({ ...input, score: 90 });
    expect(db.mentorTaskAttempt.count).toHaveBeenCalledWith({ where: { taskId: 'T1', attemptNo: { lt: 2 }, score: { gte: MASTERY_BAR } } });
    expect(db.mentorTaskAttempt.create).toHaveBeenCalledWith({ data: expect.objectContaining({ attemptNo: 2, kind: 'RESUBMIT', score: 90 }) });
    expect(db.mentorTopicMastery.update).not.toHaveBeenCalled();
    expect(r.weakSpot).toBeNull();
  });

  it('a quiz is answered once: a second (parallel) answer gets ALREADY_ANSWERED and writes nothing', async () => {
    db.$queryRaw.mockResolvedValueOnce([{ gradedAt: t0 }]);
    await expect(saveAnswer({ ...input, answerOnce: true, gradedBy: 'AUTO_QUIZ' })).rejects.toMatchObject({ status: 409, code: 'ALREADY_ANSWERED' });
    expect(db.mentorTaskAttempt.create).not.toHaveBeenCalled();
    expect(db.mentorTask.update).not.toHaveBeenCalled();
  });

  it('an answer kept for the teacher (no grade) is still history, but does not move the mastery', async () => {
    db.$queryRaw.mockResolvedValueOnce([{ gradedAt: null }]);
    db.mentorTaskAttempt.aggregate.mockResolvedValue({ _max: { attemptNo: null } });
    const r = await saveAnswer({ ...input, score: null, feedback: null, gradedBy: 'NONE' });
    expect(db.mentorTaskAttempt.create).toHaveBeenCalledWith({ data: expect.objectContaining({ attemptNo: 1, kind: 'INITIAL', score: null, gradedBy: 'NONE' }) });
    expect(db.mentorTask.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ gradedAt: null }) }));
    expect(db.mentorTopicMastery.update).not.toHaveBeenCalled();
    expect(r.weakSpot).toBeNull();
  });

  it('labels attempts', () => {
    expect(attemptKind(1, false)).toBe('INITIAL');
    expect(attemptKind(3, false)).toBe('RESUBMIT');
    expect(attemptKind(1, true)).toBe('VARIATION');
  });
});

describe('reinforcement queue / progress view', () => {
  const m = (over: Partial<MasteryInputRow>): MasteryInputRow => ({
    id: 'm', topic: 'T', attempts: 1, failures: 0, streak: 1, lastScore: 100, firstScore: 100, bestScore: 100, firstFailedAt: null, sourceLessonId: null, masteredAt: null, lastAttemptAt: t0, ...over,
  });
  const view = buildMasteryView({
    mastery: [
      m({ id: 'a', topic: 'Strength', firstScore: 90, lastScore: 90 }),
      m({ id: 'b', topic: 'Fixed', attempts: 3, failures: 1, streak: 2, firstScore: 0, lastScore: 100, firstFailedAt: t0, sourceLessonId: 'L1', masteredAt: later(10) }),
      m({ id: 'c', topic: 'Weak', attempts: 2, failures: 2, streak: 0, firstScore: 20, lastScore: 30, firstFailedAt: later(20), sourceLessonId: 'L2' }),
      m({ id: 'd', topic: 'Empty', attempts: 0 }),
    ],
    attempts: [
      { topic: 'Fixed', score: 0, kind: 'INITIAL', createdAt: t0, title: 'What is a fraction?' },
      { topic: 'Fixed', score: 90, kind: 'VARIATION', createdAt: later(5), title: 'New q' },
      { topic: 'Fixed', score: 100, kind: 'VARIATION', createdAt: later(10), title: 'New q2' },
      { topic: 'Weak', score: 20, kind: 'INITIAL', createdAt: later(20), title: 'Q weak' },
      { topic: 'Weak', score: null, kind: 'RESUBMIT', createdAt: later(21), title: 'Q weak' },
      { topic: 'Weak', score: 30, kind: 'RESUBMIT', createdAt: later(22), title: 'Q weak' },
    ],
    lessons: new Map([['L1', { id: 'L1', title: 'Fractions', position: 1 }], ['L2', { id: 'L2', title: 'Decimals', position: 2 }]]),
    reviews: new Map([['Weak', { explanation: 'Why it was wrong...', createdAt: later(23) }]]),
  });

  it('lists the queue first, then topics mastered after a struggle, then strengths; rows without answers are left out', () => {
    expect(view.topics.map((t) => t.topic)).toEqual(['Weak', 'Fixed', 'Strength']);
  });
  it('shows before vs after, the missed questions, the source lesson and the last micro-review', () => {
    const fixed = view.topics.find((t) => t.topic === 'Fixed')!;
    expect(fixed).toMatchObject({ status: 'MASTERED', everWeak: true, firstScore: 0, currentScore: 95, missed: ['What is a fraction?'], sourceLesson: { title: 'Fractions' } });
    expect(fixed.history.map((h) => h.score)).toEqual([0, 90, 100]);
    const weak = view.topics.find((t) => t.topic === 'Weak')!;
    expect(weak.history).toHaveLength(2); // the ungraded (kept for teacher) answer is not a point on the chart
    expect(weak.review?.explanation).toBe('Why it was wrong...');
  });
  it('summarises before vs after over the topics that were ever weak', () => {
    expect(view.summary).toEqual({ weak: 1, practicing: 0, masteredAfterWeak: 1, strong: 1, firstAverage: 10, currentAverage: 60 });
  });
});

describe('practice from the queue', () => {
  const mastery = { id: 'M1', topic: 'T', failures: 1, streak: 0, sourceLessonId: 'L1', enrollmentId: 'E1', enrollment: { id: 'E1', studentId: 'me', courseId: 'C1', active: true } };
  const finished = { id: 'S1', lessonId: 'L1', enrollmentId: 'E1', status: 'COMPLETED', locale: 'ka', enrollment: { studentId: 'me', courseId: 'C1' } };
  const startOfToday = () => { const d = new Date(); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); };
  // count() answers by filter: in-flight reservations (empty explanation) vs today's REVIEW rounds, so a wrong filter fails the test.
  const remediations = (opts: { inFlight: number; reviewToday: number }) =>
    db.mentorRemediation.count.mockImplementation(async ({ where }: { where: { explanation?: string; mode?: string; createdAt?: { gte: Date } } }) => {
      if (where.explanation === '') return opts.inFlight;
      if (where.mode === 'REVIEW' && where.createdAt?.gte.getTime() === startOfToday()) return opts.reviewToday;
      return 0;
    });
  beforeEach(() => {
    jest.clearAllMocks();
    db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(db));
    db.$queryRaw.mockResolvedValue([{ id: 'M1' }]);
    db.mentorTask.findMany.mockResolvedValue([]); // no unanswered round
    db.mentorTask.count.mockResolvedValue(0);
    db.mentorRemediation.create.mockResolvedValue({ id: 'R1' });
    db.mentorRemediation.deleteMany.mockResolvedValue({ count: 1 });
  });
  it('refuses a topic row of another student or another course (no IDOR)', async () => {
    db.mentorTopicMastery.findUnique.mockResolvedValue({ id: 'M1', topic: 'T', failures: 1, streak: 0, sourceLessonId: 'L1', enrollmentId: 'E1', enrollment: { id: 'E1', studentId: 'someone-else', courseId: 'C1', active: true } });
    await expect(practiceWeakTopic('me', 'C1', 'M1')).rejects.toMatchObject({ status: 404 });
    db.mentorTopicMastery.findUnique.mockResolvedValue({ id: 'M1', topic: 'T', failures: 1, streak: 0, sourceLessonId: 'L1', enrollmentId: 'E1', enrollment: { id: 'E1', studentId: 'me', courseId: 'OTHER', active: true } });
    await expect(practiceWeakTopic('me', 'C1', 'M1')).rejects.toMatchObject({ status: 404 });
  });
  it('after the lesson ended, a topic gets at most the daily number of rounds (no AI call beyond it)', async () => {
    db.mentorTopicMastery.findUnique.mockResolvedValue(mastery);
    db.mentorLessonSession.findUnique.mockResolvedValue(finished);
    remediations({ inFlight: 0, reviewToday: REVIEW_ROUNDS_PER_DAY });
    await expect(practiceWeakTopic('me', 'C1', 'M1')).rejects.toMatchObject({ status: 429, code: 'REVIEW_DAILY_LIMIT' });
    expect(db.$queryRaw).toHaveBeenCalled(); // the cap is read under the mastery row lock
    expect(db.mentorRemediation.create).not.toHaveBeenCalled();
    expect(mockConsume).not.toHaveBeenCalled();
  });

  it('a second request while a round is being prepared gets ROUND_IN_PROGRESS (two clicks never pay twice)', async () => {
    db.mentorTopicMastery.findUnique.mockResolvedValue(mastery);
    db.mentorLessonSession.findUnique.mockResolvedValue(finished);
    remediations({ inFlight: 1, reviewToday: 1 });
    await expect(practiceWeakTopic('me', 'C1', 'M1')).rejects.toMatchObject({ status: 409, code: 'ROUND_IN_PROGRESS' });
    expect(mockConsume).not.toHaveBeenCalled();
    expect(mockModel).not.toHaveBeenCalled();
  });

  it('a round that fails after the reservation frees the topic again', async () => {
    db.mentorTopicMastery.findUnique.mockResolvedValue(mastery);
    db.mentorLessonSession.findUnique.mockResolvedValue(finished);
    remediations({ inFlight: 0, reviewToday: 0 });
    mockConsume.mockRejectedValueOnce(Object.assign(new Error('budget'), { status: 429, code: 'MONTHLY_BUDGET' }));
    await expect(practiceWeakTopic('me', 'C1', 'M1')).rejects.toMatchObject({ code: 'MONTHLY_BUDGET' });
    expect(db.mentorRemediation.create).toHaveBeenCalledWith({ data: expect.objectContaining({ explanation: '', mode: 'REVIEW', topic: 'T' }), select: { id: true } });
    expect(db.mentorRemediation.deleteMany).toHaveBeenCalledWith({ where: { id: 'R1', explanation: '' } });
  });
  it('a mastered topic is not practised', async () => {
    db.mentorTopicMastery.findUnique.mockResolvedValue({ id: 'M1', topic: 'T', failures: 1, streak: 2, sourceLessonId: 'L1', enrollmentId: 'E1', enrollment: { id: 'E1', studentId: 'me', courseId: 'C1', active: true } });
    db.mentorLessonSession.findUnique.mockResolvedValue({ id: 'S1', lessonId: 'L1', enrollmentId: 'E1', status: 'COMPLETED', locale: 'ka', enrollment: { studentId: 'me', courseId: 'C1' } });
    await expect(practiceWeakTopic('me', 'C1', 'M1')).rejects.toMatchObject({ code: 'NOT_WEAK' });
  });
});
