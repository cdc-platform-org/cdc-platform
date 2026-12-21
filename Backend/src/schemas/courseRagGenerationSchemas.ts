/**
 * Zod schemas of "generate a course from knowledge (RAG) sources" in the admin curriculum editor:
 * the request bodies of routes/courses/ragGenerationAdmin.ts and the JSON shape the model must return
 * (services/courseRagGeneration/syllabus.ts). Source ids in the model output are the prompt's "S1".."Sn" labels;
 * services/courseRagGeneration/citations.ts drops every item whose citations do not point at a supplied chunk.
 */
import { z } from 'zod';

export const GENERATION_MODES = ['syllabus_only', 'full_course'] as const;
export type GenerationMode = (typeof GENERATION_MODES)[number];

export const RAG_LESSON_COUNT = { min: 3, max: 30, default: 10 } as const;

// Same id rules as the ready-made course agent's picker (schemas/readyCourseSchemas.ts): folders are uuids,
// documents are identified by their sourceFilename (one document = all chunk rows of one sourceFilename).
const folderIdsField = z.array(z.string().uuid()).max(50).default([]);
const sourceIdsField = z.array(z.string().trim().min(1).max(300)).max(100).default([]);
const languageField = z.enum(['ka', 'en']).default('ka');

export const knowledgeSelectionSchema = z.object({
  folderIds: folderIdsField,
  knowledgeSourceIds: sourceIdsField,
  language: languageField,
});
export type KnowledgeSelectionInput = z.infer<typeof knowledgeSelectionSchema>;

export const courseRagGenerateSchema = z
  .object({
    generationMode: z.enum(GENERATION_MODES),
    folderIds: folderIdsField,
    knowledgeSourceIds: sourceIdsField,
    language: languageField,
    lessonCount: z.number().int().min(RAG_LESSON_COUNT.min).max(RAG_LESSON_COUNT.max).default(RAG_LESSON_COUNT.default),
    // Optional extra focus from the admin ("for beginners, skip history"); trusted admin text, still fenced as data.
    focus: z.string().trim().max(1000).optional(),
    // full_course from an earlier "Generate Syllabus (Preview)": the server builds exactly what the admin saw.
    previewId: z.string().uuid().optional(),
  })
  .refine((v) => v.previewId !== undefined || v.folderIds.length > 0 || v.knowledgeSourceIds.length > 0, {
    message: 'Pick at least one knowledge folder, document or glossary set.',
    path: ['knowledgeSourceIds'],
  })
  .refine((v) => v.previewId === undefined || v.generationMode === 'full_course', {
    message: 'previewId is only used to build the full course.',
    path: ['previewId'],
  });
export type CourseRagGenerateInput = z.infer<typeof courseRagGenerateSchema>;

const text = (max: number) => z.string().trim().min(1).max(max);
// "S12" labels; anything else is dropped later, so the shape is lenient and only bounded.
const sourceRefs = z.array(z.string().trim().max(12)).max(8).default([]);

export const aiSyllabusSchema = z.object({
  sections: z
    .array(
      z.object({
        title: text(200),
        summary: z.string().trim().max(600).default(''),
        lessons: z
          .array(
            z.object({
              title: text(200),
              outline: z.array(text(400)).min(1).max(8),
              objectives: z.array(text(300)).max(5).default([]),
              keyTerms: z.array(z.object({ term: text(120), definition: text(500), sources: sourceRefs })).max(8).default([]),
              // Formative self-check questions only: no answer key is asked for or stored (grading stays elsewhere).
              quickChecks: z.array(z.object({ question: text(400), sources: sourceRefs })).max(4).default([]),
              sources: sourceRefs,
            })
          )
          .min(1)
          .max(12),
      })
    )
    .min(1)
    .max(12),
});
export type AiSyllabus = z.infer<typeof aiSyllabusSchema>;
