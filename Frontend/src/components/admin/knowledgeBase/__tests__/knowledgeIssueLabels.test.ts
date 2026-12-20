// Run: node --test src/components/admin/knowledgeBase/__tests__/knowledgeIssueLabels.test.ts (Node >= 22.18 strips TS types).
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { ISSUE_TYPE_LABEL, issueUrls, keepListed, toggleAll, toggleOne, trashOutcomeText } from '../knowledgeIssueLabels.ts';

test('every problem type has a Georgian label', () => {
  assert.deepEqual(ISSUE_TYPE_LABEL, { BROKEN_LINK: 'გატეხილი ბმული', OUTDATED: 'მოძველებული', DUPLICATE: 'დუბლიკატი' });
});

test('the URLs of a broken-link problem are read from its detail; anything else gives none', () => {
  assert.deepEqual(issueUrls({ links: [{ url: 'https://a.example/x' }, { url: 7 }, null, { url: 'https://b.example' }] }), ['https://a.example/x', 'https://b.example']);
  assert.deepEqual(issueUrls(null), []);
  assert.deepEqual(issueUrls({ duplicateOf: 'a.md' }), []);
});

test('selection: one row toggles, "select all" selects all then none, a reload keeps only listed ids', () => {
  assert.deepEqual([...toggleOne(new Set(['a']), 'b')].sort(), ['a', 'b']);
  assert.deepEqual([...toggleOne(new Set(['a', 'b']), 'a')], ['b']);
  assert.deepEqual([...toggleAll(new Set(['a']), ['a', 'b'])].sort(), ['a', 'b']);
  assert.deepEqual([...toggleAll(new Set(['a', 'b']), ['a', 'b'])], []);
  assert.deepEqual([...toggleAll(new Set(), [])], []);
  assert.deepEqual([...keepListed(new Set(['a', 'gone']), ['a', 'c'])], ['a']);
});

test('the trash message says how many moved, that their vectors are gone, and what was skipped', () => {
  assert.match(trashOutcomeText(3, 0), /^ურნაში გადავიდა 3 მასალა; მათი ვექტორები ძიებიდან ამოიშალა\./);
  assert.match(trashOutcomeText(0, 2), /^ურნაში არაფერი გადავიდა\. 2 ჩანაწერი გამოტოვდა/);
});
