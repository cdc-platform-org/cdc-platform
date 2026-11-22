// Studio pipeline: a command without a theme (or "trending") takes today's
// trend brief; an explicit theme is kept as typed.
import { pickTrend } from '../../trendIntel';
import { applyTrend } from '../plan';

jest.mock('../../aiGateway', () => ({ gatewayChat: jest.fn() }));
jest.mock('../../../lib/prisma', () => ({ prisma: {} }));
jest.mock('../../trendIntel', () => ({ pickTrend: jest.fn() }));
const pick = jest.mocked(pickTrend);

const trend = {
  day: '2026-11-23',
  rank: 1,
  name: 'Bold coloring',
  styleName: 'Bold & Easy Coloring',
  category: 'KIDS_WORKSHEETS' as const,
  themeEn: 'bold and easy cozy winter coloring scenes',
  themeKa: 'მარტივი ზამთრის გასაფერადებლები',
  keywords: ['bold coloring'],
  formats: ['coloring book'],
  priceUsd: { min: 4, max: 9 },
  priceGel: { min: 10, max: 25 },
  bestsellerStructure: '50 pages, A4 + Letter',
  tags: ['bold coloring'],
  sources: ['etsy' as const],
  confidence: 'medium' as const,
  why: 'Etsy proxies',
};

beforeEach(() => pick.mockReset());

it('uses the top trend (and its category) when the command names neither', async () => {
  pick.mockResolvedValue(trend);
  const plan = await applyTrend({ count: 3, category: 'PRINTS', themeEn: '', themeKa: '', useTrend: true, categoryGiven: false });
  expect(pick).toHaveBeenCalledWith(undefined, { anyCategory: true });
  expect(plan).toMatchObject({ count: 3, category: 'KIDS_WORKSHEETS', theme: { en: trend.themeEn, ka: trend.themeKa }, trend: { rank: 1, styleName: 'Bold & Easy Coloring' } });
});

it('keeps an explicitly named category and asks for a trend in it', async () => {
  pick.mockResolvedValue({ ...trend, category: 'PRINTS' });
  await applyTrend({ count: 2, category: 'PRINTS', themeEn: '', themeKa: '', useTrend: true, categoryGiven: true });
  expect(pick).toHaveBeenCalledWith('PRINTS', { anyCategory: false });
});

it('keeps an explicit theme without reading the brief', async () => {
  const plan = await applyTrend({ count: 5, category: 'PRINTS', themeEn: 'winter landscapes', themeKa: 'ზამთარი', useTrend: false });
  expect(pick).not.toHaveBeenCalled();
  expect(plan.trend).toBeUndefined();
  expect(plan.theme.en).toBe('winter landscapes');
});

it('falls back to a generic theme when there is no fresh brief', async () => {
  pick.mockResolvedValue(null);
  const plan = await applyTrend({ count: 1, category: 'PRINTS', themeEn: '', themeKa: '', useTrend: true });
  expect(plan.theme.ka).toBe('ტრენდული სტილი');
});
