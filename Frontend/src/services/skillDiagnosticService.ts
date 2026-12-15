/**
 * API client of the public free skill diagnostic (Backend routes/skillDiagnostic.ts) and of the 7-day learning trial (routes/learningTrial.ts).
 * The diagnostic needs no login; the trial calls send the token like every other authenticated request (apiClient).
 * /skill-test uses the GOAL calls (startGoalDiagnostic / submitGoalDiagnostic: AI-written questions for the visitor's own goal); the fixed-track
 * calls (getDiagnosticTracks / startDiagnostic / submitDiagnostic) stay for the API's other consumers.
 */
import apiClient from './apiClient';

export interface DiagnosticTrack {
  id: string;
  title: string;
  questionCount: number;
}

export interface DiagnosticQuestion {
  id: string;
  text: string;
  options: string[];
}

export interface DiagnosticStart {
  track: string;
  title: string;
  token: string;
  questions: DiagnosticQuestion[];
}

export type DiagnosticLevel = 'BEGINNER' | 'ELEMENTARY' | 'INTERMEDIATE' | 'ADVANCED';

export interface DiagnosticSkill {
  skill: string;
  label: string;
  correct: number;
  total: number;
  percent: number;
  status: 'strong' | 'improve' | 'gap';
  tip: string | null;
}

export interface DiagnosticRecommendation {
  courseId: string;
  title: string;
  category: string | null;
  thumbnailUrl: string | null;
  reason: 'MATCH' | 'POPULAR';
}

export interface DiagnosticReport {
  track: string;
  trackTitle: string;
  level: DiagnosticLevel;
  percent: number;
  correct: number;
  total: number;
  skills: DiagnosticSkill[];
  strengths: string[];
  gaps: string[];
  recommendations: DiagnosticRecommendation[];
  recommendedCourseId: string | null;
}

export async function getDiagnosticTracks(lang: string): Promise<DiagnosticTrack[]> {
  return (await apiClient.get<{ data: DiagnosticTrack[] }>('/skill-diagnostic/tracks', { params: { lang } })).data.data;
}

export async function startDiagnostic(track: string, lang: string): Promise<DiagnosticStart> {
  return (await apiClient.post<{ data: DiagnosticStart }>('/skill-diagnostic/start', { track, lang })).data.data;
}

export async function submitDiagnostic(token: string, answers: Record<string, number>, lang: string): Promise<DiagnosticReport> {
  return (await apiClient.post<{ data: DiagnosticReport }>('/skill-diagnostic/submit', { token, answers, lang })).data.data;
}

/** Goal flow: what POST /skill-diagnostic/goal/start returns. The token is sealed (opaque to the browser) and carries the answer key. */
export interface GoalDiagnosticStart {
  kind: 'goal';
  goal: string;
  lang: 'ka' | 'en';
  token: string;
  questions: DiagnosticQuestion[];
}

export interface GoalDiagnosticReport {
  kind: 'goal';
  goal: string;
  level: DiagnosticLevel;
  percent: number;
  correct: number;
  total: number;
  skills: DiagnosticSkill[];
  strengths: string[];
  improve: string[];
  gaps: string[];
}

export async function startGoalDiagnostic(goal: string, lang: string): Promise<GoalDiagnosticStart> {
  return (await apiClient.post<{ data: GoalDiagnosticStart }>('/skill-diagnostic/goal/start', { goal, lang })).data.data;
}

export async function submitGoalDiagnostic(token: string, answers: Record<string, number>): Promise<GoalDiagnosticReport> {
  return (await apiClient.post<{ data: GoalDiagnosticReport }>('/skill-diagnostic/goal/submit', { token, answers })).data.data;
}

export interface LearningTrialStatus {
  state: 'NONE' | 'ACTIVE' | 'EXPIRED';
  startedAt: string | null;
  endsAt: string | null;
  daysLeft: number;
  courseId: string | null;
  canActivate: boolean;
}

export async function getLearningTrialStatus(): Promise<LearningTrialStatus> {
  return (await apiClient.get<{ data: LearningTrialStatus }>('/learning-trial/status')).data.data;
}

export async function activateLearningTrial(input: { courseId?: string | null; source?: 'diagnostic' | 'course-page' | 'dashboard' | 'pricing' }): Promise<LearningTrialStatus> {
  return (await apiClient.post<{ data: LearningTrialStatus }>('/learning-trial/activate', input)).data.data;
}
