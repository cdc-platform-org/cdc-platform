/**
 * Client for the Focus Guard of individual AI-agent courses.
 * Student side: Backend routes/courseProctoring.ts (/api/course-proctoring). Admin side: routes/admin/adminCourseProctoring.ts.
 * The server owns every number (warnings, pause); the browser only reports what it saw.
 */
import apiClient from './apiClient';

export type ProctoringEventType =
  | 'RULES_ACCEPTED'
  | 'TAB_HIDDEN'
  | 'WINDOW_BLUR'
  | 'SCREENSHOT_KEY'
  | 'COPY_ATTEMPT'
  | 'PASTE_ATTEMPT'
  | 'CUT_ATTEMPT'
  | 'CONTEXT_MENU';

export type ProctoringContext = 'LESSON' | 'EXAM';

export interface ProctoringState {
  enabled: true;
  courseId: string;
  context: ProctoringContext;
  lessonId: string | null;
  warnings: number;
  maxWarnings: number;
  rulesAccepted: boolean;
  /** Lesson only: the learner has to wait until pausedUntil (ISO). */
  paused: boolean;
  pausedUntil: string | null;
  /** Pause left, in ms on the SERVER clock (0 when not paused): count down from this, never from the PC clock. */
  remainingMs: number;
  /** How many times the limit was reached in this scope - what the teacher sees as "flagged for review". */
  flagged: number;
  /** Set on the report that just crossed the limit. */
  limitReached?: boolean;
}

export type ProctoringView = { enabled: false } | ProctoringState;

/** courseId may be the catalog course or its mentor course (the AI lesson page only knows the latter). */
export async function getProctoringPolicy(courseId: string, opts: { context: ProctoringContext; lessonId?: string | null }): Promise<ProctoringView> {
  const params = { courseId, context: opts.context, ...(opts.lessonId ? { lessonId: opts.lessonId } : {}) };
  return (await apiClient.get<{ data: ProctoringView }>('/course-proctoring/policy', { params })).data.data;
}

export async function reportProctoringEvent(input: { courseId: string; context: ProctoringContext; lessonId?: string | null; eventType: ProctoringEventType }): Promise<ProctoringView> {
  return (await apiClient.post<{ data: ProctoringView }>('/course-proctoring/events', { ...input, lessonId: input.lessonId ?? undefined })).data.data;
}

// --- Admin ---

export interface ProctoringSummary {
  course: { id: string; deliveryMode: string; proctoringEnabled: boolean; proctoringMaxWarnings: number };
  totals: { learnersWithWarnings: number; warnings: number; flaggedLearners: number; rulesAccepted: number };
  learners: Array<{ userId: string; name: string | null; email: string | null; warnings: number; flagged: number; lastEventAt: string | null }>;
  recent: Array<{
    id: string;
    userId: string;
    name: string | null;
    email: string | null;
    lessonId: string | null;
    lessonTitle: string | null;
    context: ProctoringContext;
    eventType: ProctoringEventType | 'LIMIT_REACHED';
    occurredAt: string;
  }>;
}

export async function getProctoringSummary(courseId: string): Promise<ProctoringSummary> {
  return (await apiClient.get<{ data: ProctoringSummary }>(`/admin/course-proctoring/${courseId}/summary`)).data.data;
}
