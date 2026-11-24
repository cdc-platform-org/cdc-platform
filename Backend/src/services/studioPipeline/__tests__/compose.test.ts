// "Trend -> pipeline command": format mapping to what the generators
// support, the deterministic template, AI polish acceptance/fallback, and a
// parse round-trip (the composed command parses into the expected plan).
import { gatewayChat } from '../../aiGateway';
import { writeJson } from '../../productAgent/ai';
import type { DailyTrend } from '../../trendIntel/briefSchema';
import { commandHints } from '../commandHints';
import { composeCommandFromTrend, mapTrendFormat } from '../compose';
import { parseCommand } from '../plan';

jest.mock('../../aiGateway', () => ({ gatewayChat: jest.fn() }));
jest.mock('../../productAgent/ai', () => ({ ...jest.requireActual('../../productAgent/ai'), writeJson: jest.fn() }));
jest.mock('../../../lib/prisma', () => ({ prisma: {} }));
jest.mock('../../trendIntel', () => ({ pickTrend: jest.fn(async () => null) }));

const base = {
  rank: 1,
  keywords: ['x'],
  priceUsd: { min: 4, max: 9 },
  priceGel: { min: 11, max: 24 },
  sources: ['etsy' as const],
  confidence: 'medium' as const,
};

const planner: DailyTrend = {
  ...base,
  name: 'Digital planners for 2027',
  styleName: 'Minimalist Planner',
  category: 'PLANNERS',
  themeEn: 'clean minimalist 2027 planner, neutral palette',
  themeKa: '2027 წლის მინიმალისტური პლანერი',
  formats: ['GoodNotes digital planner', 'printable PDF'],
  bestsellerStructure: 'hyperlinked digital planner, 2027 dated, 200 pages',
  tags: ['2027 planner', 'digital planner', 'goodnotes planner', 'minimalist planner'],
  why: 'New-year planning demand peaks in December.',
};

const coloring: DailyTrend = {
  ...base,
  rank: 2,
  name: 'Christmas-themed printable coloring pages',
  styleName: 'Bold & Easy Coloring',
  category: 'KIDS_WORKSHEETS',
  themeEn: 'cozy christmas scenes, bold easy outlines',
  themeKa: 'საშობაო გასაფერადებლები',
  formats: ['printable coloring pages', 'coloring book'],
  bestsellerStructure: '50 pages, A4 + Letter',
  tags: ['christmas coloring', 'coloring pages', 'kids christmas'],
  why: 'Christmas is 4 weeks away.',
};

beforeEach(() => {
  jest.mocked(writeJson).mockReset();
  jest.mocked(gatewayChat).mockReset();
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe('mapTrendFormat', () => {
  it('maps a GoodNotes/hyperlinked planner to the printable PDF planner, with Georgian notes', () => {
    const m = mapTrendFormat(planner);
    expect(m.category).toBe('PLANNERS');
    expect(m.pageCount).toBeUndefined();
    expect(m.notes.join(' ')).toMatch(/GoodNotes/);
    expect(m.notes.join(' ')).toMatch(/გვერდ/);
  });

  it('turns a coloring-pages trend into a coloring book with its page count', () => {
    expect(mapTrendFormat(coloring)).toMatchObject({ category: 'COLORING_BOOK', pageCount: 50 });
  });

  it('caps 200–500 pages at the 50-page maximum and says so', () => {
    const m = mapTrendFormat({ ...coloring, bestsellerStructure: 'mega bundle 200-500 pages' });
    expect(m.pageCount).toBe(50);
    expect(m.notes.join(' ')).toMatch(/500.*50|50/);
  });

  it('respects an explicit format override', () => {
    expect(mapTrendFormat(coloring, 'STICKER_SHEET').category).toBe('STICKER_SHEET');
  });
});

describe('composeCommandFromTrend', () => {
  it('template: Georgian command with count, product, pages, quality directives and Etsy hints', async () => {
    const r = await composeCommandFromTrend(coloring, { count: 5, useAi: false });
    expect(r.source).toBe('template');
    expect(r.command.startsWith('შექმენი 5 გასაფერადებელი ალბომი, თითო 50 გვერდით')).toBe(true);
    expect(r.command).toMatch(/გაუშვი სრულ ციკლზე/);
    expect(r.command).toMatch(/300 DPI/);
    expect(r.command).toMatch(/Vision QA/);
    expect(r.command).toMatch(/christmas coloring/);
    expect(r.command).toMatch(/4–9 USD/);
    expect(commandHints(r.command)).toEqual({ count: 5, category: 'COLORING_BOOK', pageCount: 50 });
    expect(r.estimate.images).toBeGreaterThan(200);
  });

  it('accepts an AI polish that keeps count / product / pages', async () => {
    jest.mocked(writeJson).mockResolvedValueOnce({ command: 'შექმენი 3 პლანერი — 2027 წლის მინიმალისტური პლანერი, Minimalist Planner სტილში. გაუშვი სრულ ციკლზე.\nხარისხი: 300 DPI, Vision QA.', notes: ['კარგი სეზონი'] });
    const r = await composeCommandFromTrend(planner, { count: 3 });
    expect(r.source).toBe('ai');
    expect(r.notes).toContain('კარგი სეზონი');
    expect(jest.mocked(writeJson).mock.calls[0][4]).toMatchObject({ tier: 'mini' });
  });

  it('falls back to the template when the AI changes the count or fails', async () => {
    jest.mocked(writeJson).mockResolvedValueOnce({ command: 'შექმენი 10 პლანერი … გაუშვი სრულ ციკლზე და კიდევ რაღაცეები დაამატე', notes: [] });
    expect((await composeCommandFromTrend(planner, { count: 3 })).source).toBe('template');
    jest.mocked(writeJson).mockRejectedValueOnce(new Error('gateway down'));
    const r = await composeCommandFromTrend(planner, { count: 3 });
    expect(r.source).toBe('template');
    expect(r.command.startsWith('შექმენი 3 პლანერი')).toBe(true);
  });

  it('clamps the count to 1–10', async () => {
    expect((await composeCommandFromTrend(planner, { count: 40, useAi: false })).count).toBe(10);
  });
});

describe('parse round-trip', () => {
  it('the composed command parses into the expected job even if the model misreads it', async () => {
    const { command } = await composeCommandFromTrend(coloring, { count: 3, useAi: false });
    // The model gets count, category and pages wrong — the deterministic hints win.
    jest.mocked(gatewayChat).mockResolvedValueOnce({ content: JSON.stringify({ count: 1, category: 'PRINTS', themeEn: 'cozy christmas scenes', themeKa: 'საშობაო გასაფერადებლები', notes: '300 DPI, Vision QA' }), usage: { promptTokens: 10, completionTokens: 10 }, deployment: 'gpt-4o', attempts: 1, waitedMs: 0 });
    const { plan } = await parseCommand(command);
    expect(plan).toMatchObject({ count: 3, category: 'COLORING_BOOK', pageCount: 50, theme: { en: 'cozy christmas scenes' } });
  });

  it('planner command parses as PLANNERS without a page count', async () => {
    const { command } = await composeCommandFromTrend(planner, { count: 5, useAi: false });
    jest.mocked(gatewayChat).mockResolvedValueOnce({ content: JSON.stringify({ count: 5, category: 'PLANNERS', themeEn: 'minimalist 2027 planner', themeKa: '2027 პლანერი', notes: '' }), usage: { promptTokens: 10, completionTokens: 10 }, deployment: 'gpt-4o', attempts: 1, waitedMs: 0 });
    const { plan } = await parseCommand(command);
    expect(plan).toMatchObject({ count: 5, category: 'PLANNERS' });
    expect(plan.pageCount).toBeUndefined();
  });
});
