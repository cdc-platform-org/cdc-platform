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
  selectedCell: z.string().trim().max(40).optional().nullable(),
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

export const modelAnswerSchema = z.object({
  answer: z.string().min(1).max(2000),
  showMe: z.array(showMeStepSchema).max(8).optional(),
});
export type OfficeTutorAnswer = z.infer<typeof modelAnswerSchema>;
