/**
 * Group final exam, pure rules: the question pick (spread over topics, exam-only first, seeded), grading a sheet given in
 * display indexes, the timer with its grace, why an attempt cannot start, and the Focus Guard state (flagged, never paused).
 */
jest.mock('../../../lib/prisma', () => ({ prisma: {} }));

import { FINAL_EXAM, examGuardState, examTiming, gradeExam, pickExamItems, startBlock } from '../finalExam';

const pool = [
  ...['a1', 'a2', 'a3', 'a4'].map((id) => ({ id, topic: 'A', examOnly: id === 'a4' })),
  ...['b1', 'b2'].map((id) => ({ id, topic: 'B', examOnly: false })),
  { id: 'c1', topic: 'C', examOnly: true },
];

describe('pickExamItems', () => {
  it('spreads the questions over the topics and takes exam-only ones first', () => {
    const picked = pickExamItems(pool, 3, 'seed-1');
    expect(picked).toHaveLength(3);
    expect(new Set(picked.map((id) => id[0]))).toEqual(new Set(['a', 'b', 'c'])); // one per topic before any second
    expect(picked).toContain('a4');
    expect(picked).toContain('c1');
  });
  it('is stable for a seed, never repeats a question and stops at the pool size', () => {
    expect(pickExamItems(pool, 5, 's')).toEqual(pickExamItems(pool, 5, 's'));
    const all = pickExamItems(pool, 50, 's');
    expect([...all].sort()).toEqual(pool.map((p) => p.id).sort());
  });
});

describe('gradeExam', () => {
  const questions = [
    { itemId: 'q1', topic: 'A', type: 'MCQ' as const, key: { correct: 2 }, shownOrder: [2, 0, 1, 3] },
    { itemId: 'q2', topic: 'A', type: 'FILL_BLANK' as const, key: { accepted: ['loop'] }, shownOrder: [] },
    { itemId: 'q3', topic: 'B', type: 'TRUE_FALSE' as const, key: { correct: 1 }, shownOrder: [0, 1] },
  ];
  it('maps display indexes back, counts unanswered and malformed answers as wrong, and summarises per topic', () => {
    const sheet = new Map([
      ['q1', { choice: 0 }], // display 0 = stored 2: right
      ['q2', { text: ' Loop ' }],
      ['other', { choice: 1 }], // not a question of this attempt: ignored
    ]);
    const r = gradeExam(questions, sheet);
    expect(r).toMatchObject({ correct: 2, total: 3, scorePct: 67, passed: false });
    expect(r.answers).toEqual({ q1: { choice: 2 }, q2: { text: ' Loop ' }, q3: null });
    expect(r.topics).toEqual([{ topic: 'A', correct: 2, total: 2 }, { topic: 'B', correct: 0, total: 1 }]);
    expect(gradeExam(questions, new Map([['q1', { choice: 0 }], ['q2', { text: 'loop' }], ['q3', { choice: 1 }]])).passed).toBe(true);
    expect(gradeExam(questions, new Map([['q1', { choice: 9 }]])).correct).toBe(0);
  });
  it('an empty exam never passes', () => {
    expect(gradeExam([], new Map()).passed).toBe(false);
  });
});

describe('examTiming', () => {
  const now = new Date('2026-12-22T10:00:00Z');
  it('counts down on the server clock and expires only after the grace', () => {
    expect(examTiming(null, now)).toEqual({ remainingMs: FINAL_EXAM.minutes * 60_000, expired: false });
    expect(examTiming(new Date(now.getTime() + 5000), now)).toEqual({ remainingMs: 5000, expired: false });
    expect(examTiming(new Date(now.getTime() - 30_000), now)).toEqual({ remainingMs: 0, expired: false });
    expect(examTiming(new Date(now.getTime() - FINAL_EXAM.graceMs - 1), now).expired).toBe(true);
  });
});

describe('startBlock', () => {
  const now = new Date('2026-12-22T10:00:00Z');
  const ok = { inProgressId: null, passed: false, lastFailedAt: null, gateOpen: true, lessonsDone: 10, lessonsTotal: 10, available: 20, now };
  it('opens when everything is in place', () => {
    expect(startBlock(ok)).toBeNull();
  });
  it('names the first thing to do, in order', () => {
    expect(startBlock({ ...ok, inProgressId: 'X', passed: true })).toEqual({ code: 'IN_PROGRESS', attemptId: 'X' });
    expect(startBlock({ ...ok, passed: true, gateOpen: false })).toEqual({ code: 'PASSED' });
    expect(startBlock({ ...ok, lessonsDone: 9, gateOpen: false })).toEqual({ code: 'LESSONS', done: 9, total: 10 });
    expect(startBlock({ ...ok, lessonsDone: 0, lessonsTotal: 0 })).toMatchObject({ code: 'LESSONS' });
    expect(startBlock({ ...ok, gateOpen: false })).toEqual({ code: 'WEAK_TOPICS' });
    expect(startBlock({ ...ok, available: FINAL_EXAM.minQuestions - 1 })).toEqual({ code: 'NOT_ENOUGH_QUESTIONS', available: FINAL_EXAM.minQuestions - 1, needed: FINAL_EXAM.minQuestions });
  });
  it('a failed attempt can be retaken after the wait', () => {
    const failedAt = new Date(now.getTime() - 3_600_000);
    expect(startBlock({ ...ok, lastFailedAt: failedAt })).toEqual({ code: 'COOLDOWN', retryAt: new Date(failedAt.getTime() + FINAL_EXAM.retakeHours * 3_600_000) });
    expect(startBlock({ ...ok, lastFailedAt: new Date(now.getTime() - (FINAL_EXAM.retakeHours + 1) * 3_600_000) })).toBeNull();
  });
});

describe('examGuardState', () => {
  it('flags the attempt for review but never pauses it (the timer keeps running)', () => {
    const now = new Date();
    const s = examGuardState({ rulesAccepted: true, lastLimitAt: now, flagged: 1, warningsSinceLimit: 0 }, now);
    expect(s).toMatchObject({ paused: false, remainingMs: 0, flagged: 1, warnings: 0, maxWarnings: FINAL_EXAM.maxWarnings, rulesAccepted: true });
  });
});
