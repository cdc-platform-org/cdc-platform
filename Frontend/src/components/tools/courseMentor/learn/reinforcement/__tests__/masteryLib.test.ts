// Run: node --test src/components/tools/courseMentor/learn/reinforcement/__tests__/masteryLib.test.ts (Node >= 22.18 strips TS types).
// Weak-points & mastery loop UI helpers: which topics are in the queue, which count as improved, before/after numbers.
import test from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { barPercent, improvedOf, joinedQueue, queueOf, scoreDelta } from '../masteryLib.ts';

const topics = [
  { topic: 'weak', status: 'WEAK' as const, everWeak: true, firstScore: 0, currentScore: 20 },
  { topic: 'practising', status: 'PRACTICING' as const, everWeak: true, firstScore: 30, currentScore: 85 },
  { topic: 'fixed', status: 'MASTERED' as const, everWeak: true, firstScore: 10, currentScore: 95 },
  { topic: 'strength', status: 'MASTERED' as const, everWeak: false, firstScore: 100, currentScore: 100 },
];

test('the queue holds weak and practising topics, never mastered ones', () => {
  assert.deepEqual(queueOf(topics).map((t) => t.topic), ['weak', 'practising']);
});

test('improved = got wrong once, mastered now (strengths are not improvements)', () => {
  assert.deepEqual(improvedOf(topics).map((t) => t.topic), ['fixed']);
});

test('before vs after numbers', () => {
  assert.equal(scoreDelta(10, 95), 85);
  assert.equal(scoreDelta(60, 40), -20);
  assert.equal(scoreDelta(null, 40), null);
  assert.equal(barPercent(0), 2);
  assert.equal(barPercent(140), 100);
  assert.equal(barPercent(null), 0);
});

test('only a wrong graded answer joins the reinforcement list', () => {
  assert.equal(joinedQueue(40, { status: 'WEAK' }), true);
  assert.equal(joinedQueue(90, { status: 'PRACTICING' }), false);
  assert.equal(joinedQueue(null, { status: 'WEAK' }), false);
  assert.equal(joinedQueue(40, undefined), false);
});
