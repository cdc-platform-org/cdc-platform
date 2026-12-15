// Run: node --test src/utils/__tests__/aiaHosts.test.ts (Node >= 22.18 strips TS types).
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { aiaCanonicalOrigin, aiaLink, isAiaHost, parseAiaHosts } from '../aiaHosts.ts';

test('an unset or empty env means no Aia domain at all', () => {
  assert.deepEqual(parseAiaHosts(undefined), []);
  assert.deepEqual(parseAiaHosts(' , '), []);
  assert.equal(isAiaHost('aia.cdc.org.ge', []), false);
  assert.equal(aiaCanonicalOrigin([]), null);
  assert.equal(aiaLink('/skill-test', []), '/skill-test');
});

test('hosts are trimmed, lowercased and stripped of scheme and port', () => {
  assert.deepEqual(parseAiaHosts('aia.cdc.org.ge, AIA.localhost:3000 ,https://x.example.com/'), ['aia.cdc.org.ge', 'aia.localhost', 'x.example.com']);
});

test('only exact listed hosts match, with www and a port; look-alikes and the main site do not', () => {
  const hosts = parseAiaHosts('aia.cdc.org.ge,aia.localhost:3000');
  assert.equal(isAiaHost('aia.cdc.org.ge', hosts), true);
  assert.equal(isAiaHost('AIA.cdc.org.ge:443', hosts), true);
  assert.equal(isAiaHost('www.aia.cdc.org.ge', hosts), true);
  assert.equal(isAiaHost('aia.localhost:3000', hosts), true);
  assert.equal(isAiaHost('cdc.org.ge', hosts), false);
  assert.equal(isAiaHost('www.cdc.org.ge', hosts), false);
  assert.equal(isAiaHost('evil-aia.cdc.org.ge', hosts), false);
  assert.equal(isAiaHost('aia.cdc.org.ge.evil.com', hosts), false);
  assert.equal(isAiaHost(null, hosts), false);
});

test('the public origin is the first real domain; aia.localhost is never linked from the main site', () => {
  assert.equal(aiaCanonicalOrigin(['aia.localhost', 'aia.cdc.org.ge']), 'https://aia.cdc.org.ge');
  assert.equal(aiaCanonicalOrigin(['aia.localhost']), 'http://aia.localhost:3000');
  assert.equal(aiaLink('/skill-test', ['aia.cdc.org.ge']), 'https://aia.cdc.org.ge');
  assert.equal(aiaLink('/skill-test', ['aia.localhost']), '/skill-test');
});
