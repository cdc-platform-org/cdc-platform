// Run: node --test lib/__tests__/ogShare.test.ts (Node >= 22.18 strips TS types).
// Covers the security-relevant pure logic behind the share cards: id validation, private-host blocking,
// the defensive cover fetch (no network - fetch is stubbed) and the static card registry.
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { fetchCoverBytes, isPrivateHost, isValidEntityId } from '../ogEntityMeta.ts';
// @ts-expect-error TS5097: see above.
import { OG_PAGES, ogPagePath, resolveOgPage } from '../ogPages.ts';

test('entity ids: only 8-64 url-safe characters pass', () => {
  assert.equal(isValidEntityId('abcdefgh12'), true);
  assert.equal(isValidEntityId('short'), false);
  assert.equal(isValidEntityId('../../etc/passwd'), false);
  assert.equal(isValidEntityId('a'.repeat(65)), false);
  assert.equal(isValidEntityId(undefined), false);
  assert.equal(isValidEntityId(['abcdefgh12']), false);
});

test('private, loopback, link-local and metadata hosts are blocked', () => {
  for (const h of ['localhost', 'app.localhost', 'db.internal', 'printer.local', '127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.1', '192.168.1.1', '169.254.169.254', '0.0.0.0', '[::1]', 'fd00::1', 'fe80::1']) {
    assert.equal(isPrivateHost(h), true, h);
  }
  for (const h of ['res.cloudinary.com', '8.8.8.8', '172.32.0.1', 'cdc.org.ge']) {
    assert.equal(isPrivateHost(h), false, h);
  }
});

async function withFetch(stub: (url: URL, init?: RequestInit) => Promise<Response>, run: () => Promise<void>) {
  const original = globalThis.fetch;
  globalThis.fetch = ((u: URL, init?: RequestInit) => stub(new URL(String(u)), init)) as typeof fetch;
  try { await run(); } finally { globalThis.fetch = original; }
}
const png = (body = 'x', type = 'image/png') => new Response(body, { headers: { 'content-type': type } });

test('cover fetch: never reaches the network for http, private hosts or empty input', async () => {
  let calls = 0;
  await withFetch(async () => { calls++; return png(); }, async () => {
    assert.equal(await fetchCoverBytes(null), null);
    assert.equal(await fetchCoverBytes('http://cdn.example.com/a.png'), null);
    assert.equal(await fetchCoverBytes('https://169.254.169.254/latest/meta-data'), null);
    assert.equal(await fetchCoverBytes('https://localhost/a.png'), null);
    assert.equal(await fetchCoverBytes('not a url'), null);
  });
  assert.equal(calls, 0);
});

test('cover fetch: accepts an https image, refuses redirects, non-images and empty bodies', async () => {
  let init: RequestInit | undefined;
  await withFetch(async (_u, i) => { init = i; return png('abc'); }, async () => {
    assert.equal((await fetchCoverBytes('https://cdn.example.com/a.png'))?.toString(), 'abc');
  });
  assert.equal(init?.redirect, 'error');
  await withFetch(async () => png('<html>', 'text/html'), async () => assert.equal(await fetchCoverBytes('https://cdn.example.com/a'), null));
  await withFetch(async () => png(''), async () => assert.equal(await fetchCoverBytes('https://cdn.example.com/a.png'), null));
  await withFetch(async () => { throw new TypeError('redirect'); }, async () => assert.equal(await fetchCoverBytes('https://cdn.example.com/a.png'), null));
});

test('cover fetch: bodies over 8 MiB are dropped', async () => {
  await withFetch(async () => png('x'.repeat(8 * 1024 * 1024 + 1)), async () => assert.equal(await fetchCoverBytes('https://cdn.example.com/big.png'), null));
});

test('card registry: known keys resolve, prototype keys and unknowns do not', () => {
  assert.equal(resolveOgPage('aia'), OG_PAGES.aia);
  for (const k of ['constructor', '__proto__', 'toString', 'nope', undefined, ['aia']]) assert.equal(resolveOgPage(k), null, String(k));
});

test('card registry: every card has Georgian and English copy and a logo; paths carry the language', () => {
  for (const [key, card] of Object.entries(OG_PAGES) as [string, any][]) {
    assert.ok(card.logo && card.ka.title && card.ka.subtitle && card.en.title && card.en.subtitle, key);
  }
  assert.equal(ogPagePath('aia'), '/api/og/page/aia');
  assert.equal(ogPagePath('aia', 'en'), '/api/og/page/aia?lang=en');
});
