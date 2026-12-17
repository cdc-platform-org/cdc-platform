// Run: node --import ./lib/__tests__/resolveTs.mjs --test lib/__tests__/ogShare.test.ts (Node >= 22.18 strips TS types; the
// preload resolves the extensionless imports of the app code).
// Covers the pure logic behind the share images: id / slug validation, private-host blocking, the defensive cover fetch,
// which banner a page / entity is shared with per language (no network - fetch is stubbed) and the static card registry.
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { fetchBlogMeta, fetchCourseMeta, fetchCoverBytes, fetchProductMeta, isPrivateHost, isValidEntityId, isValidSlug } from '../ogEntityMeta.ts';
// @ts-expect-error TS5097: see above.
import { OG_PAGES, resolveOgPage } from '../ogPages.ts';
// @ts-expect-error TS5097: see above.
import { pageCoverUrl } from '../ogPageCovers.ts';
// @ts-expect-error TS5097: see above.
import { ogImagePath } from '../../src/utils/seo.ts';

test('entity ids: only 8-64 url-safe characters pass', () => {
  assert.equal(isValidEntityId('abcdefgh12'), true);
  assert.equal(isValidEntityId('short'), false);
  assert.equal(isValidEntityId('../../etc/passwd'), false);
  assert.equal(isValidEntityId('a'.repeat(65)), false);
  assert.equal(isValidEntityId(undefined), false);
  assert.equal(isValidEntityId(['abcdefgh12']), false);
});

test('blog slugs: url-safe only, short ones allowed', () => {
  assert.equal(isValidSlug('ai'), true);
  assert.equal(isValidSlug('post-61bf16c6'), true);
  assert.equal(isValidSlug('../admin'), false);
  assert.equal(isValidSlug('a b'), false);
  assert.equal(isValidSlug('a'.repeat(121)), false);
  assert.equal(isValidSlug(undefined), false);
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

test('cover fetch: bodies over 8 MiB are dropped, a declared oversize is refused before reading', async () => {
  await withFetch(async () => png('x'.repeat(8 * 1024 * 1024 + 1)), async () => assert.equal(await fetchCoverBytes('https://cdn.example.com/big.png'), null));
  let pulled = 0;
  const endless = new ReadableStream<Uint8Array>({ pull(c) { pulled++; c.enqueue(new Uint8Array(1024 * 1024)); } });
  await withFetch(async () => new Response(endless, { headers: { 'content-type': 'image/png' } }), async () => assert.equal(await fetchCoverBytes('https://cdn.example.com/bomb.png'), null));
  assert.ok(pulled <= 10, `stopped reading after ${pulled} MiB`);
  await withFetch(async () => new Response('x', { headers: { 'content-type': 'image/png', 'content-length': String(9 * 1024 * 1024) } }), async () => assert.equal(await fetchCoverBytes('https://cdn.example.com/declared.png'), null));
});

test('cover fetch: only raster images (no svg / tiff), and it asks for an uncompressed body', async () => {
  let headers: Headers | undefined;
  await withFetch(async (_u, i) => { headers = new Headers(i?.headers); return png('abc', 'image/webp; charset=binary'); }, async () => {
    assert.equal((await fetchCoverBytes('https://cdn.example.com/a.webp'))?.toString(), 'abc');
  });
  assert.equal(headers?.get('accept-encoding'), 'identity');
  for (const type of ['image/svg+xml', 'image/tiff', 'application/octet-stream']) {
    await withFetch(async () => png('abc', type), async () => assert.equal(await fetchCoverBytes('https://cdn.example.com/a'), null, type));
  }
});

test('card registry: known keys resolve, prototype keys and unknowns do not', () => {
  assert.equal(resolveOgPage('aia'), OG_PAGES.aia);
  for (const k of ['constructor', '__proto__', 'toString', 'nope', undefined, ['aia']]) assert.equal(resolveOgPage(k), null, String(k));
});

test('card registry: every card has Georgian and English copy and a logo; paths carry the language and the design version', () => {
  for (const [key, card] of Object.entries(OG_PAGES) as [string, any][]) {
    assert.ok(card.logo && card.ka.title && card.ka.subtitle && card.en.title && card.en.subtitle, key);
  }
  assert.equal(ogImagePath('/api/og/page/aia', 'ka'), '/api/og/page/aia?v=2');
  assert.equal(ogImagePath('/api/og/page/aia', undefined), '/api/og/page/aia?v=2');
  assert.equal(ogImagePath('/api/og/page/aia', 'en'), '/api/og/page/aia?lang=en&v=2');
  assert.equal(ogImagePath('/api/og/course/abc', 'de'), '/api/og/course/abc?lang=en&v=2');
});

const api = (routes: Record<string, unknown>) => async (u: URL) => {
  const hit = Object.entries(routes).find(([path]) => u.pathname.endsWith(path));
  return hit ? new Response(JSON.stringify({ data: hit[1] }), { headers: { 'content-type': 'application/json' } }) : new Response('nope', { status: 404 });
};

test('page banners: a tool cover by language (empty side falls back), none -> null', async () => {
  const catalog = { content: { tools: [{ slug: 'qr-generator', imageUrl: 'https://cdn.example.com/qr-ka.webp', imageUrlEn: '' }, { slug: 'cnc-dxf', imageUrl: 'https://cdn.example.com/dxf-ka.webp', imageUrlEn: 'https://cdn.example.com/dxf-en.webp' }, { slug: 'bare' }] } };
  await withFetch(api({ '/site-content/tool-catalog': catalog }), async () => {
    assert.equal(await pageCoverUrl({ kind: 'tool', slug: 'qr-generator' }, 'en'), 'https://cdn.example.com/qr-ka.webp');
    assert.equal(await pageCoverUrl({ kind: 'tool', slug: 'cnc-dxf' }, 'ka'), 'https://cdn.example.com/dxf-ka.webp');
    assert.equal(await pageCoverUrl({ kind: 'tool', slug: 'cnc-dxf' }, 'en'), 'https://cdn.example.com/dxf-en.webp');
    assert.equal(await pageCoverUrl({ kind: 'tool', slug: 'bare' }, 'ka'), null);
    assert.equal(await pageCoverUrl({ kind: 'tool', slug: 'missing' }, 'ka'), null);
  });
  await withFetch(async () => new Response('down', { status: 503 }), async () => {
    assert.equal(await pageCoverUrl({ kind: 'tool', slug: 'qr-generator' }, 'ka'), null);
  });
});

test('page banners: the AIA banner only inside its active window', async () => {
  const banner = { content: { ka: { imageUrl: 'https://cdn.example.com/aia-ka.webp' }, en: { imageUrl: '' }, activeFrom: '2026-12-01', activeTo: '2026-12-31' } };
  await withFetch(api({ '/site-content/aia-banner': banner }), async () => {
    assert.equal(await pageCoverUrl({ kind: 'aia-banner' }, 'en', new Date('2026-12-17T10:00:00Z')), 'https://cdn.example.com/aia-ka.webp');
    assert.equal(await pageCoverUrl({ kind: 'aia-banner' }, 'ka', new Date('2027-01-02T10:00:00Z')), null);
  });
});

test('entities: title and cover follow the language; hidden products and unknown ids yield null', async () => {
  const course = { title: 'კურსი', titleEn: 'Course', thumbnailUrl: 'https://cdn.example.com/thumb.webp', coverImageUrl: 'https://cdn.example.com/cover-ka.webp', coverImageUrlEn: 'https://cdn.example.com/cover-en.webp' };
  const post = { title: 'სტატია', titleEn: null, imageUrl: 'https://cdn.example.com/' + 'p'.repeat(150) + '.webp' };
  await withFetch(api({ '/courses/course-12345': course, '/blog/my-post': post, '/products/prod-12345': { title: 'x', status: 'DRAFT', imageUrl: 'https://cdn.example.com/p.webp' } }), async () => {
    assert.deepEqual(await fetchCourseMeta('course-12345', false), { title: 'კურსი', imageUrl: 'https://cdn.example.com/cover-ka.webp' });
    assert.deepEqual(await fetchCourseMeta('course-12345', true), { title: 'Course', imageUrl: 'https://cdn.example.com/cover-en.webp' });
    // A long CDN URL is kept whole (cutting it would fetch nothing); a missing English title falls back to the Georgian one.
    assert.deepEqual(await fetchBlogMeta('my-post', true), { title: 'სტატია', imageUrl: post.imageUrl });
    assert.equal(await fetchProductMeta('prod-12345', false), null);
    assert.equal(await fetchCourseMeta('nope-12345', false), null);
  });
});
