// "Knowledge / RAG sources" of the curriculum editor: pick verified knowledge, preview a grounded syllabus, build the course.
// Backend: routes/courses/ragGenerationAdmin.ts -> services/courseRagGeneration.
export { RagSourcesPanel } from './RagSourcesPanel';
export { useRagCourseGeneration } from './useRagCourseGeneration';
export type { RagCourseGeneration } from './useRagCourseGeneration';
export { LessonRagDraft } from './LessonRagDraft';
