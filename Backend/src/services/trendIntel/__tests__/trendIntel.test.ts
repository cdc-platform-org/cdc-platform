// Daily trend intelligence: brief schema + tag rules, once-per-day
// idempotency, Etsy source skip/limits, rate limiter and calendar maths.
// Prisma is an in-memory fake; network and AI are injected fakes.
import { dailyBriefSchema, DailyBrief, normalizeTags, RawSignals } from '../brief';
import { orthodoxEaster, upcomingEvents, westernEaster } from '../calendar';
import { ApiLimiter, DailyCapReached } from '../limiter';
import { collectEtsySignals, etsyApiKeyHeader, seedKeywordsForDay, summarizeListings } from '../sources/etsy';
import { collectPinterestSignals } from '../sources/pinterest';
import { runDailyTrends, runDailyTrendsIfDue, TrendCollectors } from '..';

type Row = Record<string, any>;
const db: { briefs: Row[]; signals: Row[] } = { briefs: [], signals: [] };

jest.mock('../../../lib/prisma', () => ({
  prisma: {
    trendBriefDaily: {
      findUnique: jest.fn(async ({ where }: any) => db.briefs.find((b) => b.day === where.day) ?? null),
      findFirst: jest.fn(async () => null),
      create: jest.fn(async ({ data }: any) => {
        if (db.briefs.some((b) => b.day === data.day)) throw Object.assign(new Error('unique'), { code: 'P2002' });
        const row = { id: `b${db.briefs.length + 1}`, updatedAt: new Date(), ...data };
        db.briefs.push(row);
        return row;
      }),
      update: jest.fn(async ({ where, data }: any) => Object.assign(db.briefs.find((b) => b.id === where.id)!, data, { updatedAt: new Date() })),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const row = db.briefs.find((b) => b.id === where.id && b.updatedAt.getTime() === where.updatedAt.getTime());
        if (!row) return { count: 0 };
        Object.assign(row, data, { updatedAt: new Date() });
        return { count: 1 };
      }),
    },
    trendSignal: {
      createMany: jest.fn(async ({ data }: any) => {
        db.signals.push(...data);
        return { count: data.length };
      }),
      deleteMany: jest.fn(async ({ where }: any) => {
        db.signals = db.signals.filter((s) => s.briefId !== where.briefId);
        return { count: 0 };
      }),
    },
  },
}));

const trend = (rank: number) => ({
  rank,
  name: `Trend ${rank}`,
  styleName: 'Wabi-Sabi Abstract',
  category: 'PRINTS' as const,
  themeEn: 'wabi-sabi abstract shapes in clay and sand tones',
  themeKa: 'ვაბი-საბი აბსტრაქცია',
  keywords: ['wabi sabi art', 'neutral abstract', 'japandi print'],
  formats: ['set of 3 prints'],
  priceUsd: { min: 6, max: 14 },
  priceGel: { min: 15, max: 38 },
  bestsellerStructure: 'set of 3 prints, 5 ratios, 300 DPI',
  tags: Array.from({ length: 13 }, (_, i) => `tag ${i + 1}`),
  sources: ['etsy', 'calendar'] as const,
  confidence: 'medium' as const,
  why: 'Top-ranked Etsy listings and rising neutral decor.',
});
const sampleBrief = (): DailyBrief => ({
  summary: 'Neutral abstract sets and bold easy coloring lead today.',
  trends: Array.from({ length: 10 }, (_, i) => ({ ...trend(i + 1), sources: [...trend(i + 1).sources] })),
  styles: [
    { name: 'Wabi-Sabi Abstract', description: 'organic shapes, earthy palette' },
    { name: 'Bold & Easy Coloring', description: 'thick lines, simple scenes' },
    { name: 'Cozy Aesthetic', description: 'warm interiors and soft light' },
  ],
  priceRanges: [
    { format: 'set of 3 prints', usd: { min: 6, max: 14 }, gel: { min: 15, max: 38 } },
    { format: 'coloring book', usd: { min: 4, max: 9 }, gel: { min: 10, max: 25 } },
    { format: 'sublimation png', usd: { min: 2, max: 5 }, gel: { min: 5, max: 14 } },
  ],
});

function collectors(over: Partial<TrendCollectors> = {}): Partial<TrendCollectors> & { writeBrief: jest.Mock } {
  return {
    store: jest.fn(async () => ({ windowDays: [7, 30] as [7, 30], viewsTracked: false as const, byCategory: [], priceBands: [], topProducts: [] })),
    etsy: jest.fn(async () => ({ status: 'off' as const, signals: [] })),
    pinterest: jest.fn(async () => ({ status: 'off' as const, signals: [] })),
    writeBrief: jest.fn(async () => sampleBrief()),
    ...over,
  } as never;
}

beforeEach(() => {
  db.briefs = [];
  db.signals = [];
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe('daily brief schema', () => {
  it('accepts a complete brief and rejects one with fewer than 10 trends', () => {
    expect(dailyBriefSchema.safeParse(sampleBrief()).success).toBe(true);
    const short = { ...sampleBrief(), trends: sampleBrief().trends.slice(0, 9) };
    expect(dailyBriefSchema.safeParse(short).success).toBe(false);
  });

  it('rejects an unknown category or source and an inverted price range', () => {
    const bad = (patch: Record<string, unknown>) => ({ ...sampleBrief(), trends: [{ ...trend(1), ...patch }, ...sampleBrief().trends.slice(1)] });
    expect(dailyBriefSchema.safeParse(bad({ category: 'POSTERS' })).success).toBe(false);
    expect(dailyBriefSchema.safeParse(bad({ sources: ['etsy-sales'] })).success).toBe(false);
    expect(dailyBriefSchema.safeParse(bad({ priceUsd: { min: 10, max: 5 } })).success).toBe(false);
  });

  it('normalizes tags to 13 unique Etsy tags of at most 20 characters', () => {
    const tags = normalizeTags(['Wabi Sabi Art', 'wabi sabi art', 'a very very long tag over twenty', 'Boho!', ...Array.from({ length: 20 }, (_, i) => `tag${i}`)]);
    expect(tags).toHaveLength(13);
    expect(new Set(tags).size).toBe(13);
    expect(tags.every((t) => t.length <= 20)).toBe(true);
    expect(tags[0]).toBe('wabi sabi art');
    expect(tags).toContain('boho');
  });
});

describe('runDailyTrends (once per UTC day)', () => {
  const now = new Date('2026-11-23T05:00:00Z');

  it('writes one brief per day; a second run the same day is skipped', async () => {
    const c = collectors();
    const first = await runDailyTrends({ now, collectors: c });
    const second = await runDailyTrends({ now, collectors: c });
    expect(first.status).toBe('ran');
    expect(second).toMatchObject({ status: 'skipped', reason: 'already done today' });
    expect(c.writeBrief).toHaveBeenCalledTimes(1);
    expect(db.briefs).toHaveLength(1);
    expect(db.briefs[0]).toMatchObject({ day: '2026-11-23', status: 'READY' });
    expect(db.briefs[0].sources).toMatchObject({ store: 'on', etsy: 'off', pinterest: 'off', calendar: 'on' });
    // Store + calendar signals are stored with the brief.
    expect(db.signals.map((s) => s.source).sort()).toEqual(['calendar', 'store']);
  });

  it('a manual force refresh redoes today; a running day is never doubled', async () => {
    const c = collectors();
    await runDailyTrends({ now, collectors: c });
    const forced = await runDailyTrends({ now, collectors: c, force: true, trigger: 'MANUAL' });
    expect(forced.status).toBe('ran');
    expect(c.writeBrief).toHaveBeenCalledTimes(2);
    db.briefs[0].status = 'RUNNING';
    db.briefs[0].updatedAt = new Date();
    expect(await runDailyTrends({ now, collectors: c, force: true })).toMatchObject({ status: 'skipped', reason: 'already running' });
  });

  it('records a failed brief and only retries it after 3 hours', async () => {
    const c = collectors({ writeBrief: jest.fn(async () => Promise.reject(new Error('AI returned invalid JSON'))) as never });
    expect((await runDailyTrends({ now, collectors: c })).status).toBe('failed');
    expect(db.briefs[0]).toMatchObject({ status: 'FAILED', error: 'AI returned invalid JSON' });
    expect((await runDailyTrends({ now, collectors: c })).reason).toBe('failed recently, retry later');
    db.briefs[0].updatedAt = new Date(Date.now() - 4 * 3_600_000);
    const ok = collectors();
    expect((await runDailyTrends({ now, collectors: ok })).status).toBe('ran');
  });

  it('keeps going when the store query fails', async () => {
    const c = collectors({ store: jest.fn(async () => Promise.reject(new Error('db down'))) as never });
    await runDailyTrends({ now, collectors: c });
    const signals = (c.writeBrief.mock.calls[0] as [RawSignals])[0];
    expect(signals.sourceStatus.store).toBe('error');
    expect(db.briefs[0].status).toBe('READY');
  });

  it('the hourly tick waits for the run hour', async () => {
    expect(await runDailyTrendsIfDue(new Date('2026-11-23T01:00:00Z'))).toMatchObject({ status: 'skipped', reason: 'before run hour' });
  });
});

describe('Etsy source', () => {
  it('is off (no network call) when ETSY_API_KEY is missing', async () => {
    const fetchImpl = jest.fn();
    expect(await collectEtsySignals('2026-11-23', { apiKey: null, fetchImpl: fetchImpl as never })).toEqual({ status: 'off', signals: [] });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(etsyApiKeyHeader('', 'x')).toBeNull();
    expect(etsyApiKeyHeader('key', 'secret')).toBe('key:secret');
  });

  it('searches the day’s seed keywords with the API key header and summarizes results', async () => {
    const listing = (i: number) => ({
      title: `Wabi Sabi Wall Art Set of 3 Prints ${i}`,
      tags: ['wabi sabi', 'neutral art'],
      num_favorers: i * 10,
      price: { amount: 500 + i * 100, divisor: 100, currency_code: 'USD' },
    });
    const fetchImpl = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({ results: [1, 2, 3, 4].map(listing) }) }));
    const lim = new ApiLimiter('t', 1000, 100, Date.now, async () => undefined);
    const res = await collectEtsySignals('2026-11-23', { apiKey: 'k', fetchImpl: fetchImpl as never, limiter: lim });
    expect(res.status).toBe('on');
    expect(res.signals).toHaveLength(seedKeywordsForDay('2026-11-23').length);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, { headers: Record<string, string> }];
    expect(url).toContain('openapi.etsy.com/v3/application/listings/active');
    expect(url).toContain('sort_on=score');
    expect(init.headers['x-api-key']).toBe('k');
    const s = res.signals[0];
    expect(s.priceUsd).toEqual({ p25: 7, median: 8, p75: 8 });
    expect(s.topTags[0]).toEqual({ tag: 'wabi sabi', count: 4 });
    expect(s.packSizes[0]).toMatchObject({ size: 3, unit: 'set' });
    expect(s.topTitles[0].favorers).toBe(40);
  });

  it('reports an error when Etsy rejects the key', async () => {
    const fetchImpl = jest.fn(async () => ({ ok: false, status: 403, json: async () => ({}) }));
    const lim = new ApiLimiter('t', 1000, 100, Date.now, async () => undefined);
    const res = await collectEtsySignals('2026-11-23', { apiKey: 'bad', fetchImpl: fetchImpl as never, limiter: lim });
    expect(res.status).toBe('error');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('rotates seed keywords by day and honours TREND_SEED_KEYWORDS', () => {
    expect(seedKeywordsForDay('2026-11-23')).not.toEqual(seedKeywordsForDay('2026-11-24'));
    expect(seedKeywordsForDay('2026-11-23', 'a, b ,c')).toEqual(['a', 'b', 'c']);
    expect(summarizeListings('x', []).priceUsd).toBeNull();
  });
});

describe('Pinterest source', () => {
  it('is off without a token', async () => {
    expect(await collectPinterestSignals({ token: '' })).toEqual({ status: 'off', signals: [] });
  });
});

describe('ApiLimiter', () => {
  it('spaces calls to the QPS limit and stops at the daily cap', async () => {
    let now = 1_000_000;
    const waits: number[] = [];
    const lim = new ApiLimiter('etsy', 5, 3, () => now, async (ms) => {
      waits.push(ms);
      now += ms;
    });
    await lim.take();
    await lim.take();
    await lim.take();
    expect(waits).toEqual([200, 200]);
    await expect(lim.take()).rejects.toBeInstanceOf(DailyCapReached);
    expect(lim.usedToday()).toBe(3);
  });
});

describe('calendar', () => {
  it('computes Western and Orthodox Easter', () => {
    expect(westernEaster(2027).toISOString().slice(0, 10)).toBe('2027-03-28');
    expect(orthodoxEaster(2027).toISOString().slice(0, 10)).toBe('2027-05-02');
    expect(orthodoxEaster(2026).toISOString().slice(0, 10)).toBe('2026-04-12');
  });

  it('lists events 6–8 weeks ahead, nearest first', () => {
    const ev = upcomingEvents(new Date('2026-11-23T00:00:00Z'), 8);
    const names = ev.map((e) => e.name);
    expect(names).toContain('Christmas (Western)');
    expect(names).toContain('New Year (ახალი წელი)');
    expect(names).toContain('Thanksgiving (US)');
    expect(ev.find((e) => e.name === 'Thanksgiving (US)')!.date).toBe('2026-11-26');
    expect(ev.every((e, i) => i === 0 || e.daysAway >= ev[i - 1].daysAway)).toBe(true);
    expect(names).not.toContain('Halloween');
  });
});
