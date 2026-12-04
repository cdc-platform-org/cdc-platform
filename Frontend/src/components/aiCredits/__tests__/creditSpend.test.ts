// Run: node --test src/components/aiCredits/__tests__/creditSpend.test.ts (Node >= 22.18 strips TS types).
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { previewSpend } from '../creditSpend.ts';

test('monthly credits are spent first', () => {
  assert.deepEqual(previewSpend({ metered: true, monthlyLeft: 80, topupBalance: 75 }, 5), { fromMonthly: 5, fromExtra: 0, enough: true });
});

test('the rest comes from the extra (top-up) credits when the monthly ones run out', () => {
  assert.deepEqual(previewSpend({ metered: true, monthlyLeft: 3, topupBalance: 75 }, 5), { fromMonthly: 3, fromExtra: 2, enough: true });
});

test('not enough in both balances is reported, never a negative balance', () => {
  assert.deepEqual(previewSpend({ metered: true, monthlyLeft: 1, topupBalance: 2 }, 5), { fromMonthly: 1, fromExtra: 2, enough: false });
  assert.deepEqual(previewSpend({ metered: true, monthlyLeft: -4, topupBalance: 0 }, 1), { fromMonthly: 0, fromExtra: 0, enough: false });
});

test('people who are not metered see no cost line', () => {
  assert.equal(previewSpend({ metered: false, monthlyLeft: 0, topupBalance: 0 }, 5), null);
  assert.equal(previewSpend(null, 5), null);
});
