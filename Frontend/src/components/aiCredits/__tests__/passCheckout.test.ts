// Run: node --test src/components/aiCredits/__tests__/passCheckout.test.ts (Node >= 22.18 strips TS types).
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { passCheckoutError, passCheckoutStep } from '../passCheckout.ts';

test('a BOG payment page answer sends the browser there', () => {
  assert.deepEqual(
    passCheckoutStep({ paymentId: 'p1', redirectUrl: 'https://payment.bog.ge/?order_id=abc' }),
    { kind: 'redirect', url: 'https://payment.bog.ge/?order_id=abc' },
  );
});

test('admin, course and admin-grant access is never charged: the tool is already included', () => {
  assert.deepEqual(passCheckoutStep({ included: true, enrolled: true, redirectUrl: null }), { kind: 'included' });
  assert.deepEqual(passCheckoutStep({ enrolled: true, redirectUrl: null }), { kind: 'included' });
});

test('only an https address leaves the site: other schemes or garbage are an error', () => {
  assert.deepEqual(passCheckoutStep({ redirectUrl: 'javascript:alert(1)' }), { kind: 'error' });
  assert.deepEqual(passCheckoutStep({ redirectUrl: ' JAVASCRIPT:alert(1)' }), { kind: 'error' });
  assert.deepEqual(passCheckoutStep({ redirectUrl: 'http://payment.bog.ge/?order_id=abc' }), { kind: 'error' });
  assert.deepEqual(passCheckoutStep({ redirectUrl: 'not a url' }), { kind: 'error' });
});

test('an empty answer is an error, never a silent no-op', () => {
  assert.deepEqual(passCheckoutStep({ redirectUrl: null }), { kind: 'error' });
  assert.deepEqual(passCheckoutStep(null), { kind: 'error' });
});

test('a tool that is not on sale is told apart from a failure worth retrying', () => {
  assert.equal(passCheckoutError({ response: { status: 403, data: { code: 'TOOL_NOT_AVAILABLE', message: 'x' } } }), 'notAvailable');
  assert.equal(passCheckoutError({ response: { status: 502, data: { message: 'BOG down' } } }), 'error');
  assert.equal(passCheckoutError({ response: { status: 429, data: 'Too many requests' } }), 'error');
  assert.equal(passCheckoutError(new Error('Network Error')), 'error');
  assert.equal(passCheckoutError(null), 'error');
});
