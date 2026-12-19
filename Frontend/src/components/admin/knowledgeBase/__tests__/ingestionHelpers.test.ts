// Run: node --test src/components/admin/knowledgeBase/__tests__/ingestionHelpers.test.ts (Node >= 22.18 strips TS types).
// Reading the admin's Bulk Import JSON before it is sent (the server checks it all again).
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { BULK_EXAMPLE, BULK_MAX_ITEMS, STALENESS_CHOICES, parseBulkJson } from '../ingestionHelpers.ts';

test('the example in the form is itself a valid import', () => {
  const r = parseBulkJson(BULK_EXAMPLE);
  assert.equal(r.error, null);
  assert.equal(r.items.length, 2);
  assert.deepEqual(r.items[1], { title: 'Figma-ს ფენები', folderSlug: 'design-graphics', content: 'ფენები (Layers) არის ...', stage: 'PENDING' });
});

test('an array or {items: [...]}; aliases url / folder are accepted; unknown fields and bad enum values are dropped', () => {
  const r = parseBulkJson(JSON.stringify({ items: [{ title: 'Prisma', folder: 'programming-web', url: 'https://www.prisma.io/docs/llms.txt', note: 'x', stage: 'LIVE', resourceType: 'OFFICIAL_DOCS' }] }));
  assert.equal(r.error, null);
  assert.deepEqual(r.items, [{ title: 'Prisma', folderSlug: 'programming-web', originUrl: 'https://www.prisma.io/docs/llms.txt', resourceType: 'OFFICIAL_DOCS' }]);
});

test('every broken list says which item and what is missing', () => {
  assert.match(parseBulkJson('[{').error ?? '', /JSON ვერ წაიკითხა/);
  assert.match(parseBulkJson('{"a":1}').error ?? '', /საჭიროა მასივი/);
  assert.equal(parseBulkJson('[]').error, 'სია ცარიელია.');
  assert.match(parseBulkJson('[1]').error ?? '', /^ჩანაწერი 1: უნდა იყოს ობიექტი/);
  assert.match(parseBulkJson('[{"title":"ok","folderSlug":"x","content":"t"},{"folderSlug":"x","content":"t"}]').error ?? '', /^ჩანაწერი 2: სათაური/);
  assert.match(parseBulkJson('[{"title":"ok","content":"t"}]').error ?? '', /საქაღალდე/);
  assert.match(parseBulkJson('[{"title":"ok","folderSlug":"x"}]').error ?? '', /content.*originUrl/);
  const tooMany = JSON.stringify(Array.from({ length: BULK_MAX_ITEMS + 1 }, (_, i) => ({ title: `t${i}`, folderSlug: 'x', content: 'c' })));
  assert.match(parseBulkJson(tooMany).error ?? '', /მაქსიმუმ 50/);
});

test('staleness choices start with "never" and are whole days within the server limit', () => {
  assert.equal(STALENESS_CHOICES[0].days, null);
  for (const c of STALENESS_CHOICES.slice(1)) assert.ok(Number.isInteger(c.days) && (c.days as number) >= 1 && (c.days as number) <= 3650);
});
