/**
 * Personal courses ("Lego Aia") - shared constants, the error type and the shapes the AI must return.
 * Exports: PersonalCourseError, PRIORITIES, Priority, LIMITS, LANGUAGE_NAMES, outlineSchema, newModuleSchema, lessonContentSchema,
 *          Outline, LessonContent, publicLessonContent, quizAnswerKey.
 *
 * Everything a model writes goes through these zod schemas before it is stored or shown (model output is
 * untrusted): strings are collapsed and clipped, counts are bounded, and a quiz question whose correct answer
 * does not point at one of its options is rejected. The quiz answer key never leaves the server
 * (publicLessonContent strips it; quizAnswerKey is what the grader reads).
 */
import { z } from 'zod';

export class PersonalCourseError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code: string,
    /** Extra machine-readable context for the UI (upgrade offers, the course that holds the focus slot...). */
    readonly details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'PersonalCourseError';
  }
}

export const PRIORITIES = ['FOCUS_NOW', 'ACTIVE', 'BACKLOG'] as const;
export type Priority = (typeof PRIORITIES)[number];

/** Caps that bound the AI cost and the clutter of one account (the monthly 35 GEL ledger is the hard stop on top). */
export const LIMITS = {
  /** Courses working in parallel next to the focus one (monthly pass only). */
  activeParallel: 4,
  /** Saved ideas / syllabus previews. A single-course plan keeps fewer: every preview costs one AI call. */
  backlogMonthly: 8,
  backlogSingle: 3,
  /** Courses that are not archived, all priorities together. */
  totalOpen: 12,
  /** Syllabus size. */
  maxLessons: 16,
  /** A course grown by "add a module" stays bounded: modules and lessons in total (each new module is one metered AI call). */
  maxModulesPerCourse: 10,
  maxLessonsPerCourse: 32,
  /** Lessons in ONE added module. */
  maxLessonsPerAddedModule: 5,
  /** A deadline within this many days makes a goal "urgent". */
  urgentDays: 14,
} as const;

// Names the model understands for "write everything in <language>" (the nine site languages).
export const LANGUAGE_NAMES: Record<string, string> = {
  ka: 'Georgian',
  en: 'English',
  de: 'German',
  es: 'Spanish',
  fr: 'French',
  tr: 'Turkish',
  uk: 'Ukrainian',
  az: 'Azerbaijani',
  hy: 'Armenian',
};

/** Teaching languages: the nine site locale codes. */
export const LANGUAGES = ['ka', 'en', 'de', 'es', 'fr', 'tr', 'uk', 'az', 'hy'] as const;

const clip = (max: number) => z.string().transform((s) => s.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max));
const line = (max: number) => z.string().transform((s) => s.replace(/\s+/g, ' ').trim().slice(0, max));

export const outlineSchema = z.object({
  title: line(100).pipe(z.string().min(2)),
  summary: line(600).default(''),
  modules: z
    .array(
      z.object({
        title: line(100).pipe(z.string().min(1)),
        summary: line(300).default(''),
        lessons: z
          .array(
            z.object({
              title: line(120).pipe(z.string().min(1)),
              objective: line(300).default(''),
              minutes: z.coerce.number().int().min(10).max(120).catch(30),
            })
          )
          .min(1)
          .max(6),
      })
    )
    .min(1)
    .max(6),
});
export type Outline = z.infer<typeof outlineSchema>;

/** One module the learner asked to add to an existing course (2-5 lessons; the same field rules as a module of the outline). */
export const newModuleSchema = outlineSchema.shape.modules.element
  .extend({ lessons: outlineSchema.shape.modules.element.shape.lessons.min(2).max(LIMITS.maxLessonsPerAddedModule) });
export type NewModule = z.infer<typeof newModuleSchema>;

const quizQuestionSchema = z
  .object({
    question: line(300).pipe(z.string().min(3)),
    options: z.array(line(200).pipe(z.string().min(1))).min(2).max(4),
    correctIndex: z.coerce.number().int().min(0),
    explanation: line(600).default(''),
    // One stored line per option (why it is right / wrong), shown after the check at no AI cost.
    // A list that does not match the options one-to-one is dropped rather than shown against the wrong option.
    optionNotes: z.array(line(300)).max(4).optional(),
  })
  .refine((q) => q.correctIndex < q.options.length, { message: 'correctIndex must point at an option' })
  .transform((q) => (q.optionNotes && q.optionNotes.length !== q.options.length ? { ...q, optionNotes: undefined } : q));

/** One stage of a multi-stage practice task (lessons written since 2026-12-08; older lessons have none). */
const practiceStepSchema = z.object({
  title: line(120).pipe(z.string().min(1)),
  instructions: clip(1200).pipe(z.string().min(10)),
  deliverable: line(300).default(''),
});

/**
 * An open-ended question: the learner answers in their own words. The sample answer and the points a good answer
 * covers stay on the server until the learner has written an answer (checkOpenAnswer), like the quiz key.
 */
const openQuestionSchema = z.object({
  question: line(300).pipe(z.string().min(3)),
  sampleAnswer: clip(1200).pipe(z.string().min(3)),
  keyPoints: z.array(line(200).pipe(z.string().min(1))).min(1).max(5),
});

export const lessonContentSchema = z.object({
  explanation: clip(6000).pipe(z.string().min(20)),
  keyPoints: z.array(line(220).pipe(z.string().min(1))).min(1).max(6),
  practice: z.object({
    title: line(120).pipe(z.string().min(1)),
    instructions: clip(1500).pipe(z.string().min(10)),
    deliverable: line(300).default(''),
    // 2-3 stages with a concrete result each. Optional, and a malformed list is dropped rather than failing the whole
    // lesson: stored lessons from before keep parsing, and a slip of the model never costs the learner the lesson.
    steps: z.array(practiceStepSchema).min(2).max(3).optional().catch(undefined),
  }),
  // 5-7 questions in total since 2026-12-08: multiple choice here (older lessons have 2-5) ...
  quiz: z.array(quizQuestionSchema).min(2).max(7),
  // ... plus 1-2 open-ended ones (none in older lessons; dropped, not fatal, when malformed).
  openQuestions: z.array(openQuestionSchema).min(1).max(3).optional().catch(undefined),
});
export type LessonContent = z.infer<typeof lessonContentSchema>;

/** What the browser may see of a lesson: the quiz without its answers. */
export function publicLessonContent(content: LessonContent) {
  return {
    explanation: content.explanation,
    keyPoints: content.keyPoints,
    practice: content.practice,
    quiz: content.quiz.map((q) => ({ question: q.question, options: q.options })),
    openQuestions: (content.openQuestions ?? []).map((q) => ({ question: q.question })),
  };
}

/** The server-side key of the self-check quiz, in question order. */
export const quizAnswerKey = (content: LessonContent) => content.quiz.map((q) => ({ correctIndex: q.correctIndex, explanation: q.explanation, optionNotes: q.optionNotes }));
