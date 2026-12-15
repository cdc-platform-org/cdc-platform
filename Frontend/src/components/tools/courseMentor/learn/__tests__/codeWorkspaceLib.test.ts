// Run: node --test src/components/tools/courseMentor/learn/__tests__/codeWorkspaceLib.test.ts (Node >= 22.18 strips TS types).
// Coding-task detection, run mode and the answer text sent to the grader (code + last run output).
import test from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { buildAnswer, isCodingTask, runModeOf, stripRunOutput } from '../codeWorkspaceLib.ts';

test('only coding and debugging tasks get the workspace', () => {
  assert.equal(isCodingTask('CODING'), true);
  assert.equal(isCodingTask('DEBUGGING'), true);
  assert.equal(isCodingTask('QUIZ'), false);
  assert.equal(isCodingTask('DESIGN'), false);
});

test('run mode: web languages run, others are editor + AI check only', () => {
  assert.equal(runModeOf('JavaScript', 'x'), 'js');
  assert.equal(runModeOf('html', 'x'), 'html');
  assert.equal(runModeOf('Python', 'print(1)'), null);
  assert.equal(runModeOf(undefined, 'def f():\n  pass'), null);
  assert.equal(runModeOf(undefined, '<h1>Hi</h1>'), 'html');
  assert.equal(runModeOf(undefined, 'console.log(1)'), 'js');
});

test('answer carries the run output and strips back to the code', () => {
  const code = 'console.log(2+2)';
  const answer = buildAnswer(code, [{ level: 'log', text: '4' }, { level: 'error', text: 'boom' }]);
  assert.match(answer, /Run output/);
  assert.match(answer, /\[error\] boom/);
  assert.equal(stripRunOutput(answer), code);
  assert.equal(buildAnswer(code, []), code);
});

test('a huge program keeps its code and drops the output', () => {
  const code = 'x'.repeat(19_990);
  const answer = buildAnswer(code, [{ level: 'log', text: 'out' }]);
  assert.equal(answer, code);
  assert.ok(answer.length <= 20_000);
});
