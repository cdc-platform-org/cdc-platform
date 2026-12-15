import { aiaSettingsSchema, DEFAULT_AIA_SETTINGS } from '../aiaSettings';
import { aiaAnalyticsCsv, parseAiaRange, type AiaAnalytics } from '../analyticsReport';
import { aiaBannerSchema } from '../../cms/aiaBannerSchema';

describe('aiaSettingsSchema', () => {
  it('accepts the defaults, which equal the old hard-coded caps', () => {
    expect(aiaSettingsSchema.safeParse(DEFAULT_AIA_SETTINGS).success).toBe(true);
    expect(DEFAULT_AIA_SETTINGS.mentor).toEqual({ dailyMessages: 80, dailyAiCalls: 60, dailyEscalations: 6 });
    expect(DEFAULT_AIA_SETTINGS.trial).toEqual({ dailyMessages: 20, dailyAiCalls: 4 });
  });
  it.each([
    ['pass mark below 50', { ...DEFAULT_AIA_SETTINGS, exam: { defaultPassMark: 10 } }],
    ['pass mark above 100', { ...DEFAULT_AIA_SETTINGS, exam: { defaultPassMark: 101 } }],
    ['fractional cap', { ...DEFAULT_AIA_SETTINGS, mentor: { ...DEFAULT_AIA_SETTINGS.mentor, dailyMessages: 1.5 } }],
    ['cap far above the budget ceiling', { ...DEFAULT_AIA_SETTINGS, mentor: { ...DEFAULT_AIA_SETTINGS.mentor, dailyEscalations: 5000 } }],
    ['unknown key', { ...DEFAULT_AIA_SETTINGS, extra: true }],
  ])('rejects %s', (_n, value) => { expect(aiaSettingsSchema.safeParse(value).success).toBe(false); });
});

describe('parseAiaRange', () => {
  const now = new Date('2026-12-07T10:00:00Z');
  it('defaults to the last 30 days including today', () => {
    const r = parseAiaRange(undefined, undefined, now)!;
    expect(r.from.toISOString()).toBe('2026-11-08T00:00:00.000Z');
    expect(r.to.toISOString()).toBe('2026-12-08T00:00:00.000Z');
  });
  it('treats the end day as inclusive', () => {
    expect(parseAiaRange('2026-12-01', '2026-12-01', now)!.to.toISOString()).toBe('2026-12-02T00:00:00.000Z');
  });
  it.each([['2026-12-05', '2026-12-01'], ['2025-01-01', '2026-12-01'], ['nope', '2026-12-01'], ['2026-02-30', '2026-03-01']])('rejects %s..%s', (f, t) => {
    expect(parseAiaRange(f, t, now)).toBeNull();
  });
});

describe('aiaAnalyticsCsv', () => {
  const report: AiaAnalytics = {
    range: { from: '2026-12-01', to: '2026-12-02' },
    funnel: [{ key: 'registered', people: 10 }, { key: 'diagnostic', people: 6 }, { key: 'syllabus', people: 4 }, { key: 'exam', people: 2 }, { key: 'certificate', people: 1 }],
    examPassed: 1, active: { dau: 3, wau: 8, mau: 20 }, languages: { ka: 7, en: 2, other: 1 }, daily: [{ day: '2026-12-01', visitors: 5 }],
  };
  it('writes a BOM, a header and one row per number', () => {
    const csv = aiaAnalyticsCsv(report);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain('section,key,value');
    expect(csv).toContain('funnel,registered,10');
    expect(csv).toContain('active,mau,20');
    expect(csv).toContain('daily_visitors,2026-12-01,5');
  });
});

describe('aiaBannerSchema extensions', () => {
  const slot = { imageUrl: '', showText: false, title: '', slogan: '' };
  it('still accepts content saved before CTA and dates existed', () => {
    const r = aiaBannerSchema.safeParse({ schemaVersion: 1, ka: slot, en: slot });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data).toMatchObject({ activeFrom: '', activeTo: '', ka: { ctaLabel: '', ctaUrl: '' } });
  });
  it('accepts a CTA and an active window', () => {
    expect(aiaBannerSchema.safeParse({ schemaVersion: 1, ka: { ...slot, ctaLabel: 'Start', ctaUrl: '/skill-test' }, en: slot, activeFrom: '2026-12-01', activeTo: '2026-12-31' }).success).toBe(true);
  });
  it('rejects a script CTA link, a bad date and an inverted window', () => {
    expect(aiaBannerSchema.safeParse({ schemaVersion: 1, ka: { ...slot, ctaUrl: 'javascript:alert(1)' }, en: slot }).success).toBe(false);
    expect(aiaBannerSchema.safeParse({ schemaVersion: 1, ka: slot, en: slot, activeFrom: '2026-02-30' }).success).toBe(false);
    expect(aiaBannerSchema.safeParse({ schemaVersion: 1, ka: slot, en: slot, activeFrom: '2026-12-31', activeTo: '2026-12-01' }).success).toBe(false);
  });
});
