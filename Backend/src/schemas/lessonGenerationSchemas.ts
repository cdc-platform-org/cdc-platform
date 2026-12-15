/**
 * Zod schemas of admin lesson generation: the request bodies of routes/courses/generationAdmin.ts and the
 * shape the AI must return for the text formats (services/learning/lessonContentGenerator.ts).
 */
import { z } from 'zod';

export const LESSON_FORMATS = ['video', 'slides', 'audioDrill', 'practice', 'quiz'] as const;
export type LessonFormat = (typeof LESSON_FORMATS)[number];
export type TextFormat = Exclude<LessonFormat, 'video'>;

// The types of practical work behind the `practice` format. 'quiz' is accepted too and means the `quiz` format.
export const PRACTICAL_TYPES = ['roleplay', 'writing', 'caseStudy', 'audioTask'] as const;
export type PracticalType = (typeof PRACTICAL_TYPES)[number];
export const ASSIGNMENT_TYPES = ['quiz', ...PRACTICAL_TYPES] as const;

const formatsField = z.array(z.enum(LESSON_FORMATS)).min(1).max(LESSON_FORMATS.length)
  .transform((list) => Array.from(new Set(list)));

const typesField = z.array(z.enum(ASSIGNMENT_TYPES)).min(1).max(ASSIGNMENT_TYPES.length)
  .transform((list) => Array.from(new Set(list)));

const languageField = z.enum(['en', 'ka']).default('en');

export const lessonGenerateSchema = z.object({
  language: languageField,
  // Omitted = video, unless only assignment types were sent (resolveRequest).
  formats: formatsField.optional(),
  // Omitted with `practice` = matched from the lesson's syllabus line.
  assignmentTypes: typesField.optional(),
});

export const courseGenerateSchema = z.object({
  language: languageField,
  overwriteExisting: z.boolean().default(false),
  sectionId: z.string().min(1).max(100).optional(),
  // For lessons that `lessonFormats` does not name. Omitted = video, as before formats existed.
  formats: formatsField.optional(),
  lessonFormats: z.record(z.string().max(100), formatsField).optional(),
  assignmentTypes: typesField.optional(),
  lessonAssignmentTypes: z.record(z.string().max(100), typesField).optional(),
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

const explained = z.string().trim().min(1).max(1000);

export const quizQuestionSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('choice'), question: line, options: z.array(line).min(2).max(5), answerIndex: z.number().int().min(0), explanation: explained }),
  z.object({ kind: z.literal('short'), question: line, answer: explained, explanation: explained }),
]);

// "Multiple-choice + short-answer": a test with only one of the two kinds is not accepted.
export const quizSchema = z.array(quizQuestionSchema).min(2).max(12).superRefine((questions, ctx) => {
  if (!questions.some((q) => q.kind === 'choice') || !questions.some((q) => q.kind === 'short')) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'the quiz needs multiple-choice and short-answer questions' });
  }
  if (questions.some((q) => q.kind === 'choice' && q.answerIndex >= q.options.length)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'answerIndex is outside the options' });
  }
});

export const assignmentSchema = z.object({
  type: z.enum(PRACTICAL_TYPES),
  title: line,
  instructions: z.string().trim().min(1).max(2000),
  // Meaning depends on the type, see ASSIGNMENT_GUIDE in services/learning/lessonAssessment.ts.
  items: z.array(line).min(1).max(12),
  successCriteria: z.array(line).min(1).max(8),
  sampleAnswer: z.string().trim().max(3000).default(''),
}).refine((a) => a.type !== 'caseStudy' || a.sampleAnswer.length > 0, { message: 'a case study needs its worked solution' });
export type Assignment = z.infer<typeof assignmentSchema>;

// `practice` is not here: its assignments are validated one by one, so one bad type does not lose the others.
export const textArtifactSchemas = { slides: slidesSchema, audioDrill: audioDrillSchema, quiz: quizSchema } as const;
