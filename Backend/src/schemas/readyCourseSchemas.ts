/**
 * Zod schemas of the ready-made course agent (routes/admin/adminReadyCourses.ts -> services/readyCourseAgent).
 * Prices are entered in GEL and stored in tetri (Course.originalPrice), same as the admin course form.
 */
import { z } from 'zod';

export const READY_COURSE_LOCALES = ['ka', 'en', 'de', 'es', 'fr', 'uk', 'tr', 'hy', 'az'] as const;
export const DEFAULT_READY_COURSE_PRICE_GEL = 99;

export const createReadyCourseSchema = z
  .object({
    title: z.string().trim().min(3).max(200),
    topic: z.string().trim().min(10).max(4000),
    category: z.string().trim().min(2).max(80).default('AI კურსები'),
    audience: z.string().trim().max(1000).optional(),
    folderIds: z.array(z.string().uuid()).max(50).default([]),
    sourceKeys: z.array(z.string().trim().min(1).max(300)).max(100).default([]),
    priceGel: z.number().min(1).max(5000).default(DEFAULT_READY_COURSE_PRICE_GEL),
    billingType: z.enum(['ONE_TIME', 'MONTHLY']).default('ONE_TIME'),
    lessonCount: z.number().int().min(4).max(40).default(12),
    // One language (legacy field) or several: the FIRST is the one the agent builds in, a second (ka + en) is translated by localize.ts.
    teachingLocale: z.enum(READY_COURSE_LOCALES).default('ka'),
    teachingLocales: z.array(z.enum(['ka', 'en'])).min(1).max(2).optional(),
  })
  .refine((v) => v.folderIds.length > 0 || v.sourceKeys.length > 0, { message: 'Pick at least one verified folder or document.', path: ['folderIds'] })
  .transform((v) => {
    const locales: string[] = [...new Set<string>(v.teachingLocales ?? [v.teachingLocale])];
    return { ...v, teachingLocales: locales, teachingLocale: locales[0] as (typeof READY_COURSE_LOCALES)[number] };
  });

export type CreateReadyCourseInput = z.infer<typeof createReadyCourseSchema>;

export const readyCourseSettingsSchema = z
  .object({
    priceGel: z.number().min(1).max(5000).optional(),
    billingType: z.enum(['ONE_TIME', 'MONTHLY']).optional(),
    folderIds: z.array(z.string().uuid()).max(50).optional(),
    sourceKeys: z.array(z.string().trim().min(1).max(300)).max(100).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to change.' });

export const deliveryModeSchema = z.object({ deliveryMode: z.enum(['LIVE_WORKSHOP', 'AI_AGENT_COURSE']) });

// POST /:courseId/recompute-durations: a preview unless the admin explicitly asks to save.
export const recomputeDurationsSchema = z.object({ dryRun: z.boolean().default(true) });
