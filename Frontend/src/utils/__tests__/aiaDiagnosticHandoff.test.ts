// Run: node --test src/utils/__tests__/aiaDiagnosticHandoff.test.ts (Node >= 22.18 strips TS types).
// The goal diagnostic's handoff to the syllabus screening (utils/aiaDiagnosticHandoff.ts) and the message mapping of its failed calls
// (components/skillTest/goalErrors.ts): both are plain functions, tested here without a browser (sessionStorage is a small fake).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { clearDiagnosticHandoff, experienceFromDiagnostic, readDiagnosticHandoff, saveDiagnosticHandoff } from '../aiaDiagnosticHandoff.ts';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { goalErrorKey } from '../../components/skillTest/goalErrors.ts';

const store = new Map<string, string>();
(globalThis as unknown as { window: unknown }).window = {
  sessionStorage: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  },
};
beforeEach(() => store.clear());

test('the diagnostic level becomes the screening experience level', () => {
  assert.equal(experienceFromDiagnostic('BEGINNER'), 'NONE');
  assert.equal(experienceFromDiagnostic('ELEMENTARY'), 'BASIC');
  assert.equal(experienceFromDiagnostic('INTERMEDIATE'), 'INTERMEDIATE');
  assert.equal(experienceFromDiagnostic('ADVANCED'), 'ADVANCED');
  assert.equal(experienceFromDiagnostic('anything else'), 'NONE');
});

test('a saved handoff is read back only for the goal it was made for', () => {
  saveDiagnosticHandoff({ goal: 'learn photoshop', level: 'BASIC', note: 'Gaps: layers; masks.' });
  assert.deepEqual(readDiagnosticHandoff('learn photoshop'), { goal: 'learn photoshop', level: 'BASIC', note: 'Gaps: layers; masks.' });
  assert.deepEqual(readDiagnosticHandoff('  learn photoshop  ')?.level, 'BASIC'); // surrounding spaces do not matter
  assert.equal(readDiagnosticHandoff('learn excel'), null); // another goal: the old summary does not apply
});

test('the note is cut to fit the 500-character field of the screening dialog', () => {
  saveDiagnosticHandoff({ goal: 'g', level: 'NONE', note: 'x'.repeat(900) });
  assert.ok((readDiagnosticHandoff('g')?.note.length ?? 999) <= 480);
});

test('clear removes it, and damaged or foreign data is ignored', () => {
  saveDiagnosticHandoff({ goal: 'g', level: 'NONE', note: 'n' });
  clearDiagnosticHandoff();
  assert.equal(readDiagnosticHandoff('g'), null);
  store.set('cdc_aia_diagnostic', '{not json');
  assert.equal(readDiagnosticHandoff('g'), null);
  store.set('cdc_aia_diagnostic', JSON.stringify({ goal: 'g', level: 'GODMODE', note: 'n' }));
  assert.equal(readDiagnosticHandoff('g'), null);
  store.set('cdc_aia_diagnostic', JSON.stringify({ goal: 'g', level: 'BASIC' }));
  assert.equal(readDiagnosticHandoff('g'), null);
});

test('every failed call maps to a clear message key', () => {
  const failure = (status: number, code?: string) => ({ response: { status, data: code ? { code } : {} } });
  assert.equal(goalErrorKey(failure(429, 'IP_DAILY_LIMIT')), 'goal.errors.ipDaily');
  assert.equal(goalErrorKey(failure(429)), 'goal.errors.tooMany');
  assert.equal(goalErrorKey(failure(503, 'DAILY_CEILING')), 'goal.errors.busy');
  assert.equal(goalErrorKey(failure(503, 'AI_BUSY')), 'goal.errors.busy');
  assert.equal(goalErrorKey(failure(503, 'AI_UNAVAILABLE')), 'goal.errors.unavailable');
  assert.equal(goalErrorKey(failure(422, 'GOAL_NOT_SUITABLE')), 'goal.errors.notSuitable');
  assert.equal(goalErrorKey(failure(403, 'BAD_SESSION')), 'goal.errors.expired');
  assert.equal(goalErrorKey(failure(400)), 'goal.errors.invalid');
  assert.equal(goalErrorKey(failure(502, 'BAD_MODEL_OUTPUT')), 'goal.errors.failed');
  assert.equal(goalErrorKey(failure(500)), 'goal.errors.failed');
  assert.equal(goalErrorKey(new Error('Network Error')), 'goal.errors.network');
  assert.equal(goalErrorKey(null), 'goal.errors.network');
});
