// Studio pipeline command parsing: the model's JSON is clamped and
// validated in code; a malformed answer gets one repair round.
import { gatewayChat } from '../../aiGateway';
import { normalizePlan, parseCommand } from '../plan';
import { estimatePlan } from '../estimate';
import { buildReport } from '../runner';

jest.mock('../../aiGateway', () => ({ gatewayChat: jest.fn() }));
jest.mock('../../../lib/prisma', () => ({ prisma: {} }));
const chat = jest.mocked(gatewayChat);

const reply = (content: string) => ({ content, usage: { promptTokens: 300, completionTokens: 60 }, deployment: 'gpt-4o', attempts: 1, waitedMs: 0 });

beforeEach(() => chat.mockReset());

describe('normalizePlan', () => {
  it('clamps count and falls back to PRINTS for an unknown category', () => {
    expect(normalizePlan({ count: 50, category: 'POSTERS', themeEn: 'winter', themeKa: 'ზამთარი' })).toMatchObject({ count: 20, category: 'PRINTS' });
    expect(normalizePlan({ count: 0, themeEn: 'winter', themeKa: 'ზამთარი' }).count).toBe(1);
  });
});

describe('parseCommand', () => {
  it('parses a Georgian command on the main tier', async () => {
    chat.mockResolvedValueOnce(reply('{"count":5,"category":"PRINTS","themeEn":"cozy winter landscapes","themeKa":"ზამთრის თემატიკა","notes":""}'));
    const { plan, costUsd } = await parseCommand('შექმენი 5 ახალი ზამთრის თემატიკის პრინტი და გაუშვი სრულ ციკლზე');
    expect(plan).toEqual({ count: 5, category: 'PRINTS', theme: { en: 'cozy winter landscapes', ka: 'ზამთრის თემატიკა' }, notes: '' });
    expect(costUsd).toBeGreaterThan(0);
    expect(chat.mock.calls[0][0]).toMatchObject({ tier: 'main', jsonMode: true });
  });

  it('asks once for a fix when the JSON is malformed', async () => {
    chat.mockResolvedValueOnce(reply('not json')).mockResolvedValueOnce(reply('{"count":2,"themeEn":"spring florals","themeKa":"გაზაფხული"}'));
    const { plan } = await parseCommand('make 2 spring prints');
    expect(plan.count).toBe(2);
    expect(chat).toHaveBeenCalledTimes(2);
  });

  it('rejects an empty command without calling the model', async () => {
    await expect(parseCommand('   ')).rejects.toThrow('empty');
    expect(chat).not.toHaveBeenCalled();
  });
});

describe('buildReport', () => {
  it('counts created and failed items and lists product links', () => {
    const base = { jobId: 'j', category: 'PRINTS', theme: 't', productAgentRunId: null, etsyStatus: 'NOT_ENABLED', socialStatus: 'NOT_ENABLED', costUsd: 1, createdAt: new Date(), updatedAt: new Date() };
    const items = [
      { ...base, id: '1', index: 0, status: 'WAITING_APPROVAL', productId: 'p1', designStatus: 'DONE', storeStatus: 'DONE', steps: {} },
      { ...base, id: '2', index: 1, status: 'FAILED', productId: null, designStatus: 'FAILED', storeStatus: 'SKIPPED', steps: { design: { error: 'content filter' } } },
    ] as never;
    const r = buildReport(items, 2.345);
    expect(r).toMatchObject({ total: 2, created: 1, failed: 1, totalCostUsd: 2.35 });
    expect(r.products[0]).toMatchObject({ productId: 'p1' });
    expect(r.failures[0]).toEqual({ index: 1, error: 'content filter' });
  });
});

describe('new formats and page count', () => {
  it('parses a coloring-book command with a page count', async () => {
    chat.mockResolvedValueOnce(reply('{"count":5,"category":"COLORING_BOOK","themeEn":"cozy winter houses","themeKa":"ზამთრის სახლები","notes":"","pageCount":40}'));
    const { plan } = await parseCommand('5 გასაფერადებელი ალბომი 40 გვერდით');
    expect(plan).toMatchObject({ count: 5, category: 'COLORING_BOOK', pageCount: 40 });
    expect(JSON.stringify(chat.mock.calls[0][0].messages)).toContain('COLORING_BOOK');
  });

  it('defaults the page count to 30 and ignores it for other categories', () => {
    expect(normalizePlan({ count: 1, category: 'COLORING_BOOK', themeEn: 'x theme', themeKa: 'თ' }).pageCount).toBe(30);
    expect(normalizePlan({ count: 1, category: 'MUG_WRAP', themeEn: 'x theme', themeKa: 'თ', pageCount: 40 }).pageCount).toBeUndefined();
  });

  it('estimates images, minutes and USD before a run', () => {
    const book = estimatePlan({ count: 2, category: 'COLORING_BOOK', pageCount: 40 }, 3);
    expect(book.images).toBe(98);
    expect(book.minutes).toBeGreaterThanOrEqual(49);
    expect(book.usd).toBeGreaterThan(3);
    expect(estimatePlan({ count: 5, category: 'PRINTS' }, 3)).toMatchObject({ images: 20, usd: 6 });
  });
});
