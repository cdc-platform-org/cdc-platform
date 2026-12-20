/**
 * Mastery Drill bank: the code checks on model-written questions (what is kept, what is dropped and why, the stored
 * scramble that maps back to the key, exam-only reserve, quotes that must really be in the material) and the claim rule
 * that bounds how often a lesson's bank can be paid for. No database, no model.
 */
jest.mock('../../../lib/prisma', () => ({ prisma: {} }));
jest.mock('../mentorModels', () => ({ jsonWithModel: jest.fn() }));

import { validateBankItems, trueFalseLabels, type RawBankItem } from '../drillBankValidation';
import { decideClaim, MAX_BANK_TRIES } from '../drillBank';
import { gradeAnswer, presentContent, shuffleOrder, toOriginalAnswer, correctAnswerView } from '../drillEngine';

const topics = ['Variables', 'Loops'];
const source = 'A variable is a named place in memory that stores a value. A for loop repeats a block of code a fixed number of times.';
const opts = { lessonTopics: topics, locale: 'en', sources: [source], drillPerTopic: 2, maxPerTopic: 3 };
const explanation = 'A variable keeps a value under a name so the program can use it later.';
const mcq = (over: Partial<RawBankItem> = {}): RawBankItem => ({
  topic: 'Variables', type: 'MCQ', prompt: 'What does a variable do?', options: ['Stores a value', 'Draws a window', 'Deletes files', 'Prints paper'],
  correct: 0, explanation, quote: 'A variable is a named place in memory that stores a value.', ...over,
});

describe('validateBankItems', () => {
  it('keeps a good MCQ, snaps its topic to the lesson topic and keeps a quote found in the material', () => {
    const { items, dropped } = validateBankItems([mcq({ topic: 'variables' })], opts);
    expect(dropped).toEqual({});
    expect(items[0]).toMatchObject({ topic: 'Variables', type: 'MCQ', answerKey: { correct: 0 }, examOnly: false, difficulty: 'medium' });
    expect(items[0].sourceExcerpt).toBe('A variable is a named place in memory that stores a value.');
  });

  it('drops what a program cannot grade fairly', () => {
    const { items, dropped } = validateBankItems([
      mcq({ topic: 'Cooking' }), // not a lesson topic
      mcq({ correct: 4 }), // key out of range
      mcq({ options: ['Stores a value', 'stores a value!', 'Deletes', 'Prints'] }), // duplicate option after normalising
      mcq({ options: ['A', 'B', 'None of the above', 'C'] }),
      mcq({ explanation: 'Yes.' }), // too short to teach
      { topic: 'Variables', type: 'TRUE_FALSE', prompt: 'A variable stores a value.', explanation }, // no answer
      { topic: 'Variables', type: 'FILL_BLANK', prompt: 'A ___ stores a value; a variable is useful.', accepted: ['variable'], explanation }, // answer given away
      { topic: 'Variables', type: 'FILL_BLANK', prompt: 'A ___ stores a ___.', accepted: ['variable'], explanation }, // two gaps
      { topic: 'Loops', type: 'ORDERING', prompt: 'Order the steps', items: ['a', 'b'], explanation }, // too few
      { topic: 'Loops', type: 'MATCHING', prompt: 'Match them', left: ['a', 'b', 'c'], right: ['1', '2'], explanation }, // uneven
      { topic: 'Loops', type: 'ESSAY', prompt: 'Write about loops', explanation },
    ], opts);
    expect(items).toHaveLength(0);
    expect(dropped).toMatchObject({ topic: 1, 'shape:MCQ': 3, explanation: 1, 'shape:TRUE_FALSE': 1, 'shape:FILL_BLANK': 2, 'shape:ORDERING': 1, 'shape:MATCHING': 1, 'shape:ESSAY': 1 });
  });

  it('drops a duplicate question and a quote that is not in the material; reserves questions beyond the drill quota for the exam', () => {
    const { items, dropped } = validateBankItems([
      mcq(),
      mcq({ prompt: 'What does a  variable do ?' }), // same question
      mcq({ prompt: 'Which is true of variables?', quote: 'Variables were invented in 1801 by a weaver.' }),
      mcq({ prompt: 'Why name a variable?' }),
      mcq({ prompt: 'One more about variables?' }), // over the per-topic cap of 3
    ], opts);
    expect(dropped).toEqual({ duplicate: 1, over_cap: 1 });
    expect(items.map((i) => i.examOnly)).toEqual([false, false, true]);
    expect(items[1].sourceExcerpt).toBeNull();
  });

  it('TRUE_FALSE options are written by code in the course language', () => {
    const { items } = validateBankItems([{ topic: 'Loops', type: 'true_false', prompt: 'A for loop repeats code.', answer: true, explanation }], { ...opts, locale: 'ka' });
    expect(items[0].content.options).toEqual(trueFalseLabels('ka'));
    expect(items[0].answerKey).toEqual({ correct: 0 });
  });

  it('stores ORDERING / MATCHING scrambled, and the key still grades the real order through a display shuffle', () => {
    const steps = ['Set the counter', 'Check the condition', 'Run the body', 'Increase the counter'];
    const { items } = validateBankItems([
      { topic: 'Loops', type: 'ORDERING', prompt: 'Put the steps of a for loop in order', items: steps, explanation },
      { topic: 'Variables', type: 'MATCHING', prompt: 'Match the term to its meaning', left: ['name', 'value', 'type'], right: ['label', 'stored data', 'kind of data'], explanation },
    ], opts);
    const ordering = items[0];
    expect(ordering.content.items).not.toEqual(steps); // stored scrambled: the content is not the answer
    const shown = shuffleOrder('ORDERING', ordering.content, ordering.answerKey, 'learner-1');
    const display = presentContent('ORDERING', ordering.content, shown).items!;
    const learnerOrder = steps.map((s) => display.indexOf(s)); // the learner puts the steps in the right order
    expect(gradeAnswer('ORDERING', ordering.answerKey, toOriginalAnswer('ORDERING', shown, { order: learnerOrder })!)).toBe(true);

    const matching = items[1];
    const shownM = shuffleOrder('MATCHING', matching.content, matching.answerKey, 'learner-2');
    const right = presentContent('MATCHING', matching.content, shownM).right!;
    const pairs = ['label', 'stored data', 'kind of data'].map((r) => right.indexOf(r));
    expect(gradeAnswer('MATCHING', matching.answerKey, toOriginalAnswer('MATCHING', shownM, { pairs })!)).toBe(true);
    expect(correctAnswerView('MATCHING', matching.answerKey, shownM)).toEqual({ pairs });
  });
});

describe('decideClaim', () => {
  const now = new Date('2026-12-21T12:00:00Z');
  const ago = (min: number) => new Date(now.getTime() - min * 60_000);
  it('creates a missing bank, serves a ready one, waits for a fresh writer', () => {
    expect(decideClaim(null, now)).toBe('CREATE');
    expect(decideClaim({ id: 'b', status: 'READY', startedAt: ago(500), tries: 1 }, now)).toBe('READY');
    expect(decideClaim({ id: 'b', status: 'GENERATING', startedAt: ago(1), tries: 1 }, now)).toBe('WAIT');
  });
  it('takes over a dead writer and retries a failure after a pause, at most MAX_BANK_TRIES times ever', () => {
    expect(decideClaim({ id: 'b', status: 'GENERATING', startedAt: ago(30), tries: 1 }, now)).toBe('TAKE_OVER');
    expect(decideClaim({ id: 'b', status: 'FAILED', startedAt: ago(5), tries: 1 }, now)).toBe('WAIT');
    expect(decideClaim({ id: 'b', status: 'FAILED', startedAt: ago(60), tries: 1 }, now)).toBe('TAKE_OVER');
    expect(decideClaim({ id: 'b', status: 'FAILED', startedAt: ago(600), tries: MAX_BANK_TRIES }, now)).toBe('GIVE_UP');
    expect(decideClaim({ id: 'b', status: 'GENERATING', startedAt: ago(30), tries: MAX_BANK_TRIES }, now)).toBe('GIVE_UP');
  });
  it('a lesson edited by the teacher (STALE) is written again at once', () => {
    expect(decideClaim({ id: 'b', status: 'STALE', startedAt: new Date(0), tries: 0 }, now)).toBe('TAKE_OVER');
  });
});
