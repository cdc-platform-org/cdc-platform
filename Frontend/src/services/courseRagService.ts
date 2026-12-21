/**
 * Admin client of "generate a course from knowledge (RAG) sources" in the curriculum editor:
 * Backend routes/courses/ragGenerationAdmin.ts (/api/courses/:courseId/knowledge-sources*, /generate-course).
 * The per-lesson format generation (slides, video, quiz) stays in courseService.generateCourseVideos.
 */
import apiClient from './apiClient';

export type GenerationMode = 'syllabus_only' | 'full_course';
export type RagLanguage = 'ka' | 'en';

export interface RagFolder { id: string; nameKa: string; nameEn: string; parentId: string | null; verifiedCount: number; glossaryCount: number }
export interface RagDocument {
  key: string;
  title: string;
  folderId: string | null;
  kind: 'document' | 'glossary';
  /** Script most of the text is in: 'latin' covers English (and other Latin-script languages). */
  script: 'ka' | 'latin' | 'other' | 'mixed' | 'unknown';
  chunks: number;
  updatedAt: string;
}
export interface RagSourceList { folders: RagFolder[]; documents: RagDocument[]; unverifiedCount: number }

export type RagWarningCode = 'SKIPPED_UNVERIFIED' | 'PENDING_REPLACEMENT' | 'LOCALE_MISMATCH' | 'LOW_COVERAGE' | 'TRUNCATED' | 'DROPPED_UNCITED' | 'EXTRACTIVE_FALLBACK';
export interface RagWarning { code: RagWarningCode; count?: number; share?: number }

export interface RagSelectionCheck {
  documents: number;
  chunks: number;
  matchedChunks: number;
  skippedUnverified: number;
  glossarySets: number;
  coverage: number | null;
  warnings: RagWarning[];
}

export interface RagGroundingSource { id: string; sourceKey: string; title: string; documentId: string; chunkId: string | null; kind: 'document' | 'glossary'; excerpt: string }
export interface RagKeyTerm { term: string; definition: string; sources: string[] }
export interface RagQuickCheck { question: string; sources: string[] }
export interface RagDraftLesson { title: string; outline: string[]; objectives: string[]; keyTerms: RagKeyTerm[]; quickChecks: RagQuickCheck[]; sources: string[] }
export interface RagDraftSection { title: string; summary: string; lessons: RagDraftLesson[]; sources: string[] }

export interface RagSyllabus {
  previewId: string;
  courseId: string;
  language: RagLanguage;
  mode: 'ai' | 'extractive';
  sections: RagDraftSection[];
  glossary: RagKeyTerm[];
  sources: RagGroundingSource[];
  warnings: RagWarning[];
  stats: { documents: number; chunks: number; matchedChunks: number; droppedUncited: number; skippedUnverified: number };
  cached: boolean;
  createdAt: string;
}

export interface RagGenerationResult {
  generationMode: GenerationMode;
  syllabus: RagSyllabus;
  build?: { sectionsCreated: number; lessonsCreated: number; sectionIds: string[] };
}

export interface RagSelection { folderIds: string[]; knowledgeSourceIds: string[] }

export interface RagGenerateBody extends RagSelection {
  generationMode: GenerationMode;
  language: RagLanguage;
  lessonCount?: number;
  focus?: string;
  previewId?: string;
}

/** What became of a document a built lesson cites (Backend courseRagGeneration/sourceStatus.ts). */
export type RagSourceState = 'live' | 'pending_replacement' | 'replaced' | 'removed';
export interface RagSourceStatus { sourceKey: string; documentId: string | null; state: RagSourceState; servedBy: string | null }

const base = (courseId: string) => `/courses/${courseId}`;

export const listRagSources = async (courseId: string) =>
  (await apiClient.get<{ data: RagSourceList }>(`${base(courseId)}/knowledge-sources`)).data.data;

export const autoMatchRagSources = async (courseId: string) =>
  (await apiClient.get<{ data: RagSelection & { matches: { key: string; title: string; score: number }[] } }>(`${base(courseId)}/knowledge-sources/auto-match`)).data.data;

export const getLessonSourceStatus = async (lessonId: string) =>
  (await apiClient.get<{ data: RagSourceStatus[] }>(`/courses/lessons/${lessonId}/knowledge-status`)).data.data;

export const checkRagSelection = async (courseId: string, selection: RagSelection, language: RagLanguage) =>
  (await apiClient.post<{ data: RagSelectionCheck }>(`${base(courseId)}/knowledge-sources/check`, { ...selection, language })).data.data;

export const generateCourseFromKnowledge = async (courseId: string, body: RagGenerateBody) =>
  (await apiClient.post<{ data: RagGenerationResult }>(`${base(courseId)}/generate-course`, body)).data.data;
