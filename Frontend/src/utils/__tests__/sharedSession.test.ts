// Run: node --test src/utils/__tests__/sharedSession.test.ts (Node >= 22.18 strips TS types).
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { decideSharedSession, sharedCookieDomain } from '../sharedSession.ts';

test('another domain published a different session: adopt it, keeping its remember flag', () => {
  assert.deepEqual(decideSharedSession('r.abc', null, false), { kind: 'adopt', token: 'abc', remember: true });
  assert.deepEqual(decideSharedSession('s.abc', 'old', true), { kind: 'adopt', token: 'abc', remember: false });
});

test('same token in the cookie and locally: nothing to do', () => {
  assert.deepEqual(decideSharedSession('r.abc', 'abc', true), { kind: 'none' });
});

test('cookie gone after this domain took part: the user signed out elsewhere', () => {
  assert.deepEqual(decideSharedSession(null, 'abc', true), { kind: 'signOut' });
});

test('a session from before the feature existed is published once, never wiped', () => {
  assert.deepEqual(decideSharedSession(null, 'abc', false), { kind: 'publish' });
  assert.deepEqual(decideSharedSession(null, null, false), { kind: 'none' });
  assert.deepEqual(decideSharedSession(null, null, true), { kind: 'none' });
});

test('a malformed cookie is ignored and never signs anyone out', () => {
  assert.deepEqual(decideSharedSession('garbage', 'abc', true), { kind: 'none' });
  assert.deepEqual(decideSharedSession('x.abc', null, false), { kind: 'none' });
});

test('the feature is off without a valid parent domain for this host', () => {
  delete process.env.NEXT_PUBLIC_AUTH_COOKIE_DOMAIN;
  assert.equal(sharedCookieDomain('aia.cdc.org.ge'), null);
  process.env.NEXT_PUBLIC_AUTH_COOKIE_DOMAIN = '.cdc.org.ge';
  assert.equal(sharedCookieDomain('aia.cdc.org.ge'), 'cdc.org.ge');
  assert.equal(sharedCookieDomain('cdc.org.ge'), 'cdc.org.ge');
  assert.equal(sharedCookieDomain('www.cdc.org.ge'), 'cdc.org.ge');
  assert.equal(sharedCookieDomain('evilcdc.org.ge'), null);
  assert.equal(sharedCookieDomain('cdc.org.ge.evil.com'), null);
  assert.equal(sharedCookieDomain('my-preview.vercel.app'), null);
  process.env.NEXT_PUBLIC_AUTH_COOKIE_DOMAIN = 'ge';
  assert.equal(sharedCookieDomain('cdc.org.ge'), null); // a bare public suffix is never accepted
  delete process.env.NEXT_PUBLIC_AUTH_COOKIE_DOMAIN;
});
