/**
 * Zod schemas for the Book Studio admin API (routes/admin/bookStudio, services/bookStudio).
 * Exports: studioSettingsUpdateSchema, createStudioProjectSchema, studioProjectStatusSchema, kdpCalcQuerySchema.
 */
import { z } from 'zod';
import { KDP_TRIMS } from '../services/bookStudio/kdp/kdpSpecs';
import { STUDIO_MODULE_KEYS } from '../services/bookStudio/modules';

export const TTS_PROVIDERS = ['azure', 'elevenlabs'] as const;
// Georgian is narrated by Gemini TTS only (owner rule 2026-12-19): no other value is accepted for ka.
export const KA_TTS_PROVIDERS = ['gemini'] as const;
const usd = z.number().min(0).max(5000);

export const studioSettingsUpdateSchema = z.object({
  dailyCapUsd: usd.optional(),
  monthlyCapUsd: usd.optional(),
  projectCapEnUsd: usd.optional(),
  projectCapKaUsd: usd.optional(),
  modules: z.record(z.string(), z.object({ enabled: z.boolean().optional(), capUsd: usd.optional() })).optional(),
  // Allow-list, not free text: a later phase maps this value to an adapter, so it must never be arbitrary input.
  providers: z.object({ tts: z.object({ ka: z.enum(KA_TTS_PROVIDERS).optional(), en: z.enum(TTS_PROVIDERS).optional() }).optional() }).optional(),
});

const trimKeys = Object.keys(KDP_TRIMS) as [keyof typeof KDP_TRIMS, ...Array<keyof typeof KDP_TRIMS>];

export const createStudioProjectSchema = z.object({
  title: z.string().trim().min(1).max(200),
  genre: z.string().trim().min(1).max(80),
  language: z.enum(['EN', 'KA']),
  trimPreset: z.enum(trimKeys).default('6x9'),
  paperType: z.enum(['white', 'cream', 'premiumColor']).default('white'),
  bleed: z.boolean().default(false),
  modules: z.array(z.enum(STUDIO_MODULE_KEYS)).min(1).default(['book-engine']),
  spendCapUsd: usd.optional(),
});

export const studioProjectStatusSchema = z.object({ status: z.enum(['DRAFT', 'ACTIVE', 'PAUSED_BUDGET', 'ARCHIVED']) });

export const kdpCalcQuerySchema = z.object({
  trim: z.enum(trimKeys),
  pages: z.coerce.number().int().min(1).max(2000),
  paper: z.enum(['white', 'cream', 'premiumColor']).default('white'),
  bleed: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
});

// ---- Phase A1: Bible / outline / chapter pipeline bodies ----
export const bibleSaveSchema = z.object({
  bible: z.unknown(), // validated by bibleSchema in the service (one source of truth)
  expectedVersion: z.number().int().min(1),
  note: z.string().trim().max(200).optional(),
});
export const biblePartSchema = z.object({ part: z.string().trim().min(1).max(60) });
export const outlineParamsSchema = z.object({
  chapters: z.number().int().min(3).max(40).default(10),
  wordsPerChapter: z.number().int().min(300).max(5000).default(1500),
});
export const chapterNumberSchema = z.coerce.number().int().min(1).max(60);
export const bibleVersionNumberSchema = z.coerce.number().int().min(1).max(1_000_000);
