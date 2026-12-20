/**
 * Request validation for /api/aia-demo (routes/aiaDemo.ts). The browser keeps
 * the short conversation and the canvas; both come back on every call and are
 * re-validated here (the canvas through the same schema the model's answer
 * uses, which also strips any extra keys the browser echoes back).
 * `language` is the teaching language: one of the nine site locale codes
 * (the registry in config/languageTeacher/languages.ts), Georgian by default.
 * `tier` is the AI effort tier (auto / fast / deep, config/aiEffortTiers.ts + services/ai/aiQuotaService.ts); "auto" when omitted.
 */
import { z } from 'zod';
import { EFFORT_TIERS } from '../config/aiEffortTiers';
import { canvasSchema } from '../services/aiaDemo/canvas';
import { sourceLanguageSchema } from './languageTeacherSchemas';

const effortTierSchema = z.enum(EFFORT_TIERS).default('auto');

export const demoTurnSchema = z
  .object({
    message: z.string().trim().max(600).default(''),
    history: z.array(z.object({ role: z.enum(['aia', 'guest']), text: z.string().trim().min(1).max(900) })).max(8).default([]),
    canvas: canvasSchema.nullable().default(null),
    // Stage buttons: 'who' and 'free' are fixed copy in Georgian (model-written in other languages), 'design' is the Photoshop scenario.
    scene: z.enum(['who', 'design', 'free']).optional(),
    language: sourceLanguageSchema.default('ka'),
    tier: effortTierSchema,
  })
  .refine((v) => v.scene !== undefined || v.message.length > 0, { message: 'message is required', path: ['message'] });

export const moduleAskSchema = z.object({
  moduleTitle: z.string().trim().min(1).max(90),
  resourceTitle: z.string().trim().max(120).default(''),
  practice: z.string().trim().max(200).default(''),
  goal: z.string().trim().max(160).nullable().default(null),
  question: z.string().trim().min(1).max(400),
  language: sourceLanguageSchema.default('ka'),
  // A module of the caller's saved plan (routes/aiaPlans.ts): the question and the answer are kept in its mini chat.
  moduleId: z.string().uuid().optional(),
  tier: effortTierSchema,
});
