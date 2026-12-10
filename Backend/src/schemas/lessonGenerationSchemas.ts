/**
 * Zod schemas of admin lesson generation: the request bodies of routes/courses/generationAdmin.ts and the
 * shape the AI must return for the text formats (services/learning/lessonContentGenerator.ts).
 */
import { z } from 'zod';

export const LESSON_FORMATS = ['video', 'slides', 'audioDrill', 'practice'] as const;
export type LessonFormat = (typeof LESSON_FORMATS)[number];
export type TextFormat = Exclude<LessonFormat, 'video'>;

const formatsField = z.array(z.enum(LESSON_FORMATS)).min(1).max(LESSON_FORMATS.length)
  .transform((list) => Array.from(new Set(list)));

const languageField = z.enum(['en', 'ka']).default('en');

export const lessonGenerateSchema = z.object({
  language: languageField,
  formats: formatsField.default(['video']),
});

export const courseGenerateSchema = z.object({
  language: languageField,
  overwriteExisting: z.boolean().default(false),
  sectionId: z.string().min(1).max(100).optional(),
  // For lessons that `lessonFormats` does not name. Video only = the behaviour before formats existed.
  formats: formatsField.default(['video']),
  lessonFormats: z.record(z.string().max(100), formatsField).optional(),
});

const line = z.string().trim().min(1).max(600);

export const slidesSchema = z.array(z.object({
  title: line,
  bullets: z.array(line).min(1).max(8),
  speakerNote: z.string().trim().max(2000).default(''),
})).min(2).max(12);

export const audioDrillSchema = z.object({
  intro: line,
  phrases: z.array(z.object({ say: line, note: z.string().trim().max(600).default('') })).min(3).max(15),
});

export const practiceSchema = z.object({
  task: z.string().trim().min(1).max(2000),
  steps: z.array(line).min(1).max(10),
  quiz: z.array(z.object({
    question: line,
    options: z.array(line).min(2).max(5),
    answerIndex: z.number().int().min(0),
  }).refine((q) => q.answerIndex < q.options.length, { message: 'answerIndex is outside the options' })).min(1).max(8),
});

export const textArtifactSchemas = { slides: slidesSchema, audioDrill: audioDrillSchema, practice: practiceSchema } as const;
