/**
 * Course generation from knowledge (RAG) sources - shared types, limits and the error the route turns into an HTTP status.
 * Exports: CourseRagError, RagWarning, RagWarningCode, GroundingSource, DraftLesson, DraftSection, SyllabusDraft, RagLessonDraft,
 * GroundedFormat, MAX_GROUNDING_CHUNKS, MAX_GROUNDING_CHARS, MAX_TOTAL_LESSONS, PROMPT_VERSION.
 */

export class CourseRagError extends Error {
  constructor(public status: number, message: string, public code: string) {
    super(message);
    this.name = 'CourseRagError';
  }
}

/** How many retrieved chunks go into one syllabus prompt, and their character budget (~8-15k prompt tokens). */
export const MAX_GROUNDING_CHUNKS = 36;
export const MAX_GROUNDING_CHARS = 30_000;
/** Upper bound of lessons one build may add, whatever the model returns. */
export const MAX_TOTAL_LESSONS = 40;
/** Part of the preview cache key: bump when the prompt or the output shape changes. */
export const PROMPT_VERSION = 'course-rag-syllabus-v1';

/**
 * Warnings are codes + numbers, never prose: the admin UI translates them (Frontend i18n/admin), so every locale
 * gets the same message and the backend stays language-neutral.
 */
export type RagWarningCode =
  | 'SKIPPED_UNVERIFIED' // picked documents that are DRAFT / ARCHIVED / INTERNAL / AI_ONLY: never used
  | 'PENDING_REPLACEMENT' // a newer version of a used document waits for an admin's check; the verified one is still used
  | 'LOCALE_MISMATCH' // most source text is in another script than the generation language
  | 'LOW_COVERAGE' // the course title / description words are barely found in the sources
  | 'TRUNCATED' // more chunks matched than fit the prompt budget
  | 'DROPPED_UNCITED' // items the model returned without a valid source citation were removed
  | 'EXTRACTIVE_FALLBACK'; // the model was unavailable: the outline was cut from the sources, without glossary / quick checks

export interface RagWarning {
  code: RagWarningCode;
  count?: number;
  /** 0..1 share (coverage, script share). */
  share?: number;
}

/** One retrieved chunk as the prompt and the citations know it ("S1".."Sn"). */
export interface GroundingSource {
  id: string;
  sourceKey: string;
  title: string;
  documentId: string;
  chunkId: string | null;
  kind: 'document' | 'glossary';
  /** First characters of the chunk, for the admin's citation list (never sent to learners). */
  excerpt: string;
}

export interface DraftLesson {
  title: string;
  outline: string[];
  objectives: string[];
  keyTerms: { term: string; definition: string; sources: string[] }[];
  quickChecks: { question: string; sources: string[] }[];
  sources: string[];
}

export interface DraftSection {
  title: string;
  summary: string;
  lessons: DraftLesson[];
  sources: string[];
}

export interface SyllabusDraft {
  previewId: string;
  courseId: string;
  language: 'ka' | 'en';
  mode: 'ai' | 'extractive';
  sections: DraftSection[];
  glossary: { term: string; definition: string; sources: string[] }[];
  sources: GroundingSource[];
  warnings: RagWarning[];
  stats: { documents: number; chunks: number; matchedChunks: number; droppedUncited: number; skippedUnverified: number };
  cached: boolean;
  createdAt: string;
}

/** Text formats of a lesson whose citations are recorded (schemas/lessonGenerationSchemas.ts TextFormat). */
export type GroundedFormat = 'slides' | 'audioDrill' | 'quiz' | 'practice';

/**
 * What a built lesson keeps in Lesson.generatedContent.ragDraft (admin-only JSON, never in learner responses).
 * Nothing that grades reads it: Mastery Drill banks and the Exam stay produced by their own pipelines, so a draft can never become
 * an answer key. The lesson's own quiz and assignments (generatedContent[lang]) are written later by lessonContentGenerator.ts from
 * the still-published documents cited here (lessonGrounding.ts).
 */
export interface RagLessonDraft {
  version: 1;
  previewId: string;
  generatedAt: string;
  language: 'ka' | 'en';
  mode: 'ai' | 'extractive';
  outline: string[];
  objectives: string[];
  keyTerms: DraftLesson['keyTerms'];
  quickChecks: DraftLesson['quickChecks'];
  /** `anchor`: the passage's opening words, which find it again after a re-index gave it a new chunkId (lessonGrounding.ts). */
  sources: (Omit<GroundingSource, 'excerpt'> & { anchor?: string })[];
  /** Per language: which documents each generated format cites (lessonGrounding.ts withGroundedFormats). Absent until then. */
  grounded?: Partial<Record<'ka' | 'en', Partial<Record<GroundedFormat, { sourceKey: string; title: string }[]>>>>;
}
