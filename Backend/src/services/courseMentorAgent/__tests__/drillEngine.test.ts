/**
 * Mastery Drill engine (pure, no database, no model): question choice, Leitner boxes, grading of every closed type,
 * seeded shuffles that map back to the key, the exam gate, and the topic-mastery rules the drill relies on (3 DIFFERENT
 * questions in a row on new rows, 2 on rows from before the drill, the 0-100 score).
 */
jest.mock('../../../lib/prisma', () => ({ prisma: {} })); // topicMastery imports the client; nothing here touches it

import {
  answerHash,
  correctAnswerView,
  examGate,
  gradeAnswer,
  levenshtein,
  nextBox,
  normalizeAnswer,
  pickNext,
  presentContent,
  shuffleOrder,
  toOriginalAnswer,
  wrongStreak,
  type CardState,
  type TopicState,
} from '../drillEngine';
import { masteryStatus, nextMasteryRecord, nextMasteryScore, type MasteryRecord } from '../topicMastery';

const now = new Date('2026-12-21T10:00:00Z');
const minutes = (n: number) => new Date(now.getTime() + n * 60_000);

const topic = (name: string, over: Partial<TopicState> = {}): TopicState => ({
  topic: name, status: 'WEAK', masteryScore: 40, firstFailedAt: null, streakItemIds: [], ...over,
});
const card = (itemId: string, box: number, dueAt: Date, lastShownAt: Date | null = null): [string, CardState] => [itemId, { itemId, box, dueAt, lastShownAt }];

describe('pickNext', () => {
  const items = [
    { id: 'a1', topic: 'A' }, { id: 'a2', topic: 'A' }, { id: 'a3', topic: 'A' },
    { id: 'b1', topic: 'B' }, { id: 'b2', topic: 'B' },
  ];

  it('takes the weakest topic first: WEAK before PRACTICING, then the lower score', () => {
    const r = pickNext({ topics: [topic('A', { status: 'PRACTICING', masteryScore: 10 }), topic('B', { masteryScore: 70 })], items, cards: new Map(), recent: [], now });
    expect(r).toEqual({ kind: 'ITEM', itemId: 'b1', topic: 'B' });
    const r2 = pickNext({ topics: [topic('A', { masteryScore: 30 }), topic('B', { masteryScore: 70 })], items, cards: new Map(), recent: [], now });
    expect(r2).toMatchObject({ topic: 'A' });
  });

  it('inside a topic: a due card in the lowest box, then an unseen question, then the card due soonest', () => {
    const cards = new Map([card('a1', 3, minutes(-1)), card('a2', 1, minutes(-1))]);
    expect(pickNext({ topics: [topic('A')], items, cards, recent: [], now })).toMatchObject({ itemId: 'a2' });
    const notDue = new Map([card('a1', 2, minutes(5)), card('a2', 2, minutes(3))]);
    expect(pickNext({ topics: [topic('A')], items, cards: notDue, recent: [], now })).toMatchObject({ itemId: 'a3' });
    const allSeen = new Map([card('a1', 2, minutes(9)), card('a2', 2, minutes(3)), card('a3', 4, minutes(60))]);
    expect(pickNext({ topics: [topic('A')], items, cards: allSeen, recent: [], now })).toMatchObject({ itemId: 'a2' });
  });

  it('a just-missed topic waits behind another weak topic, then comes back after RETRY_GAP questions', () => {
    const topics = [topic('A', { masteryScore: 10 }), topic('B', { masteryScore: 60 })];
    const afterMiss = pickNext({ topics, items, cards: new Map(), recent: [{ itemId: 'a1', topic: 'A', correct: false }], now });
    expect(afterMiss).toMatchObject({ topic: 'B' });
    const twoLater = pickNext({
      topics, items, cards: new Map(), now,
      recent: [{ itemId: 'b2', topic: 'B', correct: true }, { itemId: 'b1', topic: 'B', correct: true }, { itemId: 'a1', topic: 'A', correct: false }],
    });
    expect(twoLater).toMatchObject({ topic: 'A' });
    expect(twoLater).not.toMatchObject({ itemId: 'a1' }); // still one of the last 3 questions
  });

  it('with one weak topic only, a miss is followed by another question of the same topic, never the same one', () => {
    const r = pickNext({ topics: [topic('A')], items, cards: new Map(), recent: [{ itemId: 'a1', topic: 'A', correct: false }], now });
    expect(r).toEqual({ kind: 'ITEM', itemId: 'a2', topic: 'A' });
  });

  it('skips questions already counted in the current streak', () => {
    const r = pickNext({ topics: [topic('A', { status: 'PRACTICING', streakItemIds: ['item:a1', 'item:a2', 'task:t9'] })], items, cards: new Map(), recent: [], now });
    expect(r).toMatchObject({ itemId: 'a3' });
  });

  it('DONE when nothing is left; EXHAUSTED when the weak topics have no question to ask', () => {
    expect(pickNext({ topics: [topic('A', { status: 'MASTERED' })], items, cards: new Map(), recent: [], now })).toEqual({ kind: 'DONE' });
    expect(pickNext({ topics: [topic('Z')], items, cards: new Map(), recent: [], now })).toEqual({ kind: 'EXHAUSTED', topics: ['Z'] });
  });
});

describe('Leitner boxes', () => {
  it('a right answer moves one box up (max 5) with a longer wait; a wrong one back to box 1, due now', () => {
    expect(nextBox(1, true, now)).toEqual({ box: 2, dueAt: minutes(10) });
    expect(nextBox(2, true, now).box).toBe(3);
    expect(nextBox(5, true, now)).toEqual({ box: 5, dueAt: minutes(7 * 24 * 60) });
    expect(nextBox(4, false, now)).toEqual({ box: 1, dueAt: now });
  });
  it('counts wrong answers in a row per topic, ignoring other topics', () => {
    const recent = [
      { itemId: 'a3', topic: 'A', correct: false }, { itemId: 'b1', topic: 'B', correct: true },
      { itemId: 'a2', topic: 'A', correct: false }, { itemId: 'a1', topic: 'A', correct: false }, { itemId: 'a0', topic: 'A', correct: true },
    ];
    expect(wrongStreak(recent, 'A')).toBe(3);
    expect(wrongStreak(recent, 'B')).toBe(0);
  });
});

describe('grading', () => {
  it('MCQ and TRUE_FALSE: only the key index', () => {
    expect(gradeAnswer('MCQ', { correct: 2 }, { choice: 2 })).toBe(true);
    expect(gradeAnswer('MCQ', { correct: 2 }, { choice: 1 })).toBe(false);
    expect(gradeAnswer('TRUE_FALSE', { correct: 1 }, {})).toBe(false);
  });
  it('FILL_BLANK: case, spaces and punctuation do not matter; one typo is forgiven in a long word, never in a number', () => {
    const key = { accepted: ['ფოტოსინთეზი', 'photosynthesis'] };
    expect(gradeAnswer('FILL_BLANK', key, { text: '  ფოტოსინთეზი. ' })).toBe(true);
    expect(gradeAnswer('FILL_BLANK', key, { text: 'ფოტოსინთეზ' })).toBe(true); // one letter missing
    expect(gradeAnswer('FILL_BLANK', key, { text: 'PhotoSynthesis!' })).toBe(true);
    expect(gradeAnswer('FILL_BLANK', key, { text: 'ფოტო' })).toBe(false);
    expect(gradeAnswer('FILL_BLANK', { accepted: ['1945'] }, { text: '1946' })).toBe(false);
    expect(gradeAnswer('FILL_BLANK', { accepted: ['cat'] }, { text: 'car' })).toBe(false); // short word: exact only
    expect(gradeAnswer('FILL_BLANK', key, { text: '' })).toBe(false);
  });
  it('ORDERING and MATCHING: the whole sequence must match', () => {
    expect(gradeAnswer('ORDERING', { order: [2, 0, 1] }, { order: [2, 0, 1] })).toBe(true);
    expect(gradeAnswer('ORDERING', { order: [2, 0, 1] }, { order: [2, 1, 0] })).toBe(false);
    expect(gradeAnswer('MATCHING', { pairs: [1, 0, 2] }, { pairs: [1, 0] })).toBe(false);
  });
  it('normalises and measures edit distance', () => {
    expect(normalizeAnswer('  Hello,   World! ')).toBe('hello world');
    expect(levenshtein('kitten', 'sitting')).toBe(3);
    expect(levenshtein('same', 'same')).toBe(0);
  });
});

describe('shuffle and mapping back to the key', () => {
  const mcq = { prompt: 'Q', options: ['w', 'x', 'y', 'z'] };

  it('is stable for one seed and maps a displayed choice back to the original index', () => {
    const order = shuffleOrder('MCQ', mcq, { correct: 2 }, 'card-1:1');
    expect(shuffleOrder('MCQ', mcq, { correct: 2 }, 'card-1:1')).toEqual(order);
    expect([...order].sort()).toEqual([0, 1, 2, 3]);
    const shown = presentContent('MCQ', mcq, order);
    const display = shown.options!.indexOf('y');
    const original = toOriginalAnswer('MCQ', order, { choice: display });
    expect(gradeAnswer('MCQ', { correct: 2 }, original!)).toBe(true);
    expect(correctAnswerView('MCQ', { correct: 2 }, order)).toEqual({ choice: display });
  });

  it('never starts an ORDERING question already solved, whatever the seed', () => {
    const content = { prompt: 'Order', items: ['a', 'b', 'c'] };
    for (let i = 0; i < 50; i++) expect(shuffleOrder('ORDERING', content, { order: [0, 1, 2] }, `s${i}`)).not.toEqual([0, 1, 2]);
  });

  it('ORDERING / MATCHING answers map back; a non-permutation is refused, not graded', () => {
    const content = { prompt: 'Order', items: ['a', 'b', 'c'] };
    const key = { order: [1, 2, 0] };
    const order = shuffleOrder('ORDERING', content, key, 'x');
    const view = correctAnswerView('ORDERING', key, order);
    expect(gradeAnswer('ORDERING', key, toOriginalAnswer('ORDERING', order, view)!)).toBe(true);
    expect(toOriginalAnswer('ORDERING', order, { order: [0, 0, 1] })).toBeNull();
    expect(toOriginalAnswer('ORDERING', order, { order: [0, 1] })).toBeNull();
    expect(toOriginalAnswer('MCQ', [1, 0], { choice: 7 })).toBeNull();
    expect(toOriginalAnswer('TRUE_FALSE', [0, 1], { choice: 2 })).toBeNull();
  });

  it('TRUE_FALSE keeps true/false in place; MATCHING keeps the left column', () => {
    expect(shuffleOrder('TRUE_FALSE', { prompt: 'p', options: ['T', 'F'] }, { correct: 0 }, 'seed')).toEqual([0, 1]);
    const matching = { prompt: 'm', left: ['1', '2', '3'], right: ['a', 'b', 'c'] };
    const order = shuffleOrder('MATCHING', matching, { pairs: [0, 1, 2] }, 'seed');
    expect(presentContent('MATCHING', matching, order).left).toEqual(['1', '2', '3']);
  });

  it('the cache key of a wrong answer ignores case and spacing of a typed answer', () => {
    expect(answerHash({ text: 'Photo  Synthesis' })).toBe(answerHash({ text: 'photo synthesis' }));
    expect(answerHash({ choice: 1 })).not.toBe(answerHash({ choice: 2 }));
  });
});

describe('exam gate', () => {
  it('stays closed while a topic is WEAK or PRACTICING (weakest first); unanswered topics are listed, not blocking', () => {
    const rows = [
      { topic: 'A', status: 'MASTERED' as const, masteryScore: 90 },
      { topic: 'B', status: 'PRACTICING' as const, masteryScore: 60 },
      { topic: 'C', status: 'WEAK' as const, masteryScore: 70 },
      { topic: 'D', status: 'WEAK' as const, masteryScore: 20 },
    ];
    const closed = examGate(rows, ['A', 'B', 'E', 'E']);
    expect(closed).toMatchObject({ open: false, mastered: 1, total: 4, notStarted: ['E'] });
    expect(closed.pending.map((p) => p.topic)).toEqual(['D', 'C', 'B']);
    expect(examGate([rows[0]], ['A', 'E']).open).toBe(true);
  });
});

describe('topic mastery rules the drill relies on', () => {
  const at = (min: number) => ({ now: minutes(min), lessonId: 'L1' });
  const fresh = (requiredStreak: number): MasteryRecord => ({
    attempts: 0, failures: 0, streak: 0, lastScore: null, firstScore: null, bestScore: null, firstFailedAt: null,
    sourceLessonId: null, masteredAt: null, lastAttemptAt: null, masteryScore: 0, requiredStreak, streakItemIds: [],
  });

  it('a new row (3 required) needs three DIFFERENT questions right in a row; a repeat does not count twice', () => {
    let m = nextMasteryRecord(fresh(3), 0, at(0), 'item:a');
    m = nextMasteryRecord(m, 100, at(1), 'item:b');
    m = nextMasteryRecord(m, 100, at(2), 'item:b'); // same question again
    expect(m.streak).toBe(1);
    m = nextMasteryRecord(m, 100, at(3), 'item:c');
    expect(masteryStatus(m)).toBe('PRACTICING');
    m = nextMasteryRecord(m, 100, at(4), 'task:t1');
    expect(masteryStatus(m)).toBe('MASTERED');
    expect(m.streakItemIds).toEqual(['item:b', 'item:c', 'task:t1']);
    m = nextMasteryRecord(m, 20, at(5), 'item:d');
    expect(m.streakItemIds).toEqual([]);
    expect(masteryStatus(m)).toBe('WEAK');
  });

  it('a row from before the drill keeps the 2-in-a-row rule', () => {
    let m = nextMasteryRecord(fresh(2), 0, at(0));
    m = nextMasteryRecord(m, 100, at(1));
    m = nextMasteryRecord(m, 100, at(2));
    expect(masteryStatus(m)).toBe('MASTERED');
    expect(masteryStatus({ failures: 1, streak: 2 })).toBe('MASTERED'); // no requiredStreak known = phase-1 rule
  });

  it('masteryScore: the first score, then 60 % old + 40 % new, clamped to 0-100', () => {
    expect(nextMasteryScore(null, 30)).toBe(30);
    expect(nextMasteryScore(30, 100)).toBe(58);
    expect(nextMasteryScore(100, 250)).toBe(100);
    let m = nextMasteryRecord(fresh(3), 0, at(0));
    m = nextMasteryRecord(m, 100, at(1));
    expect(m.masteryScore).toBe(40);
  });
});
