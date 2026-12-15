// Run: node --test src/utils/__tests__/sharedSession.test.ts (Node >= 22.18 strips TS types).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { cookieHoldsOtherToken, decideSharedSession, markSharedParticipation, publishSharedSession, readSharedSession, revokeSharedSession, sharedCookieDomain } from '../sharedSession.ts';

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
  process.env.NEXT_PUBLIC_AUTH_COOKIE_DOMAIN = 'org.ge';
  assert.equal(sharedCookieDomain('cdc.org.ge'), null); // neither is a two-label public suffix such as org.ge
  delete process.env.NEXT_PUBLIC_AUTH_COOKIE_DOMAIN;
});

// A tiny browser: localStorage plus a cookie jar that honours "expires in the past" as delete, one per simulated domain.
// Two domains share the jar (same parent domain) but each has its own localStorage, like the real thing.
function makeBrowser() {
  const jar = new Map<string, string>();
  const doc = {
    get cookie() {
      return [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    },
    set cookie(line: string) {
      const [pair, ...attrs] = line.split(';').map((x) => x.trim());
      const eq = pair.indexOf('=');
      const name = pair.slice(0, eq);
      const value = pair.slice(eq + 1);
      const expired = attrs.some((a) => a.toLowerCase().startsWith('expires=') && Date.parse(a.slice(8)) < Date.now());
      if (expired) jar.delete(name);
      else jar.set(name, value);
    },
  };
  const domain = (hostname: string) => {
    const store = new Map<string, string>();
    const win = {
      location: { hostname, protocol: 'https:' },
      localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
    };
    return {
      run<T>(fn: () => T): T {
        Object.assign(globalThis, { window: win, document: doc, location: win.location });
        return fn();
      },
    };
  };
  return { domain };
}

test('logging out on the domain where the user signed in also signs out a domain that adopted the session', () => {
  process.env.NEXT_PUBLIC_AUTH_COOKIE_DOMAIN = '.cdc.org.ge';
  const { domain } = makeBrowser();
  const www = domain('www.cdc.org.ge');
  const aia = domain('aia.cdc.org.ge');

  www.run(() => publishSharedSession('tok1', true)); // sign in on www
  const adopt = aia.run(() => readSharedSession(null)); // open aia: it picks the session up
  assert.deepEqual(adopt, { kind: 'adopt', token: 'tok1', remember: true });
  aia.run(() => markSharedParticipation()); // what syncSharedSession does after storing the adopted token

  www.run(() => revokeSharedSession()); // log out on www
  // aia still holds tok1 locally, the cookie is gone: it must sign out, never re-publish the old token.
  assert.deepEqual(aia.run(() => readSharedSession('tok1')), { kind: 'signOut' });

  // Without the participation mark (the bug this guards against) aia would have decided to publish tok1 again.
  const other = makeBrowser();
  const wwwB = other.domain('www.cdc.org.ge');
  const aiaB = other.domain('aia.cdc.org.ge');
  wwwB.run(() => publishSharedSession('tok2', true));
  wwwB.run(() => revokeSharedSession());
  assert.deepEqual(aiaB.run(() => readSharedSession('tok2')), { kind: 'publish' });
  delete process.env.NEXT_PUBLIC_AUTH_COOKIE_DOMAIN;
});

test('an undecodable cookie is garbage, not a sign-out', () => {
  process.env.NEXT_PUBLIC_AUTH_COOKIE_DOMAIN = '.cdc.org.ge';
  const { domain } = makeBrowser();
  const aia = domain('aia.cdc.org.ge');
  aia.run(() => {
    (globalThis as unknown as { document: { cookie: string } }).document.cookie = '__Secure-cdc_sso=%E0%A4%A; path=/';
    markSharedParticipation();
  });
  assert.deepEqual(aia.run(() => readSharedSession('tok')), { kind: 'none' });
  delete process.env.NEXT_PUBLIC_AUTH_COOKIE_DOMAIN;
});

test('a refusal of an old token does not delete a newer shared session (password change with another domain open)', () => {
  process.env.NEXT_PUBLIC_AUTH_COOKIE_DOMAIN = '.cdc.org.ge';
  const { domain } = makeBrowser();
  const www = domain('www.cdc.org.ge');
  const aia = domain('aia.cdc.org.ge');
  www.run(() => publishSharedSession('old', true));
  aia.run(() => markSharedParticipation());
  www.run(() => publishSharedSession('new', true)); // password changed on www: the server revoked "old"
  aia.run(() => revokeSharedSession('old')); // aia's open tab gets a 401 for "old"
  assert.deepEqual(www.run(() => readSharedSession('new')), { kind: 'none' }); // www is still signed in
  assert.deepEqual(aia.run(() => readSharedSession(null)), { kind: 'adopt', token: 'new', remember: true }); // and aia picks the new one up
  aia.run(() => revokeSharedSession('new')); // a refusal of the CURRENT token does end the shared session
  assert.deepEqual(www.run(() => readSharedSession('new')), { kind: 'signOut' });
  // An explicit logout (no token given) always ends it.
  www.run(() => publishSharedSession('x', true));
  aia.run(() => markSharedParticipation()); // aia adopted "x"
  www.run(() => revokeSharedSession());
  assert.deepEqual(aia.run(() => readSharedSession('x')), { kind: 'signOut' });
  assert.equal(cookieHoldsOtherToken('r.a', 'b'), true);
  assert.equal(cookieHoldsOtherToken('r.a', 'a'), false);
  assert.equal(cookieHoldsOtherToken(null, 'a'), false);
  assert.equal(cookieHoldsOtherToken('?', 'a'), false);
  assert.equal(cookieHoldsOtherToken('r.a', null), false);
  delete process.env.NEXT_PUBLIC_AUTH_COOKIE_DOMAIN;
});

// authStorage.ts imports its siblings without a ".ts" extension (the Next.js way), which `node --test` cannot resolve, so the wiring of the adopt
// branch cannot be run here. This guard fails if the line that makes a logout elsewhere stick (the adopting domain must mark itself as a participant,
// otherwise it re-publishes the old token once the cookie is gone) is ever removed from syncSharedSession.
test('syncSharedSession marks a domain that adopted the shared session as a participant', () => {
  const src = readFileSync(new URL('../authStorage.ts', import.meta.url), 'utf8');
  assert.match(src, /action\.kind === 'adopt'[\s\S]*?markSharedParticipation\(\);[\s\S]*?return true;/);
});
