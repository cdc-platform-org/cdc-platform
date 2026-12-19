// Run: node --import ./lib/__tests__/resolveTs.mjs --test lib/__tests__/ttsProxy.test.ts (Node >= 22.18 strips TS types; the
// preload resolves the extensionless imports of the app code).
// The Azure read-aloud proxy pages/api/tts.ts: signed-in callers only (the API's GET /auth/me decides, cached a minute), per-user
// caps, a daily character budget, and no Georgian text or voice ever reaches Azure (Georgian is Gemini on the API). No network: fetch is stubbed.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import type { NextApiRequest, NextApiResponse } from 'next';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { bearerToken, createDailyBudget, createFixedWindowLimiter, createSessionVerifier } from '../ttsProxyGuards.ts';
// @ts-expect-error TS5097: see above.
import handler from '../../pages/api/tts.ts';

type FetchArgs = [input: string | URL | Request, init?: RequestInit];
const originalFetch = globalThis.fetch;
const originalKey = process.env.AZURE_SPEECH_KEY;
const originalRegion = process.env.AZURE_SPEECH_REGION;
afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalKey === undefined) delete process.env.AZURE_SPEECH_KEY; else process.env.AZURE_SPEECH_KEY = originalKey;
  if (originalRegion === undefined) delete process.env.AZURE_SPEECH_REGION; else process.env.AZURE_SPEECH_REGION = originalRegion;
});

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

// ---- guards -------------------------------------------------------------------------------------------------------------------

test('bearerToken reads only a real Bearer header', () => {
  assert.equal(bearerToken('Bearer abc.def'), 'abc.def');
  assert.equal(bearerToken(['Bearer one', 'Bearer two']), 'one');
  for (const header of [undefined, '', 'Basic abc', 'Bearer ', 'bearer abc']) assert.equal(bearerToken(header), null, String(header));
});

test('session verifier: no header costs no lookup; a good token is cached for the TTL; a refused one is asked again', async () => {
  let clock = 1_000;
  const asked: string[] = [];
  const fetchImpl = async (...[url, init]: FetchArgs) => {
    const auth = new Headers(init?.headers).get('Authorization') ?? '';
    asked.push(`${String(url)} ${auth}`);
    return auth === 'Bearer good' ? json(200, { user: { id: 'u-1', email: 'x@example.test' } }) : json(401, { message: 'Invalid or expired token.' });
  };
  const verify = createSessionVerifier({ apiBase: 'https://api.example.test/api', fetchImpl: fetchImpl as typeof fetch, now: () => clock, ttlMs: 60_000 });

  assert.deepEqual(await verify(undefined), { kind: 'none' });
  assert.equal(asked.length, 0);

  assert.deepEqual(await verify('Bearer good'), { kind: 'ok', userId: 'u-1' });
  assert.deepEqual(asked, ['https://api.example.test/api/auth/me Bearer good']);
  clock += 59_000;
  assert.deepEqual(await verify('Bearer good'), { kind: 'ok', userId: 'u-1' });
  assert.equal(asked.length, 1, 'served from the cache inside the TTL');
  clock += 2_000;
  await verify('Bearer good');
  assert.equal(asked.length, 2, 'asked again once the TTL is over, so a revoked session ends within a minute');

  assert.deepEqual(await verify('Bearer stolen-or-expired'), { kind: 'invalid' });
  assert.deepEqual(await verify('Bearer stolen-or-expired'), { kind: 'invalid' });
  assert.equal(asked.length, 4, 'refusals are not cached');
});

test('session verifier fails closed when the API cannot answer, and parallel requests share one lookup', async () => {
  const down = createSessionVerifier({ apiBase: 'https://api.example.test/api', fetchImpl: (async () => { throw new TypeError('fetch failed'); }) as typeof fetch });
  assert.deepEqual(await down('Bearer good'), { kind: 'unavailable' });
  const broken = createSessionVerifier({ apiBase: 'https://api.example.test/api', fetchImpl: (async () => json(503, {})) as typeof fetch });
  assert.deepEqual(await broken('Bearer good'), { kind: 'unavailable' });
  const noId = createSessionVerifier({ apiBase: 'https://api.example.test/api', fetchImpl: (async () => json(200, { user: {} })) as typeof fetch });
  assert.deepEqual(await noId('Bearer good'), { kind: 'unavailable' });

  let lookups = 0;
  const slow = createSessionVerifier({
    apiBase: 'https://api.example.test/api',
    fetchImpl: (async () => { lookups += 1; await new Promise((r) => setTimeout(r, 10)); return json(200, { user: { id: 'u-2' } }); }) as typeof fetch,
  });
  const results = await Promise.all([slow('Bearer t'), slow('Bearer t'), slow('Bearer t')]);
  assert.equal(lookups, 1);
  assert.ok(results.every((r: { kind: string }) => r.kind === 'ok'));
});

test('fixed-window limiter: max per window per key, Retry-After until the window ends, bounded memory', () => {
  let clock = 0;
  const limiter = createFixedWindowLimiter({ max: 2, windowMs: 10_000, now: () => clock, maxKeys: 3 });
  assert.deepEqual(limiter.hit('a'), { ok: true });
  assert.deepEqual(limiter.hit('a'), { ok: true });
  clock = 4_000;
  assert.deepEqual(limiter.hit('a'), { ok: false, retryAfterSec: 6 });
  assert.deepEqual(limiter.hit('b'), { ok: true }, 'other keys keep their own count');
  clock = 10_000;
  assert.deepEqual(limiter.hit('a'), { ok: true }, 'a new window starts');
  // Past maxKeys the oldest window is dropped instead of growing the map: 'a' (1 hit so far in this window) starts over at 0.
  limiter.hit('c');
  limiter.hit('d');
  limiter.hit('e');
  assert.deepEqual(limiter.hit('a'), { ok: true });
  assert.deepEqual(limiter.hit('a'), { ok: true }, 'without the eviction this would be the third hit of the window');
});

test('daily budget: holds what is in flight, counts only what the provider billed, starts again at the next UTC day', () => {
  let clock = Date.parse('2026-12-19T23:59:00Z');
  const budget = createDailyBudget(1000, () => clock);
  assert.equal(budget.reserve(600), true);
  assert.equal(budget.reserve(600), false, 'a parallel request cannot pass against the same remainder');
  budget.release(600, false); // the call failed: nothing used
  assert.deepEqual(budget.snapshot(), { day: '2026-12-19', used: 0, inFlight: 0 });
  assert.equal(budget.reserve(900), true);
  budget.release(900, true);
  assert.equal(budget.reserve(200), false);
  assert.equal(budget.secondsToNextDay(), 60);
  clock = Date.parse('2026-12-20T00:00:01Z');
  assert.equal(budget.reserve(1000), true);
});

// ---- the handler --------------------------------------------------------------------------------------------------------------

// Tokens that the stubbed API accepts: `user-<id>` -> that user. Each test uses its own tokens and IP, because the handler's cache and
// limiters live for the whole module.
function stubNetwork(options: { azureStatus?: number; apiDown?: boolean } = {}) {
  const calls = { authMe: 0, azure: [] as string[] };
  globalThis.fetch = (async (...[url, init]: FetchArgs) => {
    const href = String(url);
    if (href.endsWith('/auth/me')) {
      calls.authMe += 1;
      if (options.apiDown) throw new TypeError('fetch failed');
      const token = new Headers(init?.headers).get('Authorization')?.replace('Bearer ', '') ?? '';
      return token.startsWith('user-') ? json(200, { user: { id: token.slice(5) } }) : json(401, { message: 'Invalid or expired token.' });
    }
    if (href.includes('.tts.speech.microsoft.com/')) {
      calls.azure.push(String(init?.body));
      return options.azureStatus ? new Response('', { status: options.azureStatus }) : new Response(new Uint8Array([73, 68, 51]));
    }
    throw new Error(`unexpected fetch ${href}`);
  }) as typeof fetch;
  process.env.AZURE_SPEECH_KEY = 'test-only';
  process.env.AZURE_SPEECH_REGION = 'test-only';
  return calls;
}

async function callProxy(options: { method?: string; body?: unknown; token?: string; ip: string }) {
  let status = 0;
  let payload: unknown;
  const headers: Record<string, unknown> = {};
  const res = {
    status(code: number) { status = code; return res; },
    json(value: unknown) { payload = value; return res; },
    send(value: unknown) { payload = value; return res; },
    setHeader(key: string, value: unknown) { headers[key] = value; return res; },
  };
  const req = {
    method: options.method ?? 'POST',
    body: options.body,
    query: {},
    headers: { 'x-forwarded-for': options.ip, ...(options.token ? { authorization: `Bearer ${options.token}` } : {}) },
    socket: { remoteAddress: '10.0.0.1' },
  };
  await handler(req as unknown as NextApiRequest, res as unknown as NextApiResponse);
  return { status, payload: payload as { error?: string; code?: string }, headers };
}

const english = { text: 'Hello there. This is an English paragraph.', voice: 'en-US-JennyNeural', speed: 1 };

test('POST only: GET (text in the URL) is gone', async () => {
  const calls = stubNetwork();
  const result = await callProxy({ method: 'GET', ip: '192.0.2.1', token: 'user-get' });
  assert.equal(result.status, 405);
  assert.equal(result.headers.Allow, 'POST');
  assert.equal(calls.azure.length, 0);
});

test('signed out or a refused token: 401 and Azure is never called; the API unreachable: 503 (fail closed)', async () => {
  const calls = stubNetwork();
  const anonymous = await callProxy({ body: english, ip: '192.0.2.2' });
  assert.equal(anonymous.status, 401);
  assert.equal(calls.authMe, 0, 'no lookup without a token');
  assert.equal((await callProxy({ body: english, ip: '192.0.2.2', token: 'forged' })).status, 401);
  assert.equal(calls.azure.length, 0);

  stubNetwork({ apiDown: true });
  const down = await callProxy({ body: english, ip: '192.0.2.3', token: 'user-down' });
  assert.equal(down.status, 503);
  assert.equal(down.headers['Retry-After'], '5');
});

test('a signed-in reader gets English audio from Azure, and the next chunk reuses the cached session', async () => {
  const calls = stubNetwork();
  const first = await callProxy({ body: english, ip: '192.0.2.4', token: 'user-reader' });
  assert.equal(first.status, 200);
  assert.ok(calls.azure[0].includes('name="en-US-JennyNeural"'));
  assert.equal((await callProxy({ body: { ...english, text: 'Second chunk.' }, ip: '192.0.2.4', token: 'user-reader' })).status, 200);
  assert.equal(calls.authMe, 1);
});

test('Georgian never reaches Azure: Georgian text under an English voice, a ka-GE voice and the gemini voice are refused', async () => {
  const calls = stubNetwork();
  const ip = '192.0.2.5';
  const token = 'user-ka';
  const georgianText = await callProxy({ body: { text: 'გამარჯობა, ეს არის ქართული ტექსტი.', voice: 'en-US-JennyNeural' }, ip, token });
  assert.equal(georgianText.status, 400);
  assert.equal(georgianText.payload.code, 'georgian_uses_gemini');
  // A tutor answer with code is still Georgian (same 20% line as the API's /tts/read-aloud, which accepts it).
  const mixed = 'ფუნქცია useState აბრუნებს state-ს და setState ფუნქციას: const [count, setCount] = useState(0);';
  assert.equal((await callProxy({ body: { text: mixed, voice: 'en-US-JennyNeural' }, ip, token })).status, 400);
  assert.equal((await callProxy({ body: { text: 'Hello', voice: 'ka-GE-EkaNeural' }, ip, token })).status, 400);
  assert.equal((await callProxy({ body: { text: 'Hello', voice: 'gemini' }, ip, token })).status, 400);
  assert.equal(calls.azure.length, 0);
  // One Georgian word in an English paragraph is English (the API refuses it), so it is read here: no text falls between the two.
  const englishWithWord = 'Please read this whole English paragraph aloud for me, და thanks a lot for doing it.';
  assert.equal((await callProxy({ body: { text: englishWithWord, voice: 'en-US-JennyNeural' }, ip, token })).status, 200);
});

test('Azure refusing the key is an operator problem (501), not "sign in" (401)', async () => {
  stubNetwork({ azureStatus: 401 });
  assert.equal((await callProxy({ body: english, ip: '192.0.2.6', token: 'user-key' })).status, 501);
  stubNetwork({ azureStatus: 500 });
  assert.equal((await callProxy({ body: english, ip: '192.0.2.6', token: 'user-key' })).status, 502);
});

test('per-user cap: 40 requests in 10 minutes, then 429 with Retry-After, also from another IP', async () => {
  const calls = stubNetwork();
  const statuses: number[] = [];
  for (let i = 0; i < 40; i += 1) statuses.push((await callProxy({ body: english, ip: `198.51.100.${i % 2}`, token: 'user-busy' })).status);
  assert.ok(statuses.every((s) => s === 200));
  const refused = await callProxy({ body: english, ip: '198.51.100.99', token: 'user-busy' });
  assert.equal(refused.status, 429);
  assert.ok(Number(refused.headers['Retry-After']) > 0);
  assert.equal(calls.azure.length, 40);
  assert.equal((await callProxy({ body: english, ip: '198.51.100.99', token: 'user-other' })).status, 200, 'other users are not affected');
});

test('Georgian behind a code fence: as written it is under 20%, as Azure would read it it is Georgian, so it is refused', async () => {
  const calls = stubNetwork();
  const text = `გამარჯობა, ეს არის ქართული ტექსტი.\n\`\`\`\n${'a'.repeat(200)}\n\`\`\``;
  const result = await callProxy({ body: { text, voice: 'en-US-AvaMultilingualNeural' }, ip: '192.0.2.7', token: 'user-fence' });
  assert.equal(result.status, 400);
  assert.equal(result.payload.code, 'georgian_uses_gemini');
  assert.equal(calls.azure.length, 0);
});

test('daily character budget (TTS_PROXY_DAILY_CHARS, metered on the SSML): failed calls are free, parallel calls cannot overshoot', async () => {
  // One short English request is about 320 SSML characters: 700 fits two, not three.
  process.env.TTS_PROXY_DAILY_CHARS = '700';
  // A fresh copy of the route reads the small budget (the query string makes Node load the module again).
  // @ts-expect-error TS2307: a module URL with a query string has no type declaration.
  const { default: freshHandler } = await import('../../pages/api/tts.ts?budget');
  delete process.env.TTS_PROXY_DAILY_CHARS;
  const call = async (text: string) => {
    let status = 0;
    const res = { status(code: number) { status = code; return res; }, json() { return res; }, send() { return res; }, setHeader() { return res; } };
    await freshHandler({ method: 'POST', body: { text, voice: 'en-US-JennyNeural' }, query: {}, headers: { authorization: 'Bearer user-budget' }, socket: {} }, res);
    return status;
  };
  stubNetwork({ azureStatus: 500 });
  assert.equal(await call('Forty characters of English text here!!.'), 502); // failed: not counted
  stubNetwork();
  assert.equal(await call('Forty characters of English text here!!.'), 200); // ~320 used
  // Two at once against the remaining ~380: the first holds its share before Azure answers, so the second is refused.
  const parallel = await Promise.all([call('Another forty characters of English....'), call('And a third forty characters, English..')]);
  assert.deepEqual([...parallel].sort(), [200, 429]);
});
