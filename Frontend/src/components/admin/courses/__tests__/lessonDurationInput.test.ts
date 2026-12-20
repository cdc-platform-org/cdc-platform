// Run: node --test src/components/admin/courses/__tests__/lessonDurationInput.test.ts (Node >= 22.18 strips TS types).
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { MAX_LESSON_MINUTES, clockOf, minutesOf, secondsFromMinutes } from '../lessonDurationInput.ts';

test('the input shows whole minutes; an unset length is empty', () => {
  assert.equal(minutesOf(0), '');
  assert.equal(minutesOf(null), '');
  assert.equal(minutesOf(2100), '35');
  assert.equal(minutesOf(1010), '17'); // a real video of 16:50
  assert.equal(minutesOf(20), '1');
});

test('only whole minutes from 1 to the Backend cap are stored, as seconds', () => {
  assert.equal(secondsFromMinutes('15'), 900);
  assert.equal(secondsFromMinutes(' 20 '), 1200);
  assert.equal(secondsFromMinutes(String(MAX_LESSON_MINUTES)), MAX_LESSON_MINUTES * 60);
  for (const bad of ['', '0', '301', '12.5', '-5', 'abc', '1e2']) assert.equal(secondsFromMinutes(bad), null, bad);
  assert.equal(MAX_LESSON_MINUTES, 300); // = Backend services/learning/lessonDuration.ts MAX_LESSON_MINUTES
});

test('the clock is the player\'s m:ss', () => {
  assert.equal(clockOf(2100), '35:00');
  assert.equal(clockOf(1010), '16:50');
  assert.equal(clockOf(65), '1:05');
});
