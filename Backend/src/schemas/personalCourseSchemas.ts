/**
 * Request bodies of /api/personal-courses (routes/personalCourses.ts). Everything the browser sends is validated here;
 * the server never trusts a client for ids of other users, the learner's plan, a priority it may not use, or a quiz answer key.
 */
import { z } from 'zod';
import { LANGUAGES, PRIORITIES } from '../services/personalCourses/types';

export const EXPERIENCE_LEVELS = ['NONE', 'BASIC', 'INTERMEDIATE', 'ADVANCED'] as const;

const DAY_MS = 24 * 60 * 60 * 1000;
const dateOnly = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  // Round trip: V8 rolls 2027-02-30 over to 2027-03-02, which is not what the learner typed.
  .refine((s) => {
    const d = new Date(`${s}T00:00:00.000Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }, 'Not a real date')
  .refine((s) => {
    // From today (UTC) up to two years ahead: a deadline in the past or far away helps nobody and skews the pace advice.
    const t = Date.parse(`${s}T00:00:00.000Z`);
    const today = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate());
    return t >= today && t <= today + 730 * DAY_MS;
  }, 'The deadline must be between today and two years ahead');

// Text a learner typed: collapsed whitespace, clipped. Fenced as data when it reaches a prompt (services/personalCourses/prompts.ts).
const text = (min: number, max: number) => z.string().transform((s) => s.replace(/\s+/g, ' ').trim()).pipe(z.string().min(min).max(max));

/** The screening: the answers of the 3-4 short questions Aia asks. */
export const screeningSchema = z.object({
  goal: text(3, 300),
  experienceLevel: z.enum(EXPERIENCE_LEVELS),
  experienceNote: text(0, 500).optional(),
  urgency: z.enum(['NOW', 'SOON', 'SOMEDAY']),
  deadlineAt: dateOnly.nullish(),
  deadlineNote: text(0, 120).nullish(),
  language: z.enum(LANGUAGES).default('ka'),
});

export const createCourseSchema = screeningSchema.extend({
  priority: z.enum(PRIORITIES),
  /** Take the focus slot from the course that holds it (that one keeps its progress). */
  swap: z.boolean().default(false),
});

/** "Add a module to this course": what the learner wants added. */
export const addModuleSchema = z.object({ topic: text(3, 300) });

export const prioritySchema = z.object({ priority: z.enum(PRIORITIES), swap: z.boolean().default(false) });
export const quizSubmitSchema = z.object({ answers: z.array(z.number().int().min(0).max(3)).min(1).max(7) });

/** An answer to one open-ended question of a lesson (checked without AI, see lessonService.checkOpenAnswer). */
export const openAnswerSchema = z.object({ index: z.number().int().min(0).max(2), answer: z.string().trim().min(1).max(2000) }).strict();
export const completeSchema = z.object({ completed: z.boolean() });
export const mentorMessageSchema = z.object({ message: text(1, 2000) });
export const idSchema = z.string().uuid();

/** The most code one Code Studio submission may carry: html + css + js together, counted in UTF-8 bytes. */
export const CODE_SUBMISSION_MAX_BYTES = 150 * 1024;
/** "Submit the assignment" from the Code Studio: the three editors as plain text. Drafts never come here (they stay in localStorage). */
export const codeSubmissionSchema = z
  .object({ html: z.string().max(CODE_SUBMISSION_MAX_BYTES), css: z.string().max(CODE_SUBMISSION_MAX_BYTES), js: z.string().max(CODE_SUBMISSION_MAX_BYTES) })
  .strict()
  .refine((c) => c.html.trim() || c.css.trim() || c.js.trim(), 'Nothing to submit')
  .refine((c) => codeBytes(c) <= CODE_SUBMISSION_MAX_BYTES, `At most ${CODE_SUBMISSION_MAX_BYTES / 1024} KB of code`);
export const codeBytes = (c: { html: string; css: string; js: string }): number =>
  Buffer.byteLength(c.html, 'utf8') + Buffer.byteLength(c.css, 'utf8') + Buffer.byteLength(c.js, 'utf8');
export type CodeSubmission = z.infer<typeof codeSubmissionSchema>;

export type Screening = z.infer<typeof screeningSchema>;
export type CreateCourseInput = z.infer<typeof createCourseSchema>;
