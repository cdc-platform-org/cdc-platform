// Run: node --test src/components/courses/codeStudio/__tests__/practiceHints.test.ts (Node >= 22.18 strips TS types).
// The hint ladder of the practice coach: task steps, then the live result, then the console.
import test from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { MAX_STEPS, hintAt, taskSteps } from '../practiceHints.ts';

test('numbered and bulleted lines are the steps', () => {
  assert.deepEqual(taskSteps('1. Make a heading\n2) Add a button\n- Style it'), ['Make a heading', 'Add a button', 'Style it']);
});

test('without lines it falls back to sentences, capped in count and length', () => {
  assert.deepEqual(taskSteps('Make a page. Add a button.'), ['Make a page.', 'Add a button.']);
  assert.equal(taskSteps(Array.from({ length: 12 }, (_, i) => `Step ${i}.`).join(' ')).length, MAX_STEPS);
  assert.ok(taskSteps('x'.repeat(500))[0].length <= 220);
});

test('no task, no steps', () => {
  assert.deepEqual(taskSteps(null), []);
  assert.deepEqual(taskSteps('  '), []);
});

test('the ladder walks the steps, then the result, then the console, then stays', () => {
  const steps = ['a', 'b'];
  assert.deepEqual({ ...hintAt(steps, 0) }, { kind: 'step', target: 'editor', step: 'a', index: 1, total: 2 });
  assert.equal(hintAt(steps, 1).step, 'b');
  assert.equal(hintAt(steps, 2).target, 'preview');
  assert.equal(hintAt(steps, 3).target, 'console');
  assert.equal(hintAt(steps, 9).kind, 'done');
  assert.equal(hintAt([], 0).kind, 'run');
});
