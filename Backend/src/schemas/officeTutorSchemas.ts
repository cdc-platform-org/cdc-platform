/**
 * Zod schemas for /api/office-tutor (routes/officeTutor.ts).
 * The request carries what the browser extension read from the Office page: all of it is
 * untrusted text and is only ever fenced as data in the model prompt.
 * The showMe schema validates MODEL output before it is returned to the extension.
 */
import { z } from 'zod';

export const officeAppSchema = z.enum(['excel', 'word', 'powerpoint', 'other']);

export const officeTutorChatSchema = z.object({
  app: officeAppSchema,
  lang: z.enum(['ka', 'en']).default('ka'),
  question: z.string().trim().min(2).max(600),
  // A cell or range reference only (A1, $B$2, A1:C10). Free text here would reach the prompt as data
  // other learners' cached answers could be built from.
  selectedCell: z
    .string()
    .trim()
    .max(40)
    .regex(/^\$?[A-Za-z]{1,3}\$?\d{1,7}(:\$?[A-Za-z]{1,3}\$?\d{1,7})?$/)
    .optional()
    .nullable()
    .or(z.literal('').transform(() => null)),
  formulaBarText: z.string().max(500).optional().nullable(),
  visibleError: z.string().max(200).optional().nullable(),
});
export type OfficeTutorChatInput = z.infer<typeof officeTutorChatSchema>;

// Same shape as a lesson step in extension/src/lessons/types.ts, minus audio.
const strategySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('automationId'), value: z.string().max(120) }),
  z.object({ kind: z.literal('ariaLabel'), value: z.object({ ka: z.string().max(120).optional(), en: z.string().max(120) }) }),
  z.object({ kind: z.literal('roleText'), role: z.string().max(40), text: z.object({ ka: z.string().max(120).optional(), en: z.string().max(120) }) }),
  z.object({ kind: z.literal('css'), value: z.string().max(200) }),
]);

export const showMeStepSchema = z.object({
  target: z.object({ strategies: z.array(strategySchema).min(1).max(5) }),
  text: z.object({ ka: z.string().max(400), en: z.string().max(400) }),
  shortcut: z.string().max(40).optional(),
  advanceOn: z.object({ type: z.enum(['click']) }).default({ type: 'click' }),
});

// Steps the MODEL writes may only target buttons by name or Office automation id: no CSS selectors,
// so document text that steers the model cannot point the hand at arbitrary page elements.
const modelStrategySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('automationId'), value: z.string().max(120) }),
  z.object({ kind: z.literal('ariaLabel'), value: z.object({ ka: z.string().max(120).optional(), en: z.string().max(120) }) }),
]);
const modelShowMeStepSchema = showMeStepSchema.extend({ target: z.object({ strategies: z.array(modelStrategySchema).min(1).max(5) }) });

export const modelAnswerSchema = z.object({
  answer: z.string().min(1).max(2000),
  showMe: z.array(modelShowMeStepSchema).max(8).optional(),
  /** 1-based numbers of the knowledge excerpts the answer used (mapped to URLs server-side). */
  sources: z.array(z.number().int().min(1).max(20)).max(6).optional(),
  /** id of a lesson from the catalog given in the prompt; checked against the catalog. */
  lessonId: z.string().max(80).optional(),
});
export type ModelAnswer = z.infer<typeof modelAnswerSchema>;
export type ShowMeStep = z.infer<typeof showMeStepSchema>;

export interface OfficeTutorSource {
  title: string;
  url: string;
}
/** What the extension receives (besides usage/logId). */
export interface OfficeTutorAnswer {
  answer: string;
  showMe?: ShowMeStep[];
  lessonId?: string;
  sources?: OfficeTutorSource[];
}

export const officeTutorRateSchema = z.object({
  logId: z.string().uuid(),
  rating: z.union([z.literal(1), z.literal(-1)]),
});

// ---- admin ----
export const officeTutorSettingsPatchSchema = z
  .object({
    enabled: z.boolean(),
    dailyFreeLimit: z.number().int().min(0).max(500),
    kaModel: z.enum(['main', 'mini']),
    mainDailyCap: z.number().int().min(0).max(5000),
  })
  .partial();

export const officeTutorCuratedSchema = z.object({
  app: officeAppSchema,
  question: z.string().trim().min(2).max(600),
  answerKa: z.string().trim().min(1).max(2000),
  answerEn: z.string().trim().min(1).max(2000),
  showMe: z.array(showMeStepSchema).max(8).nullable().optional(),
  approved: z.boolean().optional(),
  sourceLogId: z.string().uuid().nullable().optional(),
});

export const officeTutorQuestionsQuerySchema = z.object({
  filter: z.enum(['attention', 'unanswered', 'down', 'up', 'all']).default('attention'),
  app: officeAppSchema.optional(),
  page: z.coerce.number().int().min(1).max(500).default(1),
});
