// Daily trend brief: tolerant normalization of real model output (incl. the
// payload that failed in production on 2026-11-23), structured-output
// fallback, repair round and degraded result instead of an exception.
import { gatewayChat, GatewayError } from '../../aiGateway';
import { RunCost } from '../../productAgent/ai';
import { BRIEF_JSON_SCHEMA, BRIEF_SYSTEM_PROMPT, normalizeBrief, normalizeTrend, RawSignals, toStringArray, writeDailyBrief } from '../brief';

jest.mock('../../aiGateway', () => {
  const actual = jest.requireActual('../../aiGateway/errors');
  return { gatewayChat: jest.fn(), GatewayError: actual.GatewayError };
});
const chat = jest.mocked(gatewayChat);

const good = (rank: number) => ({
  rank,
  name: `Trend ${rank}`,
  styleName: 'Bold & Easy Coloring',
  category: 'COLORING_BOOK',
  themeEn: 'bold and easy cozy winter scenes',
  themeKa: 'ზამთრის მარტივი სცენები',
  keywords: ['bold coloring', 'easy coloring book', 'cozy coloring'],
  formats: ['coloring book'],
  priceUsd: { min: 4, max: 9 },
  priceGel: { min: 11, max: 24 },
  bestsellerStructure: '50 pages, A4 + Letter',
  tags: Array.from({ length: 13 }, (_, i) => `tag ${i + 1}`),
  sources: ['etsy'],
  confidence: 'medium',
  why: 'High favourites on top Etsy results.',
});

// Shape of the answer that failed in prod: "trends.0.formats: Expected array,
// received string; trends.0.bestsellerStructure: Required; trends.0.tags: Required".
const FAILING_PAYLOAD = {
  summary: 'Cozy winter themes and neutral abstracts lead this week.',
  trends: [
    {
      rank: 1,
      name: 'Cozy winter cabins',
      styleName: 'Cozy Aesthetic',
      category: 'PRINTS',
      themeEn: 'snowy cabins with warm lit windows, soft watercolour',
      themeKa: 'ზამთრის ქოხები',
      keywords: ['cozy winter print', 'cabin wall art', 'christmas decor'],
      formats: 'set of 3 prints',
      priceUsd: { min: 6, max: 12 },
      priceGel: { min: 16, max: 32 },
      sources: ['etsy', 'calendar'],
      confidence: 'medium',
      why: 'Seasonal peak before Christmas.',
    },
    ...[2, 3, 4, 5, 6, 7, 8, 9, 10].map(good),
  ],
  styles: [{ name: 'Cozy Aesthetic', description: 'warm interiors and soft light' }],
  priceRanges: [{ format: 'set of 3 prints', usd: { min: 6, max: 12 }, gel: { min: 16, max: 32 } }],
};

const signals: RawSignals = { day: '2026-11-23', store: null, etsy: [], pinterest: [], calendar: [], sourceStatus: { store: 'on', etsy: 'on', pinterest: 'off', calendar: 'on' } };
const answer = (obj: unknown) => ({ content: typeof obj === 'string' ? obj : JSON.stringify(obj), usage: { promptTokens: 1000, completionTokens: 1000 }, deployment: 'gpt-4o', attempts: 1, waitedMs: 0 });

beforeEach(() => {
  chat.mockReset();
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe('normalizeTrend / normalizeBrief', () => {
  it('repairs the exact payload that failed in production', () => {
    const { brief, dropped } = normalizeBrief(FAILING_PAYLOAD);
    expect(dropped).toBe(0);
    expect(brief.trends).toHaveLength(10);
    const t = brief.trends[0];
    expect(t.formats).toEqual(['set of 3 prints']); // string -> array
    expect(t.bestsellerStructure).toBe('not enough data'); // missing -> default
    expect(t.tags.length).toBeGreaterThan(0); // missing -> filled from keywords
    expect(t.tags).toContain('cozy winter print');
    expect(brief.degraded).toBeUndefined(); // nothing dropped, 10 trends: not partial
  });

  it('splits comma/newline strings for formats, tags and keywords; dedupes and caps tags at 13', () => {
    expect(toStringArray('a, b\nc; a')).toEqual(['a', 'b', 'c']);
    expect(toStringArray(null)).toEqual([]);
    const r = normalizeTrend({ ...good(1), formats: 'set of 3 prints, single print', tags: Array.from({ length: 20 }, (_, i) => `Tag ${i % 15}`).join(', '), keywords: 'a b, c d, e f' }, 0);
    if (!('trend' in r)) throw new Error('dropped');
    expect(r.trend.formats).toEqual(['set of 3 prints', 'single print']);
    expect(r.trend.tags).toHaveLength(13);
    expect(new Set(r.trend.tags).size).toBe(13);
    expect(r.trend.keywords).toEqual(['a b', 'c d', 'e f']);
  });

  it('coerces prices ("6-14", reversed ranges, numbers as strings) and fills defaults', () => {
    const r = normalizeTrend({ ...good(1), priceUsd: '$6 - $14', priceGel: { min: '40', max: '15' }, sources: ['etsy-sales'], confidence: 'very high', bestsellerStructure: null, tags: null }, 0);
    if (!('trend' in r)) throw new Error('dropped');
    expect(r.trend.priceUsd).toEqual({ min: 6, max: 14 });
    expect(r.trend.priceGel).toEqual({ min: 15, max: 40 });
    expect(r.trend.sources).toEqual(['model']);
    expect(r.trend.confidence).toBe('low');
    expect(r.trend.bestsellerStructure).toBe('not enough data');
    expect(r.trend.tags).toEqual(['bold coloring', 'easy coloring book', 'cozy coloring']);
  });

  it('drops a bad trend item but keeps the others, and marks the brief partial', () => {
    const { brief, dropped, issues } = normalizeBrief({ ...FAILING_PAYLOAD, trends: [{ ...good(1), category: 'POSTERS' }, 'garbage', good(2), good(3)] });
    expect(dropped).toBe(2);
    expect(brief.trends.map((t) => t.rank)).toEqual([1, 2]);
    expect(brief.degraded).toBe(true);
    expect(issues.join(' ')).toMatch(/unknown category/);
  });

  it('turns a fully invalid answer into an empty degraded brief without throwing', () => {
    const { brief } = normalizeBrief({ foo: 'bar' });
    expect(brief.trends).toEqual([]);
    expect(brief.degraded).toBe(true);
    expect(normalizeBrief(undefined).brief.degraded).toBe(true);
  });

  it('the prompt and the JSON schema both require formats/tags as arrays and bestsellerStructure', () => {
    expect(BRIEF_SYSTEM_PROMPT).toMatch(/"formats": string\[\]/);
    expect(BRIEF_SYSTEM_PROMPT).toMatch(/"tags": string\[\]/);
    expect(BRIEF_SYSTEM_PROMPT).toMatch(/"bestsellerStructure": string/);
    const item = ((BRIEF_JSON_SCHEMA.properties as Record<string, { items: { required: string[]; properties: Record<string, { type: string }> } }>).trends).items;
    expect(item.required).toEqual(expect.arrayContaining(['formats', 'tags', 'bestsellerStructure']));
    expect(item.properties.formats.type).toBe('array');
  });
});

describe('writeDailyBrief', () => {
  it('asks for structured outputs and returns the repaired brief', async () => {
    chat.mockResolvedValueOnce(answer(FAILING_PAYLOAD));
    const brief = await writeDailyBrief(signals, new RunCost());
    expect(brief.trends[0].formats).toEqual(['set of 3 prints']);
    expect(chat.mock.calls[0][0]).toMatchObject({ tier: 'main', jsonMode: true, jsonSchema: { name: 'daily_trend_brief' } });
  });

  it('falls back to plain JSON mode when the deployment rejects json_schema', async () => {
    chat.mockRejectedValueOnce(new GatewayError('INVALID_REQUEST', 'response_format json_schema is not supported', 400)).mockResolvedValueOnce(answer(FAILING_PAYLOAD));
    const brief = await writeDailyBrief(signals, new RunCost());
    expect(brief.trends).toHaveLength(10);
    expect(chat.mock.calls[1][0].jsonSchema).toBeUndefined();
  });

  it('repairs once when the first answer has no usable trends', async () => {
    chat.mockResolvedValueOnce(answer('not json')).mockResolvedValueOnce(answer({ ...FAILING_PAYLOAD, trends: [good(1)] }));
    const brief = await writeDailyBrief(signals, new RunCost());
    expect(brief.trends).toHaveLength(1);
    expect(brief.degraded).toBe(true); // fewer than 10 trends = partial
    expect(chat).toHaveBeenCalledTimes(2);
  });

  it('returns a degraded empty brief (no throw) when both answers are unusable', async () => {
    chat.mockResolvedValueOnce(answer({ trends: 'none' })).mockResolvedValueOnce(answer('still not json'));
    const brief = await writeDailyBrief(signals, new RunCost());
    expect(brief).toMatchObject({ trends: [], degraded: true });
  });

  it('still throws real service errors (e.g. auth) so the day is marked FAILED', async () => {
    chat.mockRejectedValueOnce(new GatewayError('AUTH', 'bad key', 401));
    await expect(writeDailyBrief(signals, new RunCost())).rejects.toThrow('bad key');
  });
});
