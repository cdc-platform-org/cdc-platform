// Run: node --test src/components/englishVoice/__tests__/englishVoiceLogic.test.ts (Node >= 22.18 strips TS types).
// The pure rules of the voice practice: the browser pronunciation score, the compact startup brief (hard cap) and English-course detection.
import test from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { scorePhrase } from '../pronunciation.ts';
// @ts-expect-error TS5097
import { compactStartup, SENT_MAX } from '../startupContext.ts';
// @ts-expect-error TS5097
import { isEnglishCourse } from '../isEnglishCourse.ts';

test('a full match scores 100, punctuation and capitals are ignored', () => {
  assert.equal(scorePhrase('We have eighteen months of runway.', 'we have eighteen months of runway').score, 100);
});

test('missing and wrong words lower the score and are marked', () => {
  const r = scorePhrase('Our customers order every morning.', 'our customers every morning');
  assert.equal(r.score, 80);
  assert.deepEqual(r.marks.filter((m: { ok: boolean }) => !m.ok).map((m: { word: string }) => m.word), ['order']);
});

test('words out of order do not count twice; nothing heard is 0; a one-letter slip on a long word is forgiven', () => {
  assert.equal(scorePhrase('We sell coffee.', '').score, 0);
  assert.equal(scorePhrase('We deliver quickly.', 'we deliver quickky').score, 100);
  assert.ok(scorePhrase('red green blue yellow', 'yellow blue green red').score <= 25);
});

test('the startup brief is cut to the cap, links are dropped, an empty brief sends nothing', () => {
  assert.equal(compactStartup({ idea: '', customer: '', goal: '', fileName: '', fileText: '' }), '');
  const long = compactStartup({ idea: 'x'.repeat(300), customer: 'y'.repeat(200), goal: 'INVESTOR', fileName: 'a.md', fileText: `see https://example.com/secret ${'z '.repeat(2000)}` });
  assert.ok(long.length <= SENT_MAX);
  assert.ok(!long.includes('https://'));
  assert.ok(long.startsWith('Startup: '));
  assert.match(compactStartup({ idea: 'Coffee', customer: '', goal: 'CLIENT', fileName: '', fileText: '' }), /Goal: talk to a client\./);
});

test('English courses are recognised in several site languages', () => {
  assert.equal(isEnglishCourse(['Photoshop basics', null]), false);
  assert.equal(isEnglishCourse(['ბიზნეს ინგლისური']), true);
  assert.equal(isEnglishCourse(['Startup English: pitch']), true);
});

test('numbers are not scored: digits heard for spelled-out numbers (and the reverse) cost nothing', () => {
  assert.equal(scorePhrase('Our MRR is twelve thousand dollars.', 'our MRR is $12,000').score, 100);
  assert.equal(scorePhrase('We have 18 months of runway.', 'we have eighteen months of runway').score, 100);
});
