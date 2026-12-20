/**
 * Unit tests for services/ai/aiQuotaService.ts: the rolling-window count, the exact `resetAt`, the soft
 * deep -> fast fallback, recovery once the window has passed, the deterministic "auto" router, the
 * release of a slot after a failed call and the race for the last slot. No database: the service takes
 * an in-memory QuotaStore (the Prisma one is only the default), and the clock is passed in.
 */
import { loadEffortConfig } from '../../../config/aiEffortTiers';
import { QuotaStore, ResolvedTier, classifyMessage, computeWindow, getEffortStatus, resolveEffort } from '../aiQuotaService';

jest.mock('../../../lib/prisma', () => ({ prisma: {} }));

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const CONFIG = { deepLimit: 3, windowMs: 5 * HOUR, autoDeepMinChars: 280 };
const T0 = new Date('2026-12-20T10:00:00.000Z');
const at = (offsetMs: number) => new Date(T0.getTime() + offsetMs);
const deploymentFor = (tier: ResolvedTier) => (tier === 'deep' ? 'main-dep' : 'mini-dep');
const USER = 'user-1';

function memoryStore() {
  const rows: Array<{ id: string; key: string; at: Date }> = [];
  let seq = 0;
  const store: QuotaStore = {
    // Zero-padded ids, so string order = insertion order (the service breaks time ties by id).
    async add(key, when) {
      const id = `r${String(++seq).padStart(4, '0')}`;
      rows.push({ id, key, at: when });
      return id;
    },
    async listSince(key, since) {
      return rows.filter((r) => r.key === key && r.at.getTime() > since.getTime()).map((r) => ({ id: r.id, at: r.at }));
    },
    async remove(id) {
      const i = rows.findIndex((r) => r.id === id);
      if (i >= 0) rows.splice(i, 1);
    },
    async prune(key, before) {
      for (let i = rows.length - 1; i >= 0; i--) if (rows[i].key === key && rows[i].at.getTime() <= before.getTime()) rows.splice(i, 1);
    },
  };
  return { store, rows };
}

const deps = (store: QuotaStore, now: Date) => ({ store, now, config: CONFIG, deploymentFor });
const askDeep = (store: QuotaStore, now: Date, userId = USER) => resolveEffort({ userId, requested: 'deep', message: 'hi' }, deps(store, now));

// Fills the window: three deep requests at T0, T0+10m, T0+20m.
async function exhaust(store: QuotaStore) {
  for (const offset of [0, 10 * MIN, 20 * MIN]) {
    const d = await askDeep(store, at(offset));
    expect(d.meta.usedTier).toBe('deep');
  }
}

beforeEach(() => jest.spyOn(console, 'error').mockImplementation(() => undefined));
afterEach(() => jest.restoreAllMocks());

describe('computeWindow (rolling window count)', () => {
  it('counts only requests strictly inside the window', () => {
    const now = at(5 * HOUR);
    // exactly windowMs old -> already out; 1 ms younger -> still in
    const w = computeWindow([at(0), at(1), at(2 * HOUR)], now, CONFIG);
    expect(w).toEqual({ used: 2, remaining: 1, available: true, resetAt: null });
  });

  it('is exhausted at the limit and resets at oldest request + window (exact ISO time)', () => {
    const w = computeWindow([at(20 * MIN), at(0), at(10 * MIN)], at(30 * MIN), CONFIG);
    expect(w.available).toBe(false);
    expect(w.remaining).toBe(0);
    expect(w.resetAt).toBe('2026-12-20T15:00:00.000Z');
  });

  it('with more requests than the (lowered) limit, resets when enough of the oldest have left', () => {
    const w = computeWindow([at(0), at(10 * MIN), at(20 * MIN), at(30 * MIN)], at(40 * MIN), CONFIG);
    // 4 used, limit 3: the 2nd oldest (T0+10m) must leave -> T0+5h10m
    expect(w.resetAt).toBe(at(5 * HOUR + 10 * MIN).toISOString());
  });

  it('a limit of 0 switches deep off with no reset time', () => {
    expect(computeWindow([], at(0), { ...CONFIG, deepLimit: 0 })).toEqual({ used: 0, remaining: 0, available: false, resetAt: null });
  });
});

describe('resolveEffort: deep quota and the soft fallback', () => {
  it('serves deep from the strong deployment and records the request', async () => {
    const { store, rows } = memoryStore();
    const d = await askDeep(store, at(0));
    expect(d.meta).toEqual({ requestedTier: 'deep', usedTier: 'deep', fallbackApplied: false, resetAt: null });
    expect(d.deployment).toBe('main-dep');
    expect(rows).toHaveLength(1);
  });

  it('falls back to fast past the limit: no error, fallbackApplied, exact resetAt, nothing recorded', async () => {
    const { store, rows } = memoryStore();
    await exhaust(store);
    const d = await askDeep(store, at(30 * MIN));
    expect(d.meta).toEqual({ requestedTier: 'deep', usedTier: 'fast', fallbackApplied: true, resetAt: '2026-12-20T15:00:00.000Z' });
    expect(d.deployment).toBe('mini-dep');
    expect(rows).toHaveLength(3);
  });

  it('recovers when the oldest request leaves the window, and not a millisecond earlier', async () => {
    const { store } = memoryStore();
    await exhaust(store);
    const resetAt = new Date('2026-12-20T15:00:00.000Z');

    const early = await askDeep(store, new Date(resetAt.getTime() - 1));
    expect(early.meta.usedTier).toBe('fast');

    const onTime = await askDeep(store, resetAt);
    expect(onTime.meta).toEqual({ requestedTier: 'deep', usedTier: 'deep', fallbackApplied: false, resetAt: null });
    // That slot is used again at once; the next one frees when T0+10m leaves the window.
    const after = await askDeep(store, new Date(resetAt.getTime() + 1));
    expect(after.meta.resetAt).toBe(at(5 * HOUR + 10 * MIN).toISOString());
  });

  it('counts each user separately', async () => {
    const { store } = memoryStore();
    await exhaust(store);
    const other = await askDeep(store, at(30 * MIN), 'user-2');
    expect(other.meta.usedTier).toBe('deep');
  });

  it('gives the slot back when the model call failed (release is idempotent)', async () => {
    const { store, rows } = memoryStore();
    const d = await askDeep(store, at(0));
    expect(rows).toHaveLength(1);
    await d.release();
    await d.release();
    expect(rows).toHaveLength(0);
  });

  it('two concurrent requests for the last slot: exactly one gets deep', async () => {
    const { store, rows } = memoryStore();
    await askDeep(store, at(0));
    await askDeep(store, at(10 * MIN));
    const [a, b] = await Promise.all([askDeep(store, at(20 * MIN)), askDeep(store, at(20 * MIN))]);
    expect([a.meta.usedTier, b.meta.usedTier].sort()).toEqual(['deep', 'fast']);
    expect(rows).toHaveLength(3);
    const loser = a.meta.usedTier === 'fast' ? a : b;
    expect(loser.meta.fallbackApplied).toBe(true);
    expect(loser.meta.resetAt).toBe('2026-12-20T15:00:00.000Z');
  });

  it('an unreadable quota answers with fast instead of throwing', async () => {
    const broken: QuotaStore = {
      add: jest.fn(),
      listSince: jest.fn().mockRejectedValue(new Error('db down')),
      remove: jest.fn(),
      prune: jest.fn(),
    };
    const d = await askDeep(broken, at(0));
    expect(d.meta).toEqual({ requestedTier: 'deep', usedTier: 'fast', fallbackApplied: true, resetAt: null });
    expect(broken.add).not.toHaveBeenCalled();
  });

  it('a deep limit of 0 always answers with fast', async () => {
    const { store, rows } = memoryStore();
    const d = await resolveEffort({ userId: USER, requested: 'deep', message: 'x' }, { ...deps(store, at(0)), config: { ...CONFIG, deepLimit: 0 } });
    expect(d.meta.usedTier).toBe('fast');
    expect(d.meta.fallbackApplied).toBe(true);
    expect(rows).toHaveLength(0);
  });

  it('fast never touches the quota', async () => {
    const { store, rows } = memoryStore();
    const d = await resolveEffort({ userId: USER, requested: 'fast', message: 'function f() { return 1; }' }, deps(store, at(0)));
    expect(d.meta).toEqual({ requestedTier: 'fast', usedTier: 'fast', fallbackApplied: false, resetAt: null });
    expect(rows).toHaveLength(0);
  });
});

describe('auto routing (deterministic, no model call)', () => {
  it('sends a short, simple message to fast without spending deep quota', async () => {
    const { store, rows } = memoryStore();
    const d = await resolveEffort({ userId: USER, message: 'გამარჯობა, ვინ ხარ?' }, deps(store, at(0)));
    expect(d.meta).toEqual({ requestedTier: 'auto', usedTier: 'fast', fallbackApplied: false, resetAt: null });
    expect(rows).toHaveLength(0);
  });

  it('sends code to deep while the quota lasts, then to fast without a fallback notice', async () => {
    const { store } = memoryStore();
    const code = 'რატომ არ მუშაობს? const total = items.reduce((a, b) => a + b, 0);';
    const first = await resolveEffort({ userId: USER, requested: 'auto', message: code }, deps(store, at(0)));
    expect(first.meta.usedTier).toBe('deep');
    await askDeep(store, at(MIN));
    await askDeep(store, at(2 * MIN));
    const later = await resolveEffort({ userId: USER, requested: 'auto', message: code }, deps(store, at(3 * MIN)));
    expect(later.meta).toEqual({ requestedTier: 'auto', usedTier: 'fast', fallbackApplied: false, resetAt: '2026-12-20T15:00:00.000Z' });
  });

  it.each([
    ['empty', '   ', 'fast'],
    ['greeting', 'Hello Aia!', 'fast'],
    ['simple question', 'რამდენ ხანს გრძელდება კურსი?', 'fast'],
    ['long message', 'ა'.repeat(280), 'deep'],
    ['fenced code', 'see ```print(1)```', 'deep'],
    ['stack trace', 'TypeError: Cannot read properties of undefined', 'deep'],
    ['html', 'why is <div class="x"> not centred', 'deep'],
    ['analysis request (ka)', 'შეადარე Excel და Google Sheets', 'deep'],
    ['analysis request (en)', 'Can you analyze my plan?', 'deep'],
    ['many lines', 'a\nb\nc\nd\ne\nf', 'deep'],
  ])('%s -> %s', (_name, message, tier) => {
    expect(classifyMessage(message, CONFIG)).toBe(tier);
  });
});

describe('getEffortStatus (the picker list)', () => {
  it('lists auto and fast as open and deep with its window', async () => {
    const { store } = memoryStore();
    await askDeep(store, at(0));
    const list = await getEffortStatus(USER, { store, now: at(MIN), config: CONFIG });
    expect(list).toEqual([
      { tier: 'auto', available: true, remaining: null, limit: null, resetAt: null },
      { tier: 'fast', available: true, remaining: null, limit: null, resetAt: null },
      { tier: 'deep', available: true, remaining: 2, limit: 3, resetAt: null },
    ]);
  });

  it('shows deep as unavailable with resetAt while exhausted, and open again after it', async () => {
    const { store } = memoryStore();
    await exhaust(store);
    const during = await getEffortStatus(USER, { store, now: at(30 * MIN), config: CONFIG });
    expect(during[2]).toEqual({ tier: 'deep', available: false, remaining: 0, limit: 3, resetAt: '2026-12-20T15:00:00.000Z' });
    const after = await getEffortStatus(USER, { store, now: new Date('2026-12-20T15:00:00.000Z'), config: CONFIG });
    expect(after[2]).toEqual({ tier: 'deep', available: true, remaining: 1, limit: 3, resetAt: null });
  });
});

describe('loadEffortConfig (env)', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('uses the defaults when unset or malformed, and accepts 0 for the deep limit', () => {
    delete process.env.AI_DEEP_LIMIT;
    delete process.env.AI_AUTO_DEEP_MIN_CHARS;
    process.env.AI_DEEP_WINDOW_HOURS = 'abc';
    expect(loadEffortConfig()).toEqual({ deepLimit: 15, windowMs: 5 * HOUR, autoDeepMinChars: 280 });
    process.env.AI_DEEP_LIMIT = '0';
    process.env.AI_DEEP_WINDOW_HOURS = '2.5';
    expect(loadEffortConfig()).toMatchObject({ deepLimit: 0, windowMs: 2.5 * HOUR });
  });
});
