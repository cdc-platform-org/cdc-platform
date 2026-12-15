/**
 * Service (AIA). Exports: AIA_SETTINGS_PAGE, aiaSettingsSchema, AiaSettings, DEFAULT_AIA_SETTINGS, getAiaSettings, saveAiaSettings, invalidateAiaSettingsCache.
 * Admin-editable AIA parameters, stored as SiteContent page "aia-settings" (no migration). Defaults equal the values that used to be
 * hard-coded, so an untouched platform behaves exactly as before. Read by courseMentorAgent/usageLimits.ts (daily caps) and by the
 * course-exam settings route (default pass mark). The public /api/site-content route refuses this page (routes/siteContent.ts).
 */
import { z } from 'zod';
import { prisma } from '../../lib/prisma';

export const AIA_SETTINGS_PAGE = 'aia-settings';

const int = (min: number, max: number) => z.number().int().min(min).max(max);

export const aiaSettingsSchema = z.object({
  schemaVersion: z.literal(1),
  // Daily caps per student on a paid pass / purchased course. The seat price assumes a bounded worst case, so the ceilings are deliberate.
  mentor: z.object({ dailyMessages: int(1, 500), dailyAiCalls: int(1, 300), dailyEscalations: int(0, 30) }).strict(),
  // Caps while only the free 7-day trial is active (0 escalations = cheap model only).
  trial: z.object({ dailyMessages: int(0, 100), dailyAiCalls: int(0, 50) }).strict(),
  // Pre-filled pass mark (%) when an admin creates a course exam without typing one. Existing exams keep their own mark.
  exam: z.object({ defaultPassMark: int(50, 100) }).strict(),
}).strict();

export type AiaSettings = z.infer<typeof aiaSettingsSchema>;

export const DEFAULT_AIA_SETTINGS: AiaSettings = {
  schemaVersion: 1,
  mentor: { dailyMessages: 80, dailyAiCalls: 60, dailyEscalations: 6 },
  trial: { dailyMessages: 20, dailyAiCalls: 4 },
  exam: { defaultPassMark: 95 },
};

const TTL_MS = 30_000; // a saved change reaches every API instance within half a minute
let cache: { at: number; value: AiaSettings } | null = null;

export function invalidateAiaSettingsCache(): void { cache = null; }

/** Never throws: a missing or invalid row falls back to the defaults, so a bad save can not take the mentor down. */
export async function getAiaSettings(): Promise<AiaSettings> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.value;
  let value = DEFAULT_AIA_SETTINGS;
  try {
    const row = await prisma.siteContent.findUnique({ where: { page: AIA_SETTINGS_PAGE }, select: { content: true } });
    const parsed = aiaSettingsSchema.safeParse(row?.content);
    if (parsed.success) value = parsed.data;
  } catch { /* keep defaults */ }
  cache = { at: Date.now(), value };
  return value;
}

export async function saveAiaSettings(settings: AiaSettings, userId: string): Promise<void> {
  await prisma.siteContent.upsert({
    where: { page: AIA_SETTINGS_PAGE },
    update: { content: settings, updatedById: userId },
    create: { page: AIA_SETTINGS_PAGE, content: settings, updatedById: userId },
  });
  invalidateAiaSettingsCache();
}
