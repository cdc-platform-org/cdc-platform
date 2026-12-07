/**
 * Zod schemas of the goal-based free diagnostic (routes/skillDiagnostic.ts: POST /goal/start and /goal/submit).
 * Exports: goalStartSchema, goalSubmitSchema, cleanGoal.
 * The goal is a visitor's free text: control and invisible characters and runs of spaces are removed BEFORE the length check, so a 300-character
 * goal cannot be padded past the cap or smuggle line breaks or hidden text into the prompt. What the model returns is validated in services/skillDiagnostic/goalQuestions.ts.
 */
import { z } from 'zod';

export const GOAL_MIN_CHARS = 3;
export const GOAL_MAX_CHARS = 300; // the same cap as the Aia landing field and the screening dialog (Frontend src/utils/aiaGoal.ts)

/**
 * The ONE spelling of a goal that is checked, cached under and shown to the model:
 * - NFKC first, so look-alikes (full-width letters, the full-width angle brackets) become the plain characters the prompt fence and the cache key work on;
 * - control characters (line breaks, NEL, C1 controls) separate words; invisible format / private-use / unassigned characters (Unicode "tag" characters
 *   that spell hidden text, zero-width and bidi marks, variation selectors) are removed, so nothing the visitor cannot see reaches the model;
 * - repeated whitespace becomes one space.
 */
export const cleanGoal = (value: string): string =>
  value
    .normalize('NFKC')
    .replace(/\p{Cc}+/gu, ' ')
    .replace(/[\p{Cf}\p{Co}\p{Cn}\p{Cs}\p{Variation_Selector}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();

export const goalStartSchema = z.object({
  goal: z.string().max(2000).transform(cleanGoal).pipe(z.string().min(GOAL_MIN_CHARS).max(GOAL_MAX_CHARS)),
  lang: z.string().trim().max(10).optional(),
});

export const goalSubmitSchema = z.object({
  // A sealed session is larger than the signed token of the fixed tracks (it carries the skill labels and tips), but stays well under this.
  token: z.string().min(10).max(12_000),
  answers: z.record(z.string().max(40), z.number().int().min(0).max(9)).refine((answers) => Object.keys(answers).length <= 40, 'Too many answers.'),
});

export type GoalStartInput = z.infer<typeof goalStartSchema>;
