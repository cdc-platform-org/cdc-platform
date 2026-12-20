/**
 * API client for the Mastery Drill and the group final exam — Backend routes/courseMentorLearn.ts (/api/course-mentor/learn:
 * /courses/:id/drill*, /courses/:id/final-exam*, /final-exam/:attemptId*), services/courseMentorAgent/drillService.ts and
 * finalExamService.ts. Answers go out in DISPLAY indexes (the order the options were shown); the server maps them back.
 * UI: src/components/tools/courseMentor/learn/drill/ and pages/dashboard/tools/course-mentor/learn/[courseId]/exam.tsx.
 */
import apiClient from './apiClient';
import type { MasteryStatus } from './courseMentorService';
import type { ProctoringEventType, ProctoringView } from './courseProctoringService';

const LEARN = '/course-mentor/learn';
const course = (courseId: string) => `${LEARN}/courses/${encodeURIComponent(courseId)}`;
const attempt = (attemptId: string) => `${LEARN}/final-exam/${encodeURIComponent(attemptId)}`;

export type DrillItemType = 'MCQ' | 'TRUE_FALSE' | 'FILL_BLANK' | 'ORDERING' | 'MATCHING';

/** A question as shown: options / items / right column already in display order. Never the key. */
export interface DrillQuestion {
  itemId: string;
  topic: string;
  type: DrillItemType;
  prompt: string;
  options?: string[];
  items?: string[];
  left?: string[];
  right?: string[];
}

/** An answer in display indexes: choice (MCQ / TRUE_FALSE), text (FILL_BLANK), order (ORDERING), pairs (MATCHING). */
export interface DrillAnswer { choice?: number; text?: string; order?: number[]; pairs?: number[] }

export interface DrillTopic { masteryId: string; topic: string; status: MasteryStatus; masteryScore: number; streak: number; requiredStreak: number }

export interface ExamGate {
  open: boolean;
  pending: { topic: string; status: MasteryStatus; masteryScore: number }[];
  mastered: number;
  total: number;
  notStarted: string[];
}

export interface DrillView {
  state: 'QUESTION' | 'PREPARING' | 'DONE' | 'EXHAUSTED' | 'NO_BANK';
  question: DrillQuestion | null;
  topics: DrillTopic[];
  gate: ExamGate;
  /** Where the bank cannot serve: the AI practice round on this topic (the reinforcement panel's "Practise"). */
  fallback: { masteryId: string; topic: string } | null;
  bankBlocked: string | null;
}

export interface DrillResult {
  correct: boolean;
  correctAnswer: DrillAnswer | null;
  explanation: string;
  sourceExcerpt: string | null;
  mastery: { topic: string; status: MasteryStatus; streak: number; requiredStreak: number; masteryScore: number };
  canExplainDifferently: boolean;
}

export async function getDrill(courseId: string): Promise<DrillView> {
  return (await apiClient.get<DrillView>(`${course(courseId)}/drill`)).data;
}

export async function answerDrill(courseId: string, itemId: string, answer: DrillAnswer): Promise<DrillResult> {
  return (await apiClient.post<DrillResult>(`${course(courseId)}/drill/answer`, { itemId, answer })).data;
}

/** The "repeat your weak topics" gate in front of the final exam (no AI, no bank writing: cheap to poll). */
export async function getDrillReadiness(courseId: string): Promise<ExamGate> {
  return (await apiClient.get<ExamGate>(`${course(courseId)}/drill/readiness`)).data;
}

export async function explainDifferently(courseId: string, itemId: string): Promise<{ explanation: string; cached: boolean }> {
  return (await apiClient.post<{ explanation: string; cached: boolean }>(`${course(courseId)}/drill/explain`, { itemId }, { timeout: 60_000 })).data;
}

// ---- group final exam ----

export type ExamBlock =
  | { code: 'WEAK_TOPICS' }
  | { code: 'LESSONS'; done: number; total: number }
  | { code: 'NOT_ENOUGH_QUESTIONS'; available: number; needed: number }
  | { code: 'PASSED' }
  | { code: 'COOLDOWN'; retryAt: string }
  | { code: 'IN_PROGRESS'; attemptId: string };

export interface FinalExamView {
  state: 'CATALOG_EXAM' | 'IN_PROGRESS' | 'READY' | 'LOCKED' | 'PASSED' | 'PREPARING';
  catalogCourseId: string | null;
  block: ExamBlock | null;
  gate: ExamGate | null;
  lessons: { done: number; total: number };
  available: number;
  bankBlocked: string | null;
  attempts: { id: string; status: 'IN_PROGRESS' | 'SUBMITTED' | 'EXPIRED'; scorePct: number | null; passed: boolean | null; flagged: number; startedAt: string; submittedAt: string | null }[];
  rules: { questions: number; minutes: number; passPct: number; maxWarnings: number; retakeHours: number };
}

export interface ExamAttemptView {
  attemptId: string;
  courseId: string;
  status: 'IN_PROGRESS' | 'SUBMITTED' | 'EXPIRED';
  total: number;
  remainingMs?: number;
  questions: DrillQuestion[];
  result: { scorePct: number; passed: boolean; correct: number; flagged: number; passPct: number } | null;
}

export interface ExamSubmitResult {
  attemptId: string;
  scorePct: number;
  passed: boolean;
  correct: number;
  total: number;
  passPct: number;
  flagged: number;
  topics: { topic: string; correct: number; total: number }[];
}

export async function getFinalExam(courseId: string): Promise<FinalExamView> {
  return (await apiClient.get<FinalExamView>(`${course(courseId)}/final-exam`)).data;
}

export async function startFinalExam(courseId: string): Promise<{ attemptId: string }> {
  return (await apiClient.post<{ attemptId: string }>(`${course(courseId)}/final-exam/start`, {})).data;
}

export async function getExamAttempt(attemptId: string): Promise<ExamAttemptView> {
  return (await apiClient.get<ExamAttemptView>(attempt(attemptId))).data;
}

export async function submitFinalExam(attemptId: string, answers: { itemId: string; answer: DrillAnswer }[]): Promise<ExamSubmitResult> {
  return (await apiClient.post<ExamSubmitResult>(`${attempt(attemptId)}/submit`, { answers })).data;
}

// Focus Guard of one attempt: same { data: view } shape as /api/course-proctoring, so useFocusGuard can use it as its transport.
export async function getExamGuard(attemptId: string): Promise<ProctoringView> {
  return (await apiClient.get<{ data: ProctoringView }>(`${attempt(attemptId)}/guard`)).data.data;
}

export async function reportExamGuardEvent(attemptId: string, eventType: ProctoringEventType): Promise<ProctoringView> {
  return (await apiClient.post<{ data: ProctoringView }>(`${attempt(attemptId)}/events`, { eventType })).data.data;
}
