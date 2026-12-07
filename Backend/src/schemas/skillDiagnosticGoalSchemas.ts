/**
 * Zod schemas of the goal-based free diagnostic (routes/skillDiagnostic.ts: POST /goal/start and /goal/submit).
 * Exports: goalStartSchema, goalSubmitSchema, cleanGoal.
 * The goal is a visitor's free text: control characters and runs of spaces are removed BEFORE the length check, so a 300-character goal
 * cannot be padded past the cap or smuggle line breaks into the prompt. What the model returns is validated in services/skillDiagnostic/goalQuestions.ts.
 */
import { z } from 'zod';

export const GOAL_MIN_CHARS = 3;
export const GOAL_MAX_CHARS = 300; // the same cap as the Aia landing field and the screening dialog (Frontend src/utils/aiaGoal.ts)

/** Control characters (line breaks included) and repeated whitespace become single spaces. */
export const cleanGoal = (value: string): string => value.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();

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
