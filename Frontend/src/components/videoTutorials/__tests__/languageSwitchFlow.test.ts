// Run: node --test src/components/videoTutorials/__tests__/languageSwitchFlow.test.ts (Node >= 22.18 strips TS types).
// Quiz state when the lesson goes on in another language: its questions differ in number and time (checkpointFlow.ts, 'switch').
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { dueCheckpoint, flowReducer, initialFlow } from '../checkpointFlow.ts';
import type { FlowAction, FlowState } from '../checkpointFlow';

const list = (...times: number[]) => times.map((timestampSec) => ({ timestampSec, question: `q${timestampSec}`, options: ['a', 'b'], correctIndex: 0, praiseText: '', explanationText: '' }));
const ka = list(100, 200, 300);
const run = (state: FlowState, ...actions: FlowAction[]) => actions.reduce(flowReducer(ka), state);
const answer = (index: number, option: number): FlowAction[] => [{ type: 'reach', index }, { type: 'answer', option }, { type: 'continue' }];
/** Two questions answered, the second one wrong. */
const midway = run(initialFlow, ...answer(0, 0), ...answer(1, 1));

test('nothing before the current second is asked again, so the video is not thrown back', () => {
  const en = list(90, 180, 260, 400);
  const next = run(midway, { type: 'switch', list: en, time: 250 });
  assert.equal(next.phase, 'playing');
  assert.deepEqual([next.asked, next.missed, next.firstTryCorrect], [[0, 1], [1], 1]);
  assert.equal(dueCheckpoint(en, next.asked, 250), -1);
  assert.equal(dueCheckpoint(en, next.asked, 260), 2);
});

test('a passed question that has no answered counterpart goes to the review, never skipped', () => {
  const next = run(midway, { type: 'switch', list: list(50, 100, 150, 240, 400), time: 250 });
  assert.deepEqual([next.asked, next.missed, next.firstTryCorrect], [[0, 1, 2, 3], [1, 2, 3], 1]);
});

test('fewer questions so far in the new language: the later ones are asked when they come', () => {
  const en = list(120, 280);
  const next = run(midway, { type: 'switch', list: en, time: 250 });
  assert.deepEqual([next.asked, next.missed, next.firstTryCorrect], [[0], [], 1]);
  assert.equal(dueCheckpoint(en, next.asked, 280), 1);
});

test('switching while a question is up asks its counterpart at once; without one the video goes on', () => {
  const asking = run(midway, { type: 'reach', index: 2 });
  const next = run(asking, { type: 'switch', list: list(90, 190, 290), time: 300 });
  assert.deepEqual([next.phase, next.active, next.asked, next.missed], ['asking', 2, [0, 1], [1]]);
  const none = run(asking, { type: 'switch', list: list(90, 190, 350), time: 300 });
  assert.deepEqual([none.phase, none.active, none.asked], ['playing', null, [0, 1]]);
});

test('after the end (review or summary) the new language starts over', () => {
  const review = run(run(midway, ...answer(2, 0)), { type: 'ended' });
  assert.equal(review.phase, 'reviewAsking');
  assert.deepEqual(run(review, { type: 'switch', list: list(90), time: 0 }), initialFlow);
});
