// Zod schemas for the admin side of the universal ecosystem tool access (routes/admin/adminToolAccess.ts).
// Limits come from config/ecosystemTools.ts so the API, the service and the admin form agree.
import { z } from 'zod';
import { TOOL_ACCESS_LIMITS } from '../config/ecosystemTools';

// Exactly one of: +N days, an end date, or unlimited.
export const extendToolAccessSchema = z.union([
  z.object({ days: z.number().int().min(TOOL_ACCESS_LIMITS.minDays).max(TOOL_ACCESS_LIMITS.maxDays) }).strict(),
  z.object({ until: z.string().datetime({ offset: true }) }).strict(),
  z.object({ unlimited: z.literal(true) }).strict(),
]);

export const toolAccessConfigSchema = z.object({
  autoTrialEnabled: z.boolean(),
  defaultTrialDays: z.number().int().min(TOOL_ACCESS_LIMITS.minDays).max(TOOL_ACCESS_LIMITS.maxTrialDays),
  trialCredits: z.number().int().min(0).max(TOOL_ACCESS_LIMITS.maxTrialCredits),
}).strict();

export const testCreditsSchema = z.object({
  credits: z.number().int().min(1).max(TOOL_ACCESS_LIMITS.maxTestCredits),
  toolKey: z.string().max(60).nullable().optional(),
}).strict();
