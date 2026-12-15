// Run: node --test src/components/exam/evidence/__tests__/evidenceCore.test.ts (Node >= 22.18 strips TS types).
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { CLIENT_COOLDOWN_MS, CLIENT_MAX_FRAMES, CLIENT_MIN_GAP_MS, createFrameBudget, fitWithin, normalizeConfidence, reasonFor } from '../evidenceCore.ts';

test('the same violation type is held back for the cooldown, a different one only for the short gap', () => {
  const budget = createFrameBudget();
  assert.equal(budget.tryTake('TAB_SWITCH', 1_000), true);
  assert.equal(budget.tryTake('TAB_SWITCH', 1_000 + CLIENT_COOLDOWN_MS - 1), false);
  // another type right away is still blocked by the global gap between uploads...
  assert.equal(budget.tryTake('FACE_MISSING', 1_000 + CLIENT_MIN_GAP_MS - 1), false);
  // ...and allowed once that gap has passed
  assert.equal(budget.tryTake('FACE_MISSING', 1_000 + CLIENT_MIN_GAP_MS), true);
  // the first type is free again after its own cooldown
  assert.equal(budget.tryTake('TAB_SWITCH', 1_000 + CLIENT_COOLDOWN_MS), true);
});

test('a refused attempt does not restart the cooldown', () => {
  const budget = createFrameBudget();
  assert.equal(budget.tryTake('LOOKING_AWAY', 0), true);
  assert.equal(budget.tryTake('LOOKING_AWAY', CLIENT_COOLDOWN_MS - 10), false);
  assert.equal(budget.tryTake('LOOKING_AWAY', CLIENT_COOLDOWN_MS), true);
});

test('no more than the per-attempt cap is ever allowed', () => {
  const budget = createFrameBudget();
  const types = ['TAB_SWITCH', 'COPY_PASTE', 'FULLSCREEN_EXIT', 'FACE_MISSING', 'MULTIPLE_FACES', 'LOOKING_AWAY', 'BACKGROUND_VOICE'];
  let taken = 0;
  for (let i = 0; i < CLIENT_MAX_FRAMES + 20; i++) {
    const now = i * (CLIENT_COOLDOWN_MS + 1);
    if (budget.tryTake(types[i % types.length], now)) taken++;
  }
  assert.equal(taken, CLIENT_MAX_FRAMES);
  assert.equal(budget.count(), CLIENT_MAX_FRAMES);
});

test('fitWithin shrinks the longest edge, keeps the ratio and never enlarges', () => {
  assert.deepEqual(fitWithin(1920, 1080, 640), { width: 640, height: 360 });
  assert.deepEqual(fitWithin(720, 1280, 640), { width: 360, height: 640 });
  assert.deepEqual(fitWithin(320, 240, 640), { width: 320, height: 240 });
  assert.deepEqual(fitWithin(0, 0, 640), { width: 0, height: 0 });
});

test('the reason code is derived from what happened, and stays inside the server whitelist', () => {
  const allowed = ['tab_hidden', 'window_blur', 'fullscreen_exit', 'paste', 'no_face', 'multiple_faces', 'face_off_center', 'voice_level'];
  assert.equal(reasonFor('tab', true), 'tab_hidden');
  assert.equal(reasonFor('tab', false), 'window_blur');
  assert.equal(reasonFor('fullscreen', false), 'fullscreen_exit');
  assert.equal(reasonFor('copyPaste', false), 'paste');
  assert.equal(reasonFor('faceMissing', false), 'no_face');
  assert.equal(reasonFor('multipleFaces', false), 'multiple_faces');
  assert.equal(reasonFor('lookingAway', false), 'face_off_center');
  assert.equal(reasonFor('backgroundVoice', false), 'voice_level');
  for (const kind of ['tab', 'fullscreen', 'copyPaste', 'faceMissing', 'multipleFaces', 'lookingAway', 'backgroundVoice'] as const) {
    assert.ok(allowed.includes(reasonFor(kind, false)));
  }
});

test('confidence is clamped to 0..1 with two decimals, anything else is dropped', () => {
  assert.equal(normalizeConfidence(0.9137), 0.91);
  assert.equal(normalizeConfidence(1.7), 1);
  assert.equal(normalizeConfidence(-0.2), 0);
  assert.equal(normalizeConfidence(NaN), undefined);
  assert.equal(normalizeConfidence(undefined), undefined);
  assert.equal(normalizeConfidence('0.5'), undefined);
});
