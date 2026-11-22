import apiClient from './apiClient';

// ============================================================
// AI Educator VIP Hub — Frontend API client for Backend's routes/educatorHub.ts.
// ============================================================

export interface EducatorUsage {
  generationsUsed: number;
  generationsLimit: number;
  gradingsUsed: number;
  gradingsLimit: number;
}

export interface EducatorHubState {
  hasAccess: boolean;
  isVipActive: boolean;
  trialAvailable: boolean;
  trialActive: boolean;
  educatorVipTrialEndDate: string | null;
  // End of the paid 30-day period (BOG checkout); null for an admin grant.
  educatorVipPaidUntil?: string | null;
  priceGel?: number;
  usage: EducatorUsage | null;
  // Unified 3-day trial (Backend aiToolTrialService) and why access is locked.
  trial?: { state: 'AVAILABLE' | 'ACTIVE' | 'EXHAUSTED' | 'EXPIRED' | 'NOT_OFFERED'; used: number; cap: number; remaining: number; endsAt: string | null };
  lockedReason?: 'TRIAL_LIMIT_REACHED' | 'TRIAL_EXPIRED' | 'TOOL_LOCKED' | null;
}

export async function getEducatorHubState(): Promise<EducatorHubState> {
  const response = await apiClient.get<{ data: EducatorHubState }>('/educator-hub/state');
  return response.data.data;
}

export async function startEducatorVipTrial(): Promise<{ educatorVipTrialEndDate: string; trialDays: number }> {
  const response = await apiClient.post<{ data: { educatorVipTrialEndDate: string; trialDays: number } }>('/educator-hub/trial/start');
  return response.data.data;
}

export type QuestionType = 'MULTIPLE_CHOICE' | 'OPEN' | 'MATCHING';
export type Difficulty = 'EASY' | 'MEDIUM' | 'HARD' | 'MIXED';

export interface GenerateTestPayload {
  subject: string;
  grade: string;
  topic: string;
  questionTypes: QuestionType[];
  difficulty: Difficulty;
  questionCount: number;
  language: EducatorLanguage;
  sourceText?: string;
  sourceFile?: File;
}

export type StructuredQuestionType = 'MULTIPLE_CHOICE' | 'FREE_TEXT';

export interface StructuredTestQuestion {
  question: string;
  type: StructuredQuestionType;
  options?: Record<string, string>;
  correctAnswer: string;
}

export interface GeneratedTest {
  testSheet: string;
  answerKey: string;
  questions: StructuredTestQuestion[];
}

export async function generateTest(payload: GenerateTestPayload): Promise<GeneratedTest> {
  const formData = new FormData();
  formData.append('subject', payload.subject);
  formData.append('grade', payload.grade);
  formData.append('topic', payload.topic);
  formData.append('questionTypes', JSON.stringify(payload.questionTypes));
  formData.append('difficulty', payload.difficulty);
  formData.append('questionCount', String(payload.questionCount));
  formData.append('language', payload.language);
  if (payload.sourceText) formData.append('sourceText', payload.sourceText);
  if (payload.sourceFile) formData.append('sourceFile', payload.sourceFile);
  const response = await apiClient.post<{ data: GeneratedTest }>('/educator-hub/generate-test', formData, { timeout: 90 * 1000 });
  return response.data.data;
}

export interface GenerateRubricPayload {
  subject: string;
  grade: string;
  assessmentType: 'FORMATIVE' | 'SUMMATIVE' | 'DIAGNOSTIC' | 'PROJECT';
  skillOrTopic: string;
  scoringScale: string;
  language: EducatorLanguage;
}

export interface GeneratedRubric {
  rubric: string;
}

export async function generateRubric(payload: GenerateRubricPayload): Promise<GeneratedRubric> {
  const response = await apiClient.post<{ data: GeneratedRubric }>('/educator-hub/generate-rubric', payload, { timeout: 90 * 1000 });
  return response.data.data;
}

export interface GradeHomeworkPayload {
  assignmentPrompt: string;
  studentWorkText?: string;
  studentWorkImage?: File;
  gradingScale: string;
  language: EducatorLanguage;
}

export interface GradedHomework {
  score: string;
  errorAnalysis: string;
  feedback: string;
}

export async function gradeHomework(payload: GradeHomeworkPayload): Promise<GradedHomework> {
  const formData = new FormData();
  formData.append('assignmentPrompt', payload.assignmentPrompt);
  formData.append('gradingScale', payload.gradingScale);
  formData.append('language', payload.language);
  if (payload.studentWorkText) formData.append('studentWorkText', payload.studentWorkText);
  if (payload.studentWorkImage) formData.append('studentWork', payload.studentWorkImage);
  const response = await apiClient.post<{ data: GradedHomework }>('/educator-hub/grade-homework', formData, { timeout: 90 * 1000 });
  return response.data.data;
}

export interface GenerateDifferentiatedTaskPayload {
  subject: string;
  grade: string;
  topic: string;
  senAdaptations: boolean;
  language: EducatorLanguage;
}

export interface GeneratedDifferentiatedTask {
  basicLevel: string;
  standardLevel: string;
  advancedLevel: string;
  senAdaptations?: string;
}

export async function generateDifferentiatedTask(payload: GenerateDifferentiatedTaskPayload): Promise<GeneratedDifferentiatedTask> {
  const response = await apiClient.post<{ data: GeneratedDifferentiatedTask }>('/educator-hub/generate-differentiated-task', payload, { timeout: 90 * 1000 });
  return response.data.data;
}

export type LessonType = 'STANDARD' | 'STEM' | 'PROJECT_BASED';

export interface GenerateLessonPlanPayload {
  subject: string;
  grade: string;
  topic: string;
  durationMinutes: number;
  lessonType: LessonType;
  language: EducatorLanguage;
}

export interface GeneratedLessonPlan {
  lessonPlan: string;
}

export async function generateLessonPlan(payload: GenerateLessonPlanPayload): Promise<GeneratedLessonPlan> {
  const response = await apiClient.post<{ data: GeneratedLessonPlan }>('/educator-hub/generate-lesson-plan', payload, { timeout: 90 * 1000 });
  return response.data.data;
}

export type BureaucracyDocumentType = 'ACTIVITY_REPORT' | 'SELF_ASSESSMENT' | 'CLUB_PLAN' | 'PROJECT_APPLICATION';

export interface GenerateBureaucracyDocPayload {
  documentType: BureaucracyDocumentType;
  subject: string;
  grade: string;
  keyPoints: string;
  language: EducatorLanguage;
}

export interface GeneratedBureaucracyDoc {
  document: string;
}

export async function generateBureaucracyDoc(payload: GenerateBureaucracyDocPayload): Promise<GeneratedBureaucracyDoc> {
  const response = await apiClient.post<{ data: GeneratedBureaucracyDoc }>('/educator-hub/generate-bureaucracy-doc', payload, { timeout: 90 * 1000 });
  return response.data.data;
}

export type ParentLetterPurpose = 'PRAISE' | 'ACADEMIC_IMPROVEMENT' | 'BEHAVIORAL_NOTE' | 'ATTENDANCE';

export interface GenerateParentLetterPayload {
  studentName: string;
  grade: string;
  letterPurpose: ParentLetterPurpose;
  teacherNotes: string;
  language: EducatorLanguage;
}

export interface GeneratedParentLetter {
  letter: string;
}

export async function generateParentLetter(payload: GenerateParentLetterPayload): Promise<GeneratedParentLetter> {
  const response = await apiClient.post<{ data: GeneratedParentLetter }>('/educator-hub/generate-parent-letter', payload, { timeout: 90 * 1000 });
  return response.data.data;
}

// Output language of every generation: any of the 9 site locales.
export const EDUCATOR_LANGUAGES = ['ka', 'en', 'az', 'de', 'es', 'fr', 'hy', 'tr', 'uk'] as const;
export type EducatorLanguage = (typeof EDUCATOR_LANGUAGES)[number];
export function educatorLanguageFor(locale: string | undefined): EducatorLanguage {
  return (EDUCATOR_LANGUAGES as readonly string[]).includes(locale ?? '') ? (locale as EducatorLanguage) : 'en';
}

// ---- Sharing a generated test as a no-login student quiz ----

export interface CreateQuizPayload {
  title: string;
  language: 'ka' | 'en';
  questions: StructuredTestQuestion[];
}

export async function createQuiz(payload: CreateQuizPayload): Promise<{ id: string; shareToken: string }> {
  const response = await apiClient.post<{ data: { id: string; shareToken: string } }>('/educator-hub/quizzes', payload);
  return response.data.data;
}

export interface QuizSubmissionSummary {
  id: string;
  studentName: string;
  score: number;
  submittedAt: string;
}

export async function getQuizSubmissions(quizId: string): Promise<QuizSubmissionSummary[]> {
  const response = await apiClient.get<{ data: QuizSubmissionSummary[] }>(`/educator-hub/quizzes/${quizId}/submissions`);
  return response.data.data;
}
