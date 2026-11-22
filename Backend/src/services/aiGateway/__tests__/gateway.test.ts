// AI gateway unit tests: budget waits, Retry-After, tier pause on 429,
// fail-fast errors, tier -> deployment mapping and concurrency caps.
// Azure is mocked at the service boundary; time is jest's fake clock.
import { callAzureChatCompletionFull } from '../../ai/azureChatCompletionService';
import { generateImage } from '../../ai/azureImageService';
import { buildGatewayConfig } from '../config';
import { RollingBudget } from '../bucket';
import { __resetGatewayForTests, gatewayChat, gatewayImage, getGatewayStats, GatewayError } from '..';

jest.mock('../../ai/azureChatCompletionService', () => ({ callAzureChatCompletionFull: jest.fn() }));
jest.mock('../../ai/azureImageService', () => ({
  ...jest.requireActual('../../ai/azureImageService'),
  generateImage: jest.fn(),
}));

const chat = jest.mocked(callAzureChatCompletionFull);
const image = jest.mocked(generateImage);

function httpError(status: number, headers: Record<string, string> = {}, message = `HTTP ${status}`) {
  return Object.assign(new Error(message), { status, headers: new Headers(headers) });
}

const ok = (tokens = 100) => ({ content: '{"ok":true}', usage: { promptTokens: tokens / 2, completionTokens: tokens / 2 } });
const msg = (chars: number) => [{ role: 'user' as const, content: 'x'.repeat(chars) }];

beforeEach(() => {
  jest.useFakeTimers({ now: new Date('2026-11-22T12:00:00Z') });
  chat.mockReset();
  image.mockReset();
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  __resetGatewayForTests(
    buildGatewayConfig({ defaultDeployment: 'gpt-4o-default', mainDeployment: 'gpt-4o-main', miniDeployment: 'gpt-4o-mini', imageDeployment: 'gpt-image-2', tpmMain: 10_000, tpmMini: 60_000, imageRpm: 3 })
  );
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('RollingBudget', () => {
  it('reports the wait until enough tokens leave the 60 s window', () => {
    let now = 0;
    const b = new RollingBudget(1000, Infinity, () => now);
    b.reserve(800);
    now = 10_000;
    expect(b.waitMs(100)).toBe(0);
    b.reserve(100);
    expect(b.waitMs(500)).toBe(50_000); // the 800 entry leaves at t=60 s
    now = 60_001;
    expect(b.waitMs(500)).toBe(0);
  });

  it('reconciles an estimate with the real usage', () => {
    const b = new RollingBudget(1000, Infinity, () => 0);
    const id = b.reserve(900);
    b.reconcile(id, 100);
    expect(b.usedTokens()).toBe(100);
  });
});

describe('gatewayChat', () => {
  it('resolves main and mini to their deployments, falling back to the default', async () => {
    chat.mockResolvedValue(ok());
    const main = await gatewayChat({ tier: 'main', messages: msg(10), label: 't' });
    const mini = await gatewayChat({ tier: 'mini', messages: msg(10), label: 't' });
    expect(main.deployment).toBe('gpt-4o-main');
    expect(mini.deployment).toBe('gpt-4o-mini');
    expect(chat.mock.calls[0][0]).toMatchObject({ deployment: 'gpt-4o-main', maxRounds: 1 });
    expect(chat.mock.calls[1][0]).toMatchObject({ deployment: 'gpt-4o-mini' });

    const fallback = buildGatewayConfig({ defaultDeployment: 'gpt-4o-default', mainDeployment: '', miniDeployment: '' });
    expect(fallback.main.deployment).toBe('gpt-4o-default');
    expect(fallback.mini.deployment).toBe('gpt-4o-default');
    expect(fallback.main.tokensPerMinute).toBe(Math.floor(30_000 * 0.85));
  });

  it('makes a caller wait when the token budget is spent', async () => {
    // Budget is 8500 tokens/min. First call reserves ~8000 (output tokens).
    chat.mockResolvedValue({ content: 'a', usage: { promptTokens: 4000, completionTokens: 4000 } });
    await gatewayChat({ tier: 'main', messages: msg(10), maxOutputTokens: 8000, label: 'first' });
    let done = false;
    const second = gatewayChat({ tier: 'main', messages: msg(10), maxOutputTokens: 2000, label: 'second' }).then((r) => {
      done = true;
      return r;
    });
    await jest.advanceTimersByTimeAsync(30_000);
    expect(done).toBe(false);
    expect(chat).toHaveBeenCalledTimes(1);
    expect(getGatewayStats().find((s) => s.tier === 'main')!.queued).toBe(1);
    await jest.advanceTimersByTimeAsync(31_000);
    const r = await second;
    expect(done).toBe(true);
    expect(r.waitedMs).toBeGreaterThanOrEqual(59_000);
  });

  it('honours retry-after-ms on a 429 and pauses the whole tier', async () => {
    chat.mockRejectedValueOnce(httpError(429, { 'retry-after-ms': '20000' })).mockResolvedValue(ok());
    const first = gatewayChat({ tier: 'main', messages: msg(10), label: 'a' });
    await jest.advanceTimersByTimeAsync(0);
    // Another caller arriving during the pause must not reach Azure either.
    const other = gatewayChat({ tier: 'main', messages: msg(10), priority: 'interactive', label: 'b' });
    await jest.advanceTimersByTimeAsync(19_000);
    expect(chat).toHaveBeenCalledTimes(1);
    const stats = getGatewayStats().find((s) => s.tier === 'main')!;
    expect(stats.rateLimitedLastHour).toBe(1);
    expect(stats.pausedUntil).not.toBeNull();
    // Mini is a separate tier and is not paused.
    await expect(gatewayChat({ tier: 'mini', messages: msg(10), label: 'c' })).resolves.toBeTruthy();
    await jest.advanceTimersByTimeAsync(2_000);
    const [a, b] = await Promise.all([first, other]);
    expect(a.attempts).toBe(2);
    expect(b.attempts).toBe(1);
  });

  it('honours a Retry-After header in seconds', async () => {
    chat.mockRejectedValueOnce(httpError(503, { 'retry-after': '7' })).mockResolvedValue(ok());
    const p = gatewayChat({ tier: 'mini', messages: msg(10), label: 'a' });
    await jest.advanceTimersByTimeAsync(6_900);
    expect(chat).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(200);
    await expect(p).resolves.toMatchObject({ attempts: 2 });
  });

  it('fails fast on non-retryable errors', async () => {
    chat.mockRejectedValueOnce(httpError(400, {}, 'content_filter: blocked'));
    await expect(gatewayChat({ tier: 'main', messages: msg(10), label: 'a' })).rejects.toMatchObject({ kind: 'CONTENT_FILTER', attempts: 1 });
    chat.mockRejectedValueOnce(httpError(401));
    const err = await gatewayChat({ tier: 'main', messages: msg(10), label: 'a' }).catch((e) => e);
    expect(err).toBeInstanceOf(GatewayError);
    expect(err.kind).toBe('AUTH');
    expect(chat).toHaveBeenCalledTimes(2);
  });

  it('gives up after 6 attempts with exponential backoff', async () => {
    jest.spyOn(Math, 'random').mockReturnValue(1);
    chat.mockRejectedValue(httpError(500));
    const p = gatewayChat({ tier: 'mini', messages: msg(10), label: 'a' }).catch((e) => e);
    // 2 + 4 + 8 + 16 + 32 s between the 6 attempts.
    await jest.advanceTimersByTimeAsync(62_000);
    const err = await p;
    expect(err).toBeInstanceOf(GatewayError);
    expect(err.attempts).toBe(6);
    expect(chat).toHaveBeenCalledTimes(6);
  });

  it('respects the per-tier concurrency cap (main = 2)', async () => {
    let running = 0;
    let peak = 0;
    chat.mockImplementation(async () => {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, 1_000));
      running -= 1;
      return ok(10);
    });
    const calls = Array.from({ length: 5 }, (_, i) => gatewayChat({ tier: 'main', messages: msg(10), maxOutputTokens: 10, label: `c${i}` }));
    await jest.advanceTimersByTimeAsync(0);
    expect(getGatewayStats().find((s) => s.tier === 'main')).toMatchObject({ running: 2, queued: 3 });
    await jest.advanceTimersByTimeAsync(5_000);
    await Promise.all(calls);
    expect(peak).toBe(2);
  });

  it('serves interactive callers before pipeline ones', async () => {
    const order: string[] = [];
    chat.mockImplementation(async (o) => {
      order.push(String(o.messages[0].content));
      await new Promise((r) => setTimeout(r, 100));
      return ok(10);
    });
    const label = 'p';
    const busy = [1, 2].map((i) => gatewayChat({ tier: 'main', messages: [{ role: 'user', content: `busy${i}` }], maxOutputTokens: 1, label }));
    const pipe = gatewayChat({ tier: 'main', messages: [{ role: 'user', content: 'pipeline' }], maxOutputTokens: 1, priority: 'pipeline', label });
    const ui = gatewayChat({ tier: 'main', messages: [{ role: 'user', content: 'interactive' }], maxOutputTokens: 1, priority: 'interactive', label });
    await jest.advanceTimersByTimeAsync(1_000);
    await Promise.all([...busy, pipe, ui]);
    expect(order.indexOf('interactive')).toBeLessThan(order.indexOf('pipeline'));
  });
});

describe('gatewayImage', () => {
  const success = { success: true as const, deployment: 'gpt-image-2', latencyMs: 1, requestId: null, mimeType: 'image/png', byteSize: 1, buffer: Buffer.from('x') };
  const failure = (c: 'QUOTA_OR_RATE_LIMIT' | 'CONTENT_FILTER', status: number, retryAfterMs?: number) => ({
    success: false as const,
    deployment: 'gpt-image-2',
    latencyMs: 1,
    requestId: null,
    httpStatus: status,
    errorClassification: c,
    safeErrorMessage: c,
    retryAfterMs,
  });

  it('retries a rate-limited image after Retry-After', async () => {
    image.mockResolvedValueOnce(failure('QUOTA_OR_RATE_LIMIT', 429, 10_000)).mockResolvedValueOnce(success);
    const p = gatewayImage({ prompt: 'p' });
    await jest.advanceTimersByTimeAsync(9_000);
    expect(image).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(2_000);
    await expect(p).resolves.toMatchObject({ success: true, attempts: 2 });
  });

  it('returns a content-filter failure at once, without retrying', async () => {
    image.mockResolvedValueOnce(failure('CONTENT_FILTER', 400));
    await expect(gatewayImage({ prompt: 'p' })).resolves.toMatchObject({ success: false, errorClassification: 'CONTENT_FILTER', attempts: 1 });
    expect(image).toHaveBeenCalledTimes(1);
  });

  it('keeps image requests under the per-minute cap (3 RPM -> 2 working)', async () => {
    image.mockResolvedValue(success);
    const all = [1, 2, 3].map(() => gatewayImage({ prompt: 'p' }));
    await jest.advanceTimersByTimeAsync(1_000);
    expect(image).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(60_000);
    await Promise.all(all);
    expect(image).toHaveBeenCalledTimes(3);
  });
});
