// Run: node --test src/components/courses/lessonFlow/__tests__/lessonFlowMath.test.ts (Node >= 22.18 strips TS types).
// Lesson flow arithmetic: position, whole-course percent, the next lesson and the "course complete" flag.
import test from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { computeLessonFlow } from '../lessonFlowMath.ts';

const lessons = (flags: boolean[]) => flags.map((completed, i) => ({ id: `l${i + 1}`, title: `Lesson ${i + 1}`, completed }));

test('position and next lesson follow the active lesson', () => {
  const flow = computeLessonFlow(lessons([true, false, false]), 'l2');
  assert.equal(flow.position, 2);
  assert.equal(flow.next?.id, 'l3');
  assert.equal(flow.total, 3);
  assert.equal(flow.completedCount, 1);
});

test('percent is the share of completed lessons, rounded', () => {
  assert.equal(computeLessonFlow(lessons([true, false, false]), 'l1').percent, 33);
  assert.equal(computeLessonFlow(lessons([true, true, false]), 'l1').percent, 67);
  assert.equal(computeLessonFlow(lessons([false, false]), 'l1').percent, 0);
});

test('the last lesson has no next; the course is complete only when every lesson is', () => {
  const partial = computeLessonFlow(lessons([true, false, true]), 'l3');
  assert.equal(partial.next, null);
  assert.equal(partial.courseComplete, false);
  const done = computeLessonFlow(lessons([true, true, true]), 'l3');
  assert.equal(done.courseComplete, true);
  assert.equal(done.percent, 100);
});

test('no lessons or no active lesson never crashes', () => {
  assert.deepEqual(computeLessonFlow([], null), { total: 0, completedCount: 0, position: 0, percent: 0, next: null, courseComplete: false });
  const noActive = computeLessonFlow(lessons([false, false]), null);
  assert.equal(noActive.position, 0);
  assert.equal(noActive.next, null);
});
