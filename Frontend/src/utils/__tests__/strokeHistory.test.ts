// Run: node --test src/utils/__tests__/strokeHistory.test.ts (from Frontend/; Node >= 22.18 strips TS types).
// Brush / eraser history of the stencil touch-up (../strokeHistory.ts): add, undo, redo, an undoable reset, and the
// "nothing changed" check that keeps already generated files when the dialog is applied without edits.
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { addStroke, clearStrokes, redoStroke, sameStrokes, strokeHistory, undoStroke } from '../strokeHistory.ts';

const fill = { points: [100, 900, 300, 905], width: 24, erase: false }; // a black line under the collar
const wipe = { points: [40, 40], width: 12, erase: true }; // a white dot over a speck

test('strokes add up, undo and redo step through them, and a new stroke clears redo', () => {
  const a = addStroke(addStroke(strokeHistory(), fill), wipe);
  assert.deepEqual(a.strokes, [fill, wipe]);
  const undone = undoStroke(a);
  assert.deepEqual(undone.strokes, [fill]);
  assert.deepEqual(redoStroke(undone).strokes, [fill, wipe]);
  assert.equal(addStroke(undone, wipe).future.length, 0);
  assert.equal(undoStroke(strokeHistory()).strokes.length, 0);
});

test('back to the AI stencil is one more step that Undo takes back', () => {
  const a = addStroke(strokeHistory(), fill);
  const reset = clearStrokes(a);
  assert.deepEqual(reset.strokes, []);
  assert.deepEqual(undoStroke(reset).strokes, [fill]);
  const empty = strokeHistory();
  assert.equal(clearStrokes(empty), empty); // nothing to clear: no empty undo step
});

test('a history that starts from earlier strokes is "unchanged" until something is drawn or undone', () => {
  const start = [fill];
  const h = strokeHistory(start);
  assert.equal(sameStrokes(h.strokes, start), true);
  assert.equal(sameStrokes(undoStroke(h).strokes, start), true); // nothing to undo yet: the same list
  const drawn = addStroke(h, wipe);
  assert.equal(sameStrokes(drawn.strokes, start), false);
  assert.equal(sameStrokes(undoStroke(drawn).strokes, start), true); // drawn and taken back: unchanged again
});
