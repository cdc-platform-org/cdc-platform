// Run: node --test src/utils/__tests__/etsyOrderNumber.test.ts (Node >= 22.18 strips TS types).
// The CASES table is mirrored in Backend/src/services/marketplace/__tests__/etsyAccessNormalize.test.ts
// so the form and the API clean the input identically.
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { cleanEtsyOrderInput, normalizeEtsyEmail, normalizeEtsyOrderNumber } from '../etsyOrderNumber.ts';

const CASES: [string, unknown, string | null][] = [
  ['plain digits', '3123456789', '3123456789'],
  ['leading hash', '#3123456789', '3123456789'],
  ['hash and spaces around', '  # 3123456789  ', '3123456789'],
  ['grouped by spaces', '3123 456 789', '3123456789'],
  ['grouped one digit first', '3 123 456 789', '3123456789'],
  ['grouped by commas', '3,123,456,789', '3123456789'],
  ['grouped by dashes', '3-123-456-789', '3123456789'],
  ['grouped by dots', '3.123.456.789', '3123456789'],
  ['full-width digits', '３１２３４５６７８９', '3123456789'],
  ['zero-width space from a copy', '3123456789\u200B', '3123456789'],
  ['non-breaking spaces', '\u00A03123456789\u00A0', '3123456789'],
  ['number given as a JSON number', 3123456789, '3123456789'],
  ['"Order #" prefix', 'Order #3123456789', '3123456789'],
  ['"No." prefix', 'No. 3123456789', '3123456789'],
  ['pasted line with item count', 'Order #3123456789 (2 items)', '3123456789'],
  ['pasted line with comma and count', 'Order number: 3123456789, 2 items', '3123456789'],
  ['date before the number', 'Ordered 2026-11-27, order #3123456789', '3123456789'],
  ['order page link', 'https://www.etsy.com/your/orders/3123456789', '3123456789'],
  ['grouped number inside a sentence', 'Order #3 123 456 789 (2 items)', '3123456789'],
  ['shortest accepted', '123456', '123456'],
  ['longest accepted', '123456789012', '123456789012'],
  ['too short', '12345', null],
  ['too long', '1234567890123', null],
  ['only a hash', '#', null],
  ['letters only', 'abc', null],
  ['too few digits in a sentence', 'Order #12', null],
  ['empty', '', null],
  ['whitespace only', '   ', null],
  ['null', null, null],
  ['undefined', undefined, null],
  ['object', { a: 1 }, null],
];

for (const [name, input, expected] of CASES) {
  test(`normalizeEtsyOrderNumber: ${name}`, () => {
    assert.equal(normalizeEtsyOrderNumber(input), expected);
  });
}

test('normalizeEtsyOrderNumber ignores everything past 500 characters', () => {
  assert.equal(normalizeEtsyOrderNumber(`${'x'.repeat(600)} 3123456789`), null);
});

test('cleanEtsyOrderInput keeps typed digits and light separators', () => {
  assert.equal(cleanEtsyOrderInput('3123'), '3123');
  assert.equal(cleanEtsyOrderInput('3123 456'), '3123 456');
  assert.equal(cleanEtsyOrderInput('#3123456789'), '3123456789');
});

test('cleanEtsyOrderInput pulls the number out of a pasted sentence', () => {
  assert.equal(cleanEtsyOrderInput('Order #3123456789 (2 items)'), '3123456789');
  assert.equal(cleanEtsyOrderInput('https://www.etsy.com/your/orders/3123456789'), '3123456789');
});

test('cleanEtsyOrderInput drops stray letters while typing and stays bounded', () => {
  assert.equal(cleanEtsyOrderInput('Order'), '');
  assert.equal(cleanEtsyOrderInput('a3b1c2'), '312');
  assert.ok(cleanEtsyOrderInput('3'.repeat(100)).length <= 24);
});

test('normalizeEtsyEmail trims, lower-cases and rejects incomplete addresses', () => {
  assert.equal(normalizeEtsyEmail('  Buyer@Example.COM '), 'buyer@example.com');
  assert.equal(normalizeEtsyEmail('buyer@'), null);
  assert.equal(normalizeEtsyEmail('buyer@example'), null);
  assert.equal(normalizeEtsyEmail('not an email'), null);
  assert.equal(normalizeEtsyEmail(''), null);
});

test('what the form sends always normalizes to the same digits as the raw text', () => {
  for (const [, input, expected] of CASES) {
    if (typeof input !== 'string' || expected === null) continue;
    assert.equal(normalizeEtsyOrderNumber(cleanEtsyOrderInput(input)), expected);
  }
});
