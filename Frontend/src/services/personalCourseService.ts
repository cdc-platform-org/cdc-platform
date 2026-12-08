/**
 * API client of "Lego Aia" personal courses - Backend routes/personalCourses.ts (/api/personal-courses) and the trial status
 * (/api/learning-trial). The server owns everything that matters: which priority is allowed on the learner's plan, progress,
 * access (trial / passes), the quiz answer key and the AI budget; this file only sends what the learner chose and shows the answer.
 * `problemOf` turns a failed call into { code, status, details } so the UI can react to a code (FOCUS_OCCUPIED, PLAN_REQUIRED,
 * DAILY_LIMIT, ...) instead of showing a raw error.
 */
import apiClient from './apiClient';

export type Priority = 'FOCUS_NOW' | 'ACTIVE' | 'BACKLOG';
export type Urgency = 'NOW' | 'SOON' | 'SOMEDAY';
export type ExperienceLevel = 'NONE' | 'BASIC' | 'INTERMEDIATE' | 'ADVANCED';
export type LockReason = 'NO_PLAN' | 'BACKLOG' | 'NEEDS_MONTHLY' | 'COMPLETED' | 'ARCHIVED';
export type AdviceReason = 'URGENT_DEADLINE' | 'URGENT_REPLACES_FOCUS' | 'FIRST_COURSE' | 'PARALLEL' | 'SLOT_TAKEN' | 'SAVE_FOR_LATER' | 'NO_PLAN';

export interface PlanInfo {
  tier: 'MONTHLY' | 'SINGLE' | 'NONE';
  basis: 'MONTHLY_PASS' | 'PAYG_PASS' | 'TRIAL' | null;
  endsAt: string | null;
}
export interface Offers {
  monthlyGel: number;
  weeklyGel: number;
  options: string[];
}
export interface CourseCard {
  id: string;
  title: string;
  goal: string;
  priority: Priority;
  recommendedPriority: Priority | null;
  priorityReason: string | null;
  status: 'ACTIVE' | 'COMPLETED' | 'ARCHIVED';
  language: string;
  grounded: boolean;
  progressPercent: number;
  deadlineAt: string | null;
  daysLeft: number | null;
  lessonCount: number;
  completedLessons: number;
  lockReason: LockReason | null;
  canLearn: boolean;
}
export interface NextStep {
  courseId: string;
  courseTitle: string;
  lessonId: string;
  lessonTitle: string;
  moduleTitle: string;
  remaining: number;
  daysLeft: number | null;
  lessonsPerDay: number | null;
  behind: boolean;
}
export interface Board {
  plan: PlanInfo;
  offers: Offers;
  courses: CourseCard[];
  nextStep: NextStep | null;
  suggestion: { courseId: string; title: string; daysLeft: number | null } | null;
  counts: { focus: number; active: number; backlog: number };
  limits: { activeParallel: number; backlog: number; totalOpen: number };
  canCreate: boolean;
}
export interface Screening {
  goal: string;
  experienceLevel: ExperienceLevel;
  experienceNote?: string;
  urgency: Urgency;
  deadlineAt?: string | null;
  deadlineNote?: string | null;
  language: string;
}
export interface Advice {
  plan: PlanInfo;
  advice: { recommended: Priority; reason: AdviceReason; allowed: Priority[]; swapNeeded: boolean };
  currentFocus: { id: string; title: string } | null;
  offers: Offers;
  canCreate: boolean;
}
export interface CourseDetail {
  course: CourseCard;
  plan: PlanInfo;
  offers: Offers;
  summary: string | null;
  experienceLevel: ExperienceLevel;
  sources: string[];
  modules: Array<{
    id: string;
    title: string;
    summary: string;
    lessons: Array<{ id: string; title: string; objective: string; minutes: number; completed: boolean; quizScore: number | null; opened: boolean }>;
  }>;
  /** Only after building: the focus slot was taken a moment earlier, the course was saved as an idea. */
  priorityAdjusted?: boolean;
}
export interface LessonContent {
  explanation: string;
  keyPoints: string[];
  // steps: 2-3 stages (lessons written since 2026-12-08; absent in older ones).
  practice: { title: string; instructions: string; deliverable: string; steps?: Array<{ title: string; instructions: string; deliverable: string }> };
  quiz: Array<{ question: string; options: string[] }>;
  // Open-ended questions, answered in the learner's own words (absent / empty in older lessons). No answers are sent.
  openQuestions?: Array<{ question: string }>;
}
/** The no-AI check of an open answer: the sample answer and which points of a good answer the learner's text covers. */
export interface OpenAnswerCheck {
  sampleAnswer: string;
  points: Array<{ text: string; covered: boolean }>;
  coveredCount: number;
}
export interface MentorLine {
  id: string;
  role: 'user' | 'mentor';
  text: string;
  createdAt: string;
}
export interface LessonView {
  lesson: { id: string; title: string; objective: string; minutes: number; moduleTitle: string; number: number; total: number; completed: boolean; quizScore: number | null; quizAttempts: number; codeSubmittedAt?: string | null; prevId: string | null; nextId: string | null };
  course: { id: string; title: string; goal: string; status: 'ACTIVE' | 'COMPLETED' | 'ARCHIVED'; priority: Priority; daysLeft: number | null };
  content: LessonContent | null;
  readOnly: boolean;
  messages: MentorLine[];
}
export interface QuizResult {
  score: number;
  bestScore: number;
  // All from the stored lesson (no AI call): chosenNote = why the picked option is right / wrong (null in older lessons).
  results: Array<{ correct: boolean; correctIndex: number; explanation: string; chosenNote?: string | null }>;
}
export interface TrialStatus {
  state: 'NONE' | 'ACTIVE' | 'EXPIRED';
  daysLeft: number;
  canActivate: boolean;
}

export interface Problem {
  status?: number;
  code?: string;
  message?: string;
  details: Record<string, unknown>;
}

/** What a failed call said: the machine-readable code and the extra fields of the answer (offers, currentFocus, reason...). */
export function problemOf(err: unknown): Problem {
  const res = (err as { response?: { status?: number; data?: Record<string, unknown> } })?.response;
  const data = res?.data ?? {};
  const { message, code, ...details } = data as { message?: string; code?: string };
  return { status: res?.status, code, message, details };
}

const data = <T,>(res: { data: { data: T } }): T => res.data.data;

export const getBoard = async () => data(await apiClient.get<{ data: Board }>('/personal-courses'));
export const adviseGoal = async (s: Screening) => data(await apiClient.post<{ data: Advice }>('/personal-courses/advice', s));
/** Builds the syllabus (one AI call, can take about half a minute). */
export const createCourse = async (s: Screening & { priority: Priority; swap?: boolean }) =>
  data(await apiClient.post<{ data: CourseDetail }>('/personal-courses', s, { timeout: 150_000 }));
export const getCourse = async (id: string) => data(await apiClient.get<{ data: CourseDetail }>(`/personal-courses/${encodeURIComponent(id)}`));
/** Adds ONE new AI-written module (2-5 lessons) at the end of a course the learner already has (one AI call, about half a minute). */
export const addModule = async (id: string, topic: string) =>
  data(await apiClient.post<{ data: CourseDetail }>(`/personal-courses/${encodeURIComponent(id)}/modules`, { topic }, { timeout: 150_000 }));
export const setPriority = async (id: string, priority: Priority, swap = false) =>
  data(await apiClient.patch<{ data: CourseDetail }>(`/personal-courses/${encodeURIComponent(id)}/priority`, { priority, swap }));
export const archiveCourse = async (id: string) => data(await apiClient.post<{ data: { archived: true } }>(`/personal-courses/${encodeURIComponent(id)}/archive`, {}));

/** Hands in the Code Studio work of a lesson (Backend codeSubmission.ts; at most 150 KB). Drafts never come here: they stay in localStorage. */
export const submitLessonCode = async (id: string, code: { html: string; css: string; js: string }) =>
  data(await apiClient.post<{ data: { submittedAt: string; bytes: number } }>(`/personal-courses/lessons/${encodeURIComponent(id)}/code-submission`, code, { timeout: 60_000 }));
export const getLesson = async (id: string) => data(await apiClient.get<{ data: LessonView }>(`/personal-courses/lessons/${encodeURIComponent(id)}`));
export const openLesson = async (id: string) => data(await apiClient.post<{ data: LessonView }>(`/personal-courses/lessons/${encodeURIComponent(id)}/open`, {}, { timeout: 150_000 }));
export const submitQuiz = async (id: string, answers: number[]) => data(await apiClient.post<{ data: QuizResult }>(`/personal-courses/lessons/${encodeURIComponent(id)}/quiz`, { answers }));
export const checkOpenAnswer = async (id: string, index: number, answer: string) =>
  data(await apiClient.post<{ data: OpenAnswerCheck }>(`/personal-courses/lessons/${encodeURIComponent(id)}/open-answer`, { index, answer }));
export const setLessonDone = async (id: string, completed: boolean) =>
  data(await apiClient.patch<{ data: { completed: boolean; progressPercent: number; courseCompleted: boolean } }>(`/personal-courses/lessons/${encodeURIComponent(id)}/complete`, { completed }));
export const askMentor = async (id: string, message: string) =>
  data(await apiClient.post<{ data: { reply: string; escalated: boolean; messagesLeft?: number } }>(`/personal-courses/lessons/${encodeURIComponent(id)}/mentor`, { message }, { timeout: 90_000 }));

export const getTrialStatus = async () => data(await apiClient.get<{ data: TrialStatus }>('/learning-trial/status'));
export const activateTrial = async () => data(await apiClient.post<{ data: TrialStatus }>('/learning-trial/activate', { source: 'dashboard' }));
