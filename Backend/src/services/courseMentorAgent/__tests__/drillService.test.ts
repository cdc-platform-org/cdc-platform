/**
 * Mastery Drill service with a mocked database: the feature switch, the states of the drill page (DONE / QUESTION /
 * PREPARING / NO_BANK with the AI-practice fallback), one bank call per request at most, an answer graded through the
 * stored display order (once: a second answer to a closed question is refused), the topic-mastery update with the
 * question key, and "explain it differently" (locked before 3 misses, served from the cache without a model call).
 */
const db = {
  $transaction: jest.fn(),
  $queryRaw: jest.fn(),
  mentorTopicMastery: { findMany: jest.fn() },
  mentorLesson: { findMany: jest.fn() },
  mentorCourse: { findUnique: jest.fn() },
  mentorQuestionBank: { findMany: jest.fn() },
  mentorQuestionItem: { findMany: jest.fn(), findUnique: jest.fn(), findUniqueOrThrow: jest.fn(), update: jest.fn() },
  mentorDrillCard: { findFirst: jest.fn(), findMany: jest.fn(), update: jest.fn(), upsert: jest.fn() },
  mentorDrillAttempt: { findMany: jest.fn(), create: jest.fn() },
  mentorExplanationCache: { findUnique: jest.fn(), upsert: jest.fn() },
};
jest.mock('../../../lib/prisma', () => ({ prisma: db }));
jest.mock('../enrollmentService', () => ({ assertCourseServing: jest.fn(), assertEnrolled: jest.fn(async () => ({ id: 'E1' })) }));
jest.mock('../../courseAgent/progressBridge', () => ({ assertLinkedCourseAccess: jest.fn() }));
jest.mock('../seats/seatAccess', () => ({ requireSeat: jest.fn(async () => ({ tier: 'MENTOR', limits: { daily: {} } })) }));
const mockConsume = jest.fn();
jest.mock('../usageLimits', () => ({ consumeUsage: (...a: unknown[]) => mockConsume(...a) }));
const mockModel = jest.fn();
jest.mock('../mentorModels', () => ({ jsonWithModel: (...a: unknown[]) => mockModel(...a) }));
jest.mock('../lessonRunner', () => ({ SAFE_LOCALES: ['ka', 'en'] }));
const mockRecord = jest.fn();
jest.mock('../topicMastery', () => ({ ...jest.requireActual('../topicMastery'), recordTopicAttempt: (...a: unknown[]) => mockRecord(...a) }));
const mockClaim = jest.fn();
const mockWrite = jest.fn();
const mockRelease = jest.fn();
jest.mock('../drillBank', () => ({
  ...jest.requireActual('../drillBank'),
  claimBank: (...a: unknown[]) => mockClaim(...a),
  writeBank: (...a: unknown[]) => mockWrite(...a),
  releaseClaim: (...a: unknown[]) => mockRelease(...a),
}));

import { answerDrill, explainDifferently, getDrill } from '../drillService';
import { CourseMentorError } from '../types';

const weak = { id: 'M1', topic: 'Loops', attempts: 2, failures: 2, streak: 0, requiredStreak: 3, masteryScore: 20, streakItemIds: [], firstFailedAt: new Date(), sourceLessonId: 'L1' };
const mastered = { ...weak, id: 'M2', topic: 'Variables', failures: 1, streak: 3, masteryScore: 90 };

beforeEach(() => {
  jest.clearAllMocks();
  process.env.MENTOR_DRILL_ENABLED = 'true';
  db.$transaction.mockImplementation(async (fn: (tx: typeof db) => unknown) => fn(db));
  db.mentorLesson.findMany.mockResolvedValue([{ id: 'L1', topics: ['Loops', 'Variables', 'Functions'] }]);
  db.mentorCourse.findUnique.mockResolvedValue({ teachingLocale: 'ka' });
  db.mentorDrillCard.findFirst.mockResolvedValue(null);
  db.mentorDrillCard.findMany.mockResolvedValue([]);
  db.mentorDrillAttempt.findMany.mockResolvedValue([]);
  db.mentorQuestionBank.findMany.mockResolvedValue([{ id: 'B1', lessonId: 'L1', status: 'READY', startedAt: new Date(0), tries: 1 }]);
  db.mentorQuestionItem.findMany.mockResolvedValue([{ id: 'I1', topic: 'Loops' }, { id: 'I2', topic: 'Loops' }]);
  db.mentorQuestionItem.findUniqueOrThrow.mockResolvedValue({ id: 'I1', topic: 'Loops', type: 'MCQ', content: { prompt: 'Q?', options: ['a', 'b', 'c', 'd'] }, answerKey: { correct: 2 } });
  mockRecord.mockResolvedValue({ topic: 'Loops', status: 'PRACTICING', streak: 1, masteryId: 'M1', requiredStreak: 3, masteryScore: 52 });
});

describe('getDrill', () => {
  it('is off unless MENTOR_DRILL_ENABLED=true', async () => {
    process.env.MENTOR_DRILL_ENABLED = '';
    await expect(getDrill('S1', 'C1')).rejects.toMatchObject({ status: 404, code: 'DRILL_DISABLED' });
  });

  it('DONE with an open gate when no answered topic is weak; unanswered topics are listed', async () => {
    db.mentorTopicMastery.findMany.mockResolvedValue([mastered]);
    const view = await getDrill('S1', 'C1');
    expect(view).toMatchObject({ state: 'DONE', question: null, gate: { open: true, notStarted: ['Loops', 'Functions'] } });
    expect(mockClaim).not.toHaveBeenCalled();
  });

  it('serves a question from the bank without the key, and remembers the shown order on the card', async () => {
    db.mentorTopicMastery.findMany.mockResolvedValue([weak, mastered]);
    const view = await getDrill('S1', 'C1');
    expect(view.state).toBe('QUESTION');
    expect(view.gate.open).toBe(false);
    expect(view.question).toMatchObject({ itemId: 'I1', topic: 'Loops', type: 'MCQ', prompt: 'Q?' });
    expect(JSON.stringify(view)).not.toContain('answerKey');
    expect([...view.question!.options!].sort()).toEqual(['a', 'b', 'c', 'd']);
    const card = db.mentorDrillCard.upsert.mock.calls[0][0];
    expect(card.create).toMatchObject({ enrollmentId: 'E1', itemId: 'I1', topic: 'Loops' });
    expect(card.create.shownOrder).toHaveLength(4);
    expect(card.create.openedAt).toBeInstanceOf(Date);
    expect(mockModel).not.toHaveBeenCalled();
  });

  it('gives the open question back unchanged on a reload', async () => {
    db.mentorTopicMastery.findMany.mockResolvedValue([weak]);
    db.mentorDrillCard.findFirst.mockResolvedValue({ id: 'K1', shownOrder: [3, 2, 1, 0], item: { id: 'I2', topic: 'Loops', type: 'MCQ', content: { prompt: 'Q2', options: ['a', 'b', 'c', 'd'] } } });
    const view = await getDrill('S1', 'C1');
    expect(view.question).toMatchObject({ itemId: 'I2', options: ['d', 'c', 'b', 'a'] });
    expect(db.mentorDrillCard.upsert).not.toHaveBeenCalled();
  });

  it('starts at most one missing bank per request, charged to the learner, and reports PREPARING', async () => {
    db.mentorTopicMastery.findMany.mockResolvedValue([weak]);
    db.mentorQuestionBank.findMany.mockResolvedValue([]);
    db.mentorQuestionItem.findMany.mockResolvedValue([]);
    const claimedAt = new Date();
    mockClaim.mockResolvedValue({ bankId: 'B9', claimedAt });
    const view = await getDrill('S1', 'C1');
    expect(view.state).toBe('PREPARING');
    expect(mockClaim).toHaveBeenCalledWith('C1', 'L1', 'ka');
    expect(mockConsume).toHaveBeenCalledWith('S1', 'aiCalls', expect.anything());
    expect(mockWrite).toHaveBeenCalledWith('B9', claimedAt, { userId: 'S1', kind: 'TASK', courseId: 'C1' });
  });

  it('a daily limit gives the claim back and falls back to the AI practice round', async () => {
    db.mentorTopicMastery.findMany.mockResolvedValue([weak]);
    db.mentorQuestionBank.findMany.mockResolvedValue([]);
    db.mentorQuestionItem.findMany.mockResolvedValue([]);
    const claimedAt = new Date();
    mockClaim.mockResolvedValue({ bankId: 'B9', claimedAt });
    mockConsume.mockRejectedValueOnce(new CourseMentorError(429, 'limit', 'DAILY_LIMIT'));
    const view = await getDrill('S1', 'C1');
    expect(mockRelease).toHaveBeenCalledWith('B9', claimedAt, 'DAILY_LIMIT');
    expect(mockWrite).not.toHaveBeenCalled();
    expect(view).toMatchObject({ state: 'NO_BANK', bankBlocked: 'DAILY_LIMIT', fallback: { masteryId: 'M1', topic: 'Loops' } });
  });
});

describe('answerDrill', () => {
  const item = { courseId: 'C1', lessonId: 'L1', topic: 'Loops', type: 'MCQ', answerKey: { correct: 2 }, explanation: 'Because.', sourceExcerpt: 'From the book.', status: 'ACTIVE' };

  it('maps the displayed choice back through the stored order, grades it and records the topic with the question key', async () => {
    db.$queryRaw.mockResolvedValue([{ id: 'K1', box: 2, shownOrder: [3, 2, 1, 0], openedAt: new Date() }]);
    db.mentorQuestionItem.findUnique.mockResolvedValue(item);
    const res = await answerDrill('S1', 'C1', { itemId: 'I1', answer: { choice: 1 } }); // display 1 = original 2
    expect(res).toMatchObject({ correct: true, correctAnswer: null, sourceExcerpt: null, canExplainDifferently: false, mastery: { status: 'PRACTICING', requiredStreak: 3 } });
    expect(db.mentorDrillCard.update).toHaveBeenCalledWith({ where: { id: 'K1' }, data: expect.objectContaining({ box: 3, lastResult: true, openedAt: null }) });
    expect(db.mentorDrillAttempt.create).toHaveBeenCalledWith({ data: expect.objectContaining({ itemId: 'I1', topic: 'Loops', correct: true }) });
    expect(mockRecord).toHaveBeenCalledWith('E1', 'Loops', 100, 'L1', db, 'item:I1');
  });

  it('a miss shows the right answer in display terms and the stored excerpt; three misses in a row open "explain differently"', async () => {
    db.$queryRaw.mockResolvedValue([{ id: 'K1', box: 3, shownOrder: [3, 2, 1, 0], openedAt: new Date() }]);
    db.mentorQuestionItem.findUnique.mockResolvedValue(item);
    db.mentorDrillAttempt.findMany.mockResolvedValue([1, 2, 3].map((n) => ({ itemId: `I${n}`, topic: 'Loops', correct: false })));
    const res = await answerDrill('S1', 'C1', { itemId: 'I1', answer: { choice: 0 } });
    expect(res).toMatchObject({ correct: false, correctAnswer: { choice: 1 }, sourceExcerpt: 'From the book.', canExplainDifferently: true });
    expect(db.mentorDrillCard.update.mock.calls[0][0].data).toMatchObject({ box: 1, lastResult: false });
    expect(mockRecord).toHaveBeenCalledWith('E1', 'Loops', 0, 'L1', db, 'item:I1');
  });

  it('refuses a question that is not open (a double click) and an answer that does not fit', async () => {
    db.$queryRaw.mockResolvedValue([{ id: 'K1', box: 1, shownOrder: [0, 1, 2, 3], openedAt: null }]);
    await expect(answerDrill('S1', 'C1', { itemId: 'I1', answer: { choice: 0 } })).rejects.toMatchObject({ status: 409, code: 'NO_OPEN_QUESTION' });
    db.$queryRaw.mockResolvedValue([{ id: 'K1', box: 1, shownOrder: [0, 1, 2, 3], openedAt: new Date() }]);
    db.mentorQuestionItem.findUnique.mockResolvedValue(item);
    await expect(answerDrill('S1', 'C1', { itemId: 'I1', answer: { choice: 9 } })).rejects.toMatchObject({ status: 400, code: 'INVALID_ANSWER' });
    db.mentorQuestionItem.findUnique.mockResolvedValue({ ...item, courseId: 'OTHER' });
    await expect(answerDrill('S1', 'C1', { itemId: 'I1', answer: { choice: 0 } })).rejects.toMatchObject({ status: 404 });
    expect(mockRecord).not.toHaveBeenCalled();
  });
});

describe('explainDifferently', () => {
  const item = { id: 'I1', courseId: 'C1', topic: 'Loops', type: 'MCQ', content: { prompt: 'Q?', options: ['a', 'b', 'c'] }, answerKey: { correct: 2 }, explanation: 'Because.', sourceExcerpt: null, bank: { locale: 'ka' } };
  const misses = (n: number) => Array.from({ length: n }, (_, i) => ({ itemId: i === 0 ? 'I1' : `X${i}`, topic: 'Loops', correct: false, answer: JSON.stringify({ choice: 0 }) }));

  beforeEach(() => db.mentorQuestionItem.findUnique.mockResolvedValue(item));

  it('is locked before three misses in a row', async () => {
    db.mentorDrillAttempt.findMany.mockResolvedValue(misses(2));
    await expect(explainDifferently('S1', 'C1', 'I1')).rejects.toMatchObject({ status: 409, code: 'EXPLAIN_LOCKED' });
    expect(mockModel).not.toHaveBeenCalled();
  });

  it('serves the cached text for the same mistake with no model call and no usage', async () => {
    db.mentorDrillAttempt.findMany.mockResolvedValue(misses(3));
    db.mentorExplanationCache.findUnique.mockResolvedValue({ text: 'Stored.' });
    expect(await explainDifferently('S1', 'C1', 'I1')).toEqual({ explanation: 'Stored.', cached: true });
    expect(mockModel).not.toHaveBeenCalled();
    expect(mockConsume).not.toHaveBeenCalled();
  });

  it('on a cache miss: one usage unit, one mini call, stored for the next learner', async () => {
    db.mentorDrillAttempt.findMany.mockResolvedValue(misses(3));
    db.mentorExplanationCache.findUnique.mockResolvedValue(null);
    mockModel.mockResolvedValue({ explanation: ' New angle. ' });
    db.mentorExplanationCache.upsert.mockImplementation(async (args: { create: { text: string } }) => ({ text: args.create.text }));
    expect(await explainDifferently('S1', 'C1', 'I1')).toEqual({ explanation: 'New angle.', cached: false });
    expect(mockConsume).toHaveBeenCalledWith('S1', 'aiCalls', expect.anything());
    expect(mockModel).toHaveBeenCalledWith('mini', expect.stringContaining('LEARNER ANSWERED (data): a'), expect.anything(), 700, { userId: 'S1', kind: 'TASK', courseId: 'C1' });
  });
});
