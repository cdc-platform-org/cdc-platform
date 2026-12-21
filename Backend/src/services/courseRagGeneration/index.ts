/**
 * Course generation from knowledge (RAG) sources - public entry of the admin curriculum editor's "Knowledge / RAG sources" flow
 * (routes/courses/ragGenerationAdmin.ts). Files:
 *   selection.ts     pure rules: source filtering, glossary sets, script / locale and coverage warnings, chunk budget, S1..Sn labels
 *   sources.ts       picker list, auto-match (search only), no-AI coverage check, grounding context for the prompt
 *   citations.ts     pure: every item must cite a supplied chunk (else dropped), glossary merge, extractive fallback outline
 *   syllabus.ts      "Generate Syllabus (Preview)": one bounded model call, validated, cached per input for an hour
 *   previewStore.ts  the in-memory previews (repeat clicks, preview -> build), one generation per input in flight
 *   build.ts         "Build Full Course": appends sections + lessons with Lesson.generatedContent.ragDraft (citations)
 *   sourceStatus.ts  what became of the cited documents: live, pending replacement, replaced, removed (database, not the cache)
 *   lessonGrounding.ts + groundingPrompt.ts  the passages of one built lesson for its slides, quiz, assignments and videos (imported directly)
 * Exports: generateCourseFromKnowledge, listCourseKnowledgeSources, autoMatchSources, checkSelection, loadCourseForGeneration,
 * CourseRagError, and the draft types.
 */
import type { CourseRagGenerateInput } from '../../schemas/courseRagGenerationSchemas';
import { assertBuildable, buildCourseFromPreview } from './build';
import { getPreview } from './previewStore';
import { loadCourseForGeneration } from './sources';
import { generateSyllabus } from './syllabus';
import { CourseRagError, SyllabusDraft } from './types';

export { autoMatchSources, checkSelection, listCourseKnowledgeSources, loadCourseForGeneration } from './sources';
export { lessonSourceStatus } from './sourceStatus';
export { CourseRagError } from './types';
export type { RagLessonDraft, RagWarning, RagWarningCode, SyllabusDraft } from './types';

export interface CourseGenerationResult {
  generationMode: CourseRagGenerateInput['generationMode'];
  syllabus: SyllabusDraft;
  build?: { sectionsCreated: number; lessonsCreated: number; sectionIds: string[] };
}

export async function generateCourseFromKnowledge(courseId: string, input: CourseRagGenerateInput): Promise<CourseGenerationResult> {
  const request = {
    selection: { folderIds: input.folderIds, knowledgeSourceIds: input.knowledgeSourceIds },
    language: input.language,
    lessonCount: input.lessonCount,
    focus: input.focus,
  };
  if (input.generationMode === 'syllabus_only') {
    return { generationMode: input.generationMode, syllabus: await generateSyllabus(courseId, request) };
  }

  // full_course: refuse a published course before any model call is paid for.
  assertBuildable(await loadCourseForGeneration(courseId));
  let syllabus: SyllabusDraft;
  if (input.previewId) {
    const stored = getPreview(input.previewId);
    if (!stored || stored.courseId !== courseId) throw new CourseRagError(404, 'This preview has expired. Generate the syllabus again.', 'PREVIEW_NOT_FOUND');
    syllabus = stored;
  } else {
    syllabus = await generateSyllabus(courseId, request);
  }
  return { generationMode: input.generationMode, syllabus, build: await buildCourseFromPreview(syllabus) };
}
