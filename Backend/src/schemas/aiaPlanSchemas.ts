/**
 * Request validation for /api/aia-plan (routes/aiaPlans.ts). The canvas a client sends goes through the same
 * canvasSchema the model's answer uses (strings clipped, tool keys limited to the whitelist, extra keys dropped);
 * the schedule, duration and package are never taken from the client - planService recomputes them.
 * `language` is the teaching language: one of the nine site locale codes, Georgian by default.
 */
import { z } from 'zod';
import { canvasSchema } from '../services/aiaDemo/canvas';
import { sourceLanguageSchema } from './languageTeacherSchemas';

const lineSchema = z.object({ role: z.enum(['aia', 'guest']), text: z.string().trim().min(1).max(900) });

/** POST /api/aia-plan - save the plan Aia just built; `lines` is the (short) conversation that led to it. */
export const planCreateSchema = z.object({
  canvas: canvasSchema,
  language: sourceLanguageSchema.default('ka'),
  lines: z.array(lineSchema).max(20).default([]),
});

/** PUT /api/aia-plan/current - Aia changed the course; the plan the page shows (`planId`) follows. */
export const planSyncSchema = z.object({ planId: z.string().uuid(), canvas: canvasSchema, language: sourceLanguageSchema.default('ka') });

/** POST /api/aia-plan/pause | /resume - the plan the page shows. */
export const planTargetSchema = z.object({ planId: z.string().uuid() });

/** POST /api/aia-plan/archive - that plan only; without an id, whatever is open (the student confirmed replacing it). */
export const archiveSchema = z.object({ planId: z.string().uuid().optional() });

/** PATCH /api/aia-plan/modules/:id - mark a module done / not done (idempotent). */
export const moduleMarkSchema = z.object({ completed: z.boolean() });

/** POST /api/aia-plan/messages - the newest lines of the conversation (a turn is at most two lines; 4 leaves slack). */
export const linesSchema = z.object({ planId: z.string().uuid(), lines: z.array(lineSchema).min(1).max(4) });

export const uuidSchema = z.string().uuid();
