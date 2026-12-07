import { prisma } from '../../../lib/prisma';
import { createUser } from '../../../test/factories';
import { getAiaAnalytics, parseAiaRange } from '../analyticsReport';
import { AIA_SETTINGS_PAGE, DEFAULT_AIA_SETTINGS, getAiaSettings, invalidateAiaSettingsCache, saveAiaSettings } from '../aiaSettings';

let original: Awaited<ReturnType<typeof prisma.siteContent.findUnique>>;
beforeAll(async () => { original = await prisma.siteContent.findUnique({ where: { page: AIA_SETTINGS_PAGE } }); });
afterAll(async () => {
  await prisma.siteContent.deleteMany({ where: { page: AIA_SETTINGS_PAGE } });
  if (original) await prisma.siteContent.create({ data: { page: original.page, content: original.content as object } });
  invalidateAiaSettingsCache();
  await prisma.$disconnect();
});

it('runs every analytics query against the real schema and counts a new user', async () => {
  const user = await createUser();
  const range = parseAiaRange(undefined, undefined)!;
  const report = await getAiaAnalytics(range);
  expect(report.funnel.map((f) => f.key)).toEqual(['registered', 'diagnostic', 'syllabus', 'exam', 'certificate']);
  expect(report.funnel[0].people).toBeGreaterThanOrEqual(1);
  expect(report.active.mau).toBeGreaterThanOrEqual(report.active.dau);
  expect(report.languages).toEqual({ ka: expect.any(Number), en: expect.any(Number), other: expect.any(Number) });
  await prisma.user.delete({ where: { id: user.id } }).catch(() => undefined);
});

it('returns the defaults until saved, then the saved values', async () => {
  await prisma.siteContent.deleteMany({ where: { page: AIA_SETTINGS_PAGE } });
  invalidateAiaSettingsCache();
  expect(await getAiaSettings()).toEqual(DEFAULT_AIA_SETTINGS);
  const admin = await createUser({ adminRole: 'MANAGER' });
  const next = { ...DEFAULT_AIA_SETTINGS, mentor: { dailyMessages: 33, dailyAiCalls: 22, dailyEscalations: 1 } };
  await saveAiaSettings(next, admin.id);
  expect((await getAiaSettings()).mentor.dailyMessages).toBe(33);
});
