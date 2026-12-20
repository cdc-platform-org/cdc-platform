// Run: node --test src/components/tools/courseMentor/learn/drill/__tests__/drillLib.test.ts (Node >= 22.18 strips TS types).
// The drill / exam answer helpers: starting answers, "can it be sent", moving and matching, the answer in words, the
// streak progress, the clock, the switched-off drill, the exam sheet and the exam block text.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  answerLabel,
  emptyAnswer,
  examBlockText,
  examSheet,
  formatClock,
  isComplete,
  isDrillDisabled,
  moveItem,
  setPair,
  streakProgress,
  // @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
} from '../drillLib.ts';

const mcq = { itemId: 'q1', topic: 'T', type: 'MCQ' as const, prompt: 'Q', options: ['a', 'b', 'c', 'd'] };
const fill = { itemId: 'q2', topic: 'T', type: 'FILL_BLANK' as const, prompt: 'A ___ B' };
const ordering = { itemId: 'q3', topic: 'T', type: 'ORDERING' as const, prompt: 'Order', items: ['x', 'y', 'z'] };
const matching = { itemId: 'q4', topic: 'T', type: 'MATCHING' as const, prompt: 'Match', left: ['1', '2', '3'], right: ['a', 'b', 'c'] };

test('starting answers: nothing chosen, items as shown, no pair matched', () => {
  assert.deepEqual(emptyAnswer(mcq), {});
  assert.deepEqual(emptyAnswer(fill), { text: '' });
  assert.deepEqual(emptyAnswer(ordering), { order: [0, 1, 2] });
  assert.deepEqual(emptyAnswer(matching), { pairs: [-1, -1, -1] });
});

test('only a complete answer can be sent', () => {
  assert.equal(isComplete(mcq, {}), false);
  assert.equal(isComplete(mcq, { choice: 3 }), true);
  assert.equal(isComplete(mcq, { choice: 4 }), false);
  assert.equal(isComplete(fill, { text: '   ' }), false);
  assert.equal(isComplete(fill, { text: 'word' }), true);
  assert.equal(isComplete(ordering, { order: [2, 0, 1] }), true);
  assert.equal(isComplete(ordering, { order: [2, 2, 1] }), false);
  assert.equal(isComplete(matching, { pairs: [1, -1, 0] }), false);
  assert.equal(isComplete(matching, { pairs: [1, 2, 0] }), true);
  assert.equal(isComplete(mcq, undefined), false);
});

test('moving an ordering entry and matching pairs one to one', () => {
  assert.deepEqual(moveItem([0, 1, 2], 1, -1), [1, 0, 2]);
  assert.deepEqual(moveItem([0, 1, 2], 2, 1), [0, 1, 2]); // already last
  assert.deepEqual(setPair([-1, -1, -1], 0, 2), [2, -1, -1]);
  assert.deepEqual(setPair([2, -1, -1], 1, 2), [-1, 2, -1]); // right 2 moves from left 0 to left 1
  assert.deepEqual(setPair([2, 1, -1], 0, -1), [-1, 1, -1]); // cleared
});

test('the answer in words, in the order shown', () => {
  assert.equal(answerLabel(mcq, { choice: 2 }), 'c');
  assert.equal(answerLabel(fill, { text: 'loop' }), 'loop');
  assert.equal(answerLabel(ordering, { order: [2, 0, 1] }), 'z → x → y');
  assert.equal(answerLabel(matching, { pairs: [1, 0, 2] }), '1 — b; 2 — a; 3 — c');
  assert.equal(answerLabel(mcq, null), '');
});

test('streak progress never passes the goal; the clock never goes negative', () => {
  assert.deepEqual(streakProgress({ streak: 5, requiredStreak: 3 }), { done: 3, goal: 3 });
  assert.deepEqual(streakProgress({ streak: 1, requiredStreak: 2 }), { done: 1, goal: 2 });
  assert.equal(formatClock(125_000), '02:05');
  assert.equal(formatClock(-5), '00:00');
  assert.equal(formatClock(59_001), '01:00');
});

test('a switched-off drill is told apart from other errors', () => {
  assert.equal(isDrillDisabled({ response: { status: 404, data: { code: 'DRILL_DISABLED' } } }), true);
  assert.equal(isDrillDisabled({ response: { status: 404, data: { code: 'NOT_ENROLLED' } } }), false);
  assert.equal(isDrillDisabled(new Error('network')), false);
});

test('the exam sheet carries only complete answers; block texts name their values', () => {
  const sheet = examSheet([mcq, fill, ordering], { q1: { choice: 1 }, q2: { text: '' }, q3: { order: [1, 0, 2] } });
  assert.deepEqual(sheet, [{ itemId: 'q1', answer: { choice: 1 } }, { itemId: 'q3', answer: { order: [1, 0, 2] } }]);
  assert.deepEqual(examBlockText({ code: 'LESSONS', done: 3, total: 8 }), { key: 'learn.exam.block.LESSONS', values: { done: 3, total: 8 } });
  assert.deepEqual(examBlockText({ code: 'WEAK_TOPICS' }), { key: 'learn.exam.block.WEAK_TOPICS', values: {} });
});
