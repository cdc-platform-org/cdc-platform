// Run: node --test src/utils/__tests__/tbilisiTime.test.ts (Node >= 22.18 strips TS types).
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { formatTbilisi } from '../tbilisiTime.ts';

test('shows the Tbilisi wall-clock time (UTC+4) with the label, not the browser zone', () => {
  const s = formatTbilisi('2026-11-30T21:00:00.000Z');
  assert.match(s, /01:00/);
  assert.match(s, /1 დეკემბერი/);
  assert.ok(s.endsWith('(თბილისი)'));
});

test('19:00 Tbilisi = 15:00 UTC, 24-hour clock', () => {
  assert.match(formatTbilisi(new Date('2026-12-03T15:00:00Z')), /19:00/);
  assert.doesNotMatch(formatTbilisi('2026-12-03T15:00:00Z'), /PM|AM/);
});

test('optional weekday', () => {
  assert.match(formatTbilisi('2026-12-03T15:00:00Z', { weekday: true }), /ხუთშაბათი/);
});
