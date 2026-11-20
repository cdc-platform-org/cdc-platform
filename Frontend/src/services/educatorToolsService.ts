// API client for the Educator Hub planning/assessment tools and "My materials"
// (Backend routes/educatorHubTools.ts and routes/educatorHubMaterials.ts).
// Every generation returns the saved materialId so the UI can save edits back.
import apiClient from './apiClient';
import type { EducatorLanguage } from './educatorHubService';

interface Base { profileId?: string; language: EducatorLanguage }
type Generated<T> = { data: T; materialId: string | null };

export interface ComplexTaskPayload extends Base { subject: string; grade: string; topic: string; issues?: string; outcomes?: string; product?: string; days?: number }
export interface ComplexTask {
  title: string; taskStatement: string; targetConcepts: string[]; keyQuestions: string[]; subConcepts: string[];
  stages: { stage: string; activities: string[] }[]; product: string; criteria: string[]; markdown: string;
}

export interface YearPlanPayload extends Base { subject: string; grade: string; weeks: number; hoursPerWeek: number; notes?: string }
export interface YearPlanTheme { title: string; hours: number; concepts: string[]; outcomes: string[]; complexTasks: string[] }
export interface YearPlan { title: string; totalHours: number; themes: YearPlanTheme[]; markdown: string }

export const WORKSHEET_EXERCISES = ['FILL_BLANK', 'MATCHING', 'MULTIPLE_CHOICE', 'TRUE_FALSE', 'SHORT_ANSWER', 'ORDERING', 'OPEN'] as const;
export type WorksheetExercise = (typeof WORKSHEET_EXERCISES)[number];
export interface WorksheetPayload extends Base { subject: string; grade: string; topic: string; exerciseTypes: WorksheetExercise[]; count: number; difficulty: 'EASY' | 'MEDIUM' | 'HARD' | 'MIXED'; sourceText?: string }
export interface Worksheet { title: string; studentSheet: string; answerKey: string }

export type JournalTone = 'WARM' | 'NEUTRAL' | 'FORMAL';
export interface JournalStudent { name: string; score?: string; note?: string }
export interface JournalPayload extends Base { subject?: string; assignment?: string; tone: JournalTone; students: JournalStudent[] }
export interface JournalComment { name: string; comment: string }
export const JOURNAL_COMMENT_MAX = 300;

const post = async <T>(path: string, body: unknown): Promise<Generated<T>> => (await apiClient.post<Generated<T>>(`/educator-hub/tools/${path}`, body)).data;
export const generateComplexTask = (p: ComplexTaskPayload) => post<ComplexTask>('complex-task', p);
export const generateYearPlan = (p: YearPlanPayload) => post<YearPlan>('year-plan', p);
export const generateWorksheet = (p: WorksheetPayload) => post<Worksheet>('worksheet', p);
export const generateJournalComments = (p: JournalPayload) => post<{ comments: JournalComment[] }>('journal-comments', p);

// ---- My materials ----

export const MATERIAL_TYPES = [
  'LESSON_PLAN', 'YEAR_PLAN', 'COMPLEX_TASK', 'TEST', 'WORKSHEET', 'ESSAY', 'ESSAY_GRADE', 'RUBRIC', 'GRADING',
  'SEN', 'BUREAUCRACY', 'PARENT_LETTER', 'JOURNAL_COMMENT',
] as const;
export type MaterialType = (typeof MATERIAL_TYPES)[number];
export interface MaterialSummary { id: string; type: MaterialType; title: string; subject: string | null; grade: string | null; createdAt: string; updatedAt: string }
export interface Material extends MaterialSummary { body: string; content: unknown }

export async function listMaterials(params: { q?: string; type?: MaterialType | ''; page?: number } = {}) {
  const query = { ...(params.q ? { q: params.q } : {}), ...(params.type ? { type: params.type } : {}), page: params.page ?? 1 };
  return (await apiClient.get<{ data: { items: MaterialSummary[]; total: number; page: number; pageSize: number } }>('/educator-hub/materials', { params: query })).data.data;
}
export const getMaterial = async (id: string) => (await apiClient.get<{ data: Material }>(`/educator-hub/materials/${id}`)).data.data;
export const updateMaterial = async (id: string, patch: { title?: string; body?: string; content?: unknown }) => (await apiClient.patch<{ data: Material }>(`/educator-hub/materials/${id}`, patch)).data.data;
export const duplicateMaterial = async (id: string, suffix: string) => (await apiClient.post<{ data: Material }>(`/educator-hub/materials/${id}/duplicate`, { suffix })).data.data;
export const deleteMaterial = async (id: string) => { await apiClient.delete(`/educator-hub/materials/${id}`); };
