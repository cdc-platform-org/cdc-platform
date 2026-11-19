// API client for Educator Hub essay / writing assignments
// (Backend routes/educatorHubEssays.ts, profiles in config/curriculumProfiles).
import apiClient from './apiClient';
import type { EducatorLanguage } from './educatorHubService';

export type EssayType = 'SINGLE' | 'CHOICE' | 'COMPARATIVE' | 'ARGUMENTATIVE' | 'TEXT_ANALYSIS';

export interface CurriculumProfile {
  id: string;
  name: string;
  language: EducatorLanguage;
  subject: string;
  gradeBands: { id: string; label: string; words: { min: number; max: number } }[];
  scale: { label: string; min: number; max: number; pass: number; higherIsBetter: boolean; letters?: string[]; note: string };
  genres: { id: string; label: string }[];
  exams: string[];
  criteria: { id: string; label: string; weight: number; descriptor: string }[];
  conventions: string[];
}

export interface EssayWork { title: string; author?: string }
export interface EssayCriterion { label: string; points: number; descriptor?: string }

export interface GenerateEssayPayload {
  profileId: string;
  gradeBandId: string;
  grade: string;
  subject: string;
  type: EssayType;
  works: EssayWork[];
  topic?: string;
  wordMin: number;
  wordMax: number;
  criteria: EssayCriterion[];
  teacherNotes?: string;
  language: EducatorLanguage;
}

export interface GeneratedEssayAssignment {
  title: string;
  studentSheet: string;
  teacherGuide: string;
  rubric: { label: string; maxPoints: number; levels: { points: string; descriptor: string }[] }[];
  totalPoints: number;
}

export interface GradedEssay {
  chosenWork: string | null;
  wordCount: number | null;
  criteria: { label: string; points: number; maxPoints: number; comment: string }[];
  totalPoints: number;
  maxPoints: number;
  percent: number;
  mark: string;
  passed: boolean;
  flags: string[];
  strengths: string;
  improvements: string;
  feedbackToStudent: string;
}

let profilesPromise: Promise<CurriculumProfile[]> | null = null;
export function getCurriculumProfiles(): Promise<CurriculumProfile[]> {
  if (!profilesPromise) {
    profilesPromise = apiClient.get<{ data: CurriculumProfile[] }>('/educator-hub/essays/profiles')
      .then(response => response.data.data)
      .catch(error => { profilesPromise = null; throw error; });
  }
  return profilesPromise;
}

export async function generateEssayAssignment(payload: GenerateEssayPayload): Promise<GeneratedEssayAssignment> {
  return (await apiClient.post<{ data: GeneratedEssayAssignment }>('/educator-hub/essays/generate', payload)).data.data;
}

export async function gradeEssayWork(payload: {
  profileId: string; language: EducatorLanguage; type: EssayType; title: string; task: string; works: EssayWork[];
  wordMin: number; wordMax: number; rubric: { label: string; maxPoints: number }[]; studentText?: string;
}, photo?: File | null): Promise<GradedEssay> {
  const form = new FormData();
  form.append('payload', JSON.stringify(payload));
  if (photo) form.append('studentWork', photo);
  return (await apiClient.post<{ data: GradedEssay }>('/educator-hub/essays/grade', form)).data.data;
}

const LOCALE_PROFILE: Record<string, string> = { ka: 'GE', en: 'US', de: 'DE', fr: 'FR', es: 'ES', uk: 'UA', tr: 'TR', az: 'AZ', hy: 'AM' };
export function defaultProfileId(locale: string | undefined): string {
  return LOCALE_PROFILE[locale ?? ''] ?? 'GE';
}

/** Default rubric from the profile: weights spread over a 10-point total, teacher-editable. */
export function defaultCriteria(profile: CurriculumProfile, total = 10): EssayCriterion[] {
  const rows = profile.criteria.map(c => ({ label: c.label, points: Math.max(1, Math.round((c.weight / 100) * total)), descriptor: c.descriptor }));
  const diff = total - rows.reduce((sum, r) => sum + r.points, 0);
  if (rows.length && diff !== 0) rows[0].points = Math.max(1, rows[0].points + diff);
  return rows;
}
