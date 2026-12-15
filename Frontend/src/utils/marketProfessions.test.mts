// Unit tests for utils/marketProfessions.ts: the API answer is untrusted data, so the normaliser must keep only well-formed rows,
// cap them per category and never let a bad row break the page. Run: node --test src/utils/marketProfessions.test.mts
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_PER_KIND, normalizeMarketProfessions, splitByKind } from './marketProfessions.ts';

const row = (over: Record<string, unknown> = {}) => ({
  slug: 'ai-automation-specialist',
  kind: 'TRENDING',
  title: 'AI automation specialist',
  shortSummary: 'Connects AI tools into the daily work of a team.',
  detailedExplanation: 'long text',
  whatYouBuild: ['a', 'b', 'c'],
  toolsAndSkills: ['x', 'y', 'z'],
  marketOutlook: 'growing',
  syllabusSeedTags: ['automation', 'prompting'],
  ...over,
});

test('anything that is not a list gives an empty list', () => {
  for (const bad of [null, undefined, 'x', 42, {}, { professions: [] }]) assert.deepEqual(normalizeMarketProfessions(bad), []);
});

test('a well-formed row is kept with its fields', () => {
  const [p] = normalizeMarketProfessions([row()]);
  assert.equal(p.slug, 'ai-automation-specialist');
  assert.equal(p.kind, 'TRENDING');
  assert.equal(p.title, 'AI automation specialist');
  assert.equal(p.shortSummary, 'Connects AI tools into the daily work of a team.');
  assert.deepEqual(p.syllabusSeedTags, ['automation', 'prompting']);
});

test('rows with a missing slug or title, an unknown kind or the wrong types are dropped, the rest stays', () => {
  const list = normalizeMarketProfessions([
    row({ slug: 'ok-one' }),
    row({ slug: '' }),
    row({ slug: 'no-title', title: '   ' }),
    row({ slug: 'bad-kind', kind: 'OTHER' }),
    row({ slug: 'num-title', title: 7 }),
    'text',
    null,
    row({ slug: 'ok-two', kind: 'FUTURE' }),
  ]);
  assert.deepEqual(list.map((p) => p.slug), ['ok-one', 'ok-two']);
});

test('text is trimmed and capped, a missing summary becomes an empty string', () => {
  const [p] = normalizeMarketProfessions([row({ title: `  ${'T'.repeat(200)}  `, shortSummary: undefined })]);
  assert.equal(p.title.length, 80);
  assert.equal(p.shortSummary, '');
  const [q] = normalizeMarketProfessions([row({ shortSummary: 'S'.repeat(900) })]);
  assert.equal(q.shortSummary.length, 320);
});

test('a repeated slug is listed once (the first one wins)', () => {
  const list = normalizeMarketProfessions([row({ title: 'First' }), row({ title: 'Second' })]);
  assert.equal(list.length, 1);
  assert.equal(list[0].title, 'First');
});

test('seed tags keep only strings and at most ten', () => {
  const [p] = normalizeMarketProfessions([row({ syllabusSeedTags: ['a1', 5, null, ...Array.from({ length: 20 }, (_, i) => `tag-${i}`)] })]);
  assert.equal(p.syllabusSeedTags.length, 10);
  assert.ok(p.syllabusSeedTags.every((t) => typeof t === 'string'));
});

test('each category is capped, order is kept and the two categories are split', () => {
  const many = (kind: string, n: number) => Array.from({ length: n }, (_, i) => row({ slug: `${kind.toLowerCase()}-${i}`, kind, title: `${kind} ${i}` }));
  const { trending, future } = splitByKind(normalizeMarketProfessions([...many('TRENDING', 12), ...many('FUTURE', 3)]));
  assert.equal(trending.length, MAX_PER_KIND);
  assert.equal(future.length, 3);
  assert.equal(trending[0].slug, 'trending-0');
  assert.equal(trending[MAX_PER_KIND - 1].slug, `trending-${MAX_PER_KIND - 1}`);
  assert.ok(future.every((p) => p.kind === 'FUTURE'));
});
