/**
 * API client for the AI Course Mentor Agent — Backend routes/courseMentor.ts
 * (/api/course-mentor). Teacher side: courses, source documents, the
 * generated plan and its approval. UI lives in src/components/tools/courseMentor/.
 */
import apiClient from './apiClient';
import type { MentorPassTier, MentorSeat } from './mentorPassService';
import type { MasteryView, TaskAttempt } from './courseMentorMasteryService';

export type MentorCourseStatus = 'DRAFT' | 'PLANNING' | 'PLAN_READY' | 'ACTIVE' | 'PLAN_FAILED' | 'ARCHIVED';
export type MentorDocumentStatus = 'PROCESSING' | 'READY' | 'FAILED';
export type MentorLessonKind = 'LEARN' | 'PRACTICE' | 'REVIEW' | 'PROJECT' | 'ASSESSMENT';

export interface CourseInput {
  title: string;
  audience: string;
  goals: string;
  instructions?: string | null;
  teachingLocale: string;
  startDate: string;
  endDate: string;
  weekdays: number[];
  minutesPerLesson: number;
  excludedDates: string[];
  // Empty = the agent picks task types that suit the subject.
  taskTypes: string[];
}

// Must match Backend services/courseMentorAgent/taskTypes.ts.
export const TASK_TYPE_KEYS = ['QUIZ', 'SHORT_ANSWER', 'ESSAY', 'CALCULATION', 'CASE_STUDY', 'MATCHING', 'PRACTICAL', 'DESIGN', 'PROJECT', 'CODING', 'DEBUGGING'] as const;
export type TaskTypeKey = typeof TASK_TYPE_KEYS[number];

/** "used / max" students of one group; the server enforces max (409 GROUP_FULL). kind: first 2 groups of a teacher are free, later ones paid. */
export interface GroupCapacity {
  kind: 'free' | 'paid';
  used: number;
  max: number;
  full: boolean;
}

export interface MentorCourseListItem {
  id: string;
  title: string;
  status: MentorCourseStatus;
  startDate: string;
  endDate: string;
  joinCode: string;
  createdAt: string;
  /** null for a self-paced AI-led course (no group limit). */
  capacity: GroupCapacity | null;
  _count: { documents: number; lessons: number };
}

export interface MentorDocument {
  id: string;
  filename: string;
  sizeBytes: number;
  sourceUrl: string | null;
  note: string | null;
  status: MentorDocumentStatus;
  error: string | null;
  charCount: number;
  chunkCount: number;
  createdAt: string;
}

export interface MentorModule {
  id: string;
  position: number;
  title: string;
  summary: string;
  weight: number;
}

export interface LessonPlanBody {
  summary: string;
  flow: { step: string; minutes: number }[];
  realWorldExample: string;
  practiceIdeas: { type: string; description: string; difficulty: 'easy' | 'medium' | 'hard' }[];
  homework: { description: string; deliverable: string };
  sourceHeadings: string[];
}

export interface MentorLesson {
  id: string;
  moduleId: string;
  position: number;
  date: string;
  kind: MentorLessonKind;
  title: string;
  objectives: string[];
  topics: string[];
  plan: LessonPlanBody;
  teacherEdited: boolean;
}

export interface MentorCourseDetail extends CourseInput {
  id: string;
  status: MentorCourseStatus;
  planError: string | null;
  planSummary: { courseSummary: string; notesForTeacher: string[] } | null;
  planProgress: { step: string; done: number; total: number } | null;
  planGeneratedAt: string | null;
  joinCode: string;
  classDays: number;
  capacity: GroupCapacity | null;
  documents: MentorDocument[];
  modules: MentorModule[];
  lessons: MentorLesson[];
}

export interface LessonEdit {
  title?: string;
  objectives?: string[];
  topics?: string[];
  summary?: string;
  homework?: { description: string; deliverable: string };
}

const BASE = '/course-mentor/courses';

export async function listCourses(): Promise<MentorCourseListItem[]> {
  return (await apiClient.get<{ courses: MentorCourseListItem[] }>(BASE)).data.courses;
}

export async function createCourse(input: CourseInput): Promise<string> {
  return (await apiClient.post<{ course: { id: string } }>(BASE, input)).data.course.id;
}

export async function getCourse(id: string): Promise<MentorCourseDetail> {
  return (await apiClient.get<{ course: MentorCourseDetail }>(`${BASE}/${id}`)).data.course;
}

export async function updateCourse(id: string, input: CourseInput): Promise<void> {
  await apiClient.put(`${BASE}/${id}`, input);
}

export async function archiveCourse(id: string): Promise<void> {
  await apiClient.delete(`${BASE}/${id}`);
}

export async function uploadDocument(id: string, file: File, onProgress?: (pct: number) => void): Promise<void> {
  const form = new FormData();
  form.append('file', file);
  await apiClient.post(`${BASE}/${id}/documents`, form, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 10 * 60_000,
    onUploadProgress: (e) => {
      if (onProgress && e.total) onProgress(Math.round((e.loaded / e.total) * 100));
    },
  });
}

export async function addLink(id: string, url: string, locale?: string): Promise<void> {
  await apiClient.post(`${BASE}/${id}/links`, { url, locale });
}

export async function addPastedText(id: string, title: string, text: string): Promise<void> {
  await apiClient.post(`${BASE}/${id}/texts`, { title, text });
}

export async function deleteDocument(id: string, documentId: string): Promise<void> {
  await apiClient.delete(`${BASE}/${id}/documents/${documentId}`);
}

export async function startPlanning(id: string): Promise<void> {
  await apiClient.post(`${BASE}/${id}/plan`);
}

export async function approvePlan(id: string): Promise<void> {
  await apiClient.post(`${BASE}/${id}/approve`);
}

export async function updateLesson(id: string, lessonId: string, edit: LessonEdit): Promise<MentorLesson> {
  return (await apiClient.patch<{ lesson: MentorLesson }>(`${BASE}/${id}/lessons/${lessonId}`, edit)).data.lesson;
}

// Backend errors carry a safe { message }; fall back to a generic text.
export function apiErrorMessage(err: unknown, fallback: string): string {
  const data = (err as { response?: { data?: { message?: string; code?: string } } })?.response?.data;
  // A paused Focus Guard lesson answers 423: tell the guard its view is stale so the pause screen appears without a reload.
  if (data?.code === 'PROCTORING_PAUSED' && typeof window !== 'undefined') window.dispatchEvent(new Event('cdc:focus-guard-refresh'));
  return data?.message || fallback;
}

// ============================================================
// Student side — Backend routes/courseMentorLearn.ts (/api/course-mentor/learn).
// ============================================================

const LEARN = '/course-mentor/learn';

export interface MyMentorCourse {
  courseId: string;
  title: string;
  startDate: string;
  endDate: string;
  lessonCount: number;
  completedLessons: number;
}

export interface StudentLesson {
  id: string;
  moduleId: string;
  position: number;
  date: string;
  kind: MentorLessonKind;
  title: string;
  objectives: string[];
  status: 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED';
  score: number | null;
  // Teacher-led course: a future lesson stays locked until its date or until the teacher unlocks it.
  locked?: boolean;
}

export interface StudentCourse {
  id: string;
  title: string;
  minutesPerLesson: number;
  // Set for AI-led courses: the language students practise in (explanations follow the chosen language).
  aiLed?: { targetLanguage: string } | null;
  // Who covers this student here (school / pilot teacher, own pass); null = a pass is needed before a lesson starts.
  seat: MentorSeat | null;
  /** A free group's student whose e-mail is not confirmed yet: confirming it opens the free BASIC seat. */
  freeGroupNeedsEmail?: boolean;
  modules: { id: string; position: number; title: string }[];
  lessons: StudentLesson[];
  currentLessonId: string | null;
  progress: { completed: number; total: number; dueByToday: number; averageScore: number | null };
}

export interface MentorTask {
  id: string;
  type: TaskTypeKey;
  isHomework: boolean;
  // Follow-up practice generated because the student was weak on `topic`.
  isRemedial?: boolean;
  topic?: string | null;
  difficulty: 'easy' | 'medium' | 'hard';
  content: { title: string; instructions: string; options?: string[]; starterCode?: string; language?: string };
  answer: string | null;
  attachment: string | boolean | null;
  score: number | null;
  feedback: string | null;
  submittedAt: string | null;
  gradedAt: string | null;
  // Answered QUIZ only: which option was right, read from the stored key (no AI call).
  review?: { correctOption: number; chosenOption: number | null; correct: boolean } | null;
}

export type MasteryStatus = 'WEAK' | 'PRACTICING' | 'MASTERED';

// submitMentorTask answers with the graded task plus how the student now stands on its topic.
export type GradedTask = MentorTask & { weakSpot?: { topic: string; status: MasteryStatus; streak: number; masteryId?: string } };

export interface LessonEvaluation {
  summary: string;
  objectivesReached: string[];
  strengths: string[];
  struggles: string[];
  nextSteps: string[];
}

export interface LessonSession {
  id: string;
  locale?: string;
  status: 'IN_PROGRESS' | 'COMPLETED';
  score: number | null;
  evaluation: LessonEvaluation | null;
  lesson: { id: string; position: number; title: string; kind: MentorLessonKind; objectives: string[]; date: string };
  messages: { id: string; role: 'student' | 'mentor'; content: string; createdAt: string }[];
  tasks: MentorTask[];
  // Topics of this lesson the learner ever got wrong, with where they stand now (rebuilds the weak-spot banner after a reload).
  weakTopics?: { topic: string; status: MasteryStatus }[];
}

export async function joinMentorCourse(code: string): Promise<{ courseId: string; title: string }> {
  return (await apiClient.post<{ courseId: string; title: string }>(`${LEARN}/join`, { code })).data;
}

export async function listMyMentorCourses(): Promise<MyMentorCourse[]> {
  return (await apiClient.get<{ courses: MyMentorCourse[] }>(`${LEARN}/courses`)).data.courses;
}

export async function getStudentCourse(courseId: string): Promise<StudentCourse> {
  return (await apiClient.get<{ course: StudentCourse }>(`${LEARN}/courses/${courseId}`)).data.course;
}

export async function startLesson(courseId: string, lessonId: string, locale: string): Promise<LessonSession> {
  return (await apiClient.post<{ session: LessonSession }>(`${LEARN}/courses/${courseId}/lessons/${lessonId}/start`, { locale }, { timeout: 120_000 })).data.session;
}

export async function getSession(sessionId: string): Promise<LessonSession> {
  return (await apiClient.get<{ session: LessonSession }>(`${LEARN}/sessions/${sessionId}`)).data.session;
}

export async function sendMentorMessage(sessionId: string, text: string): Promise<{ reply: string; escalated: boolean }> {
  return (await apiClient.post<{ reply: string; escalated: boolean }>(`${LEARN}/sessions/${sessionId}/messages`, { text }, { timeout: 120_000 })).data;
}

export async function requestTasks(sessionId: string, homework: boolean, test = false): Promise<MentorTask[]> {
  return (await apiClient.post<{ tasks: MentorTask[] }>(`${LEARN}/sessions/${sessionId}/tasks`, { homework, ...(test ? { test: true } : {}) }, { timeout: 240_000 })).data.tasks;
}

// Long-form theory page of the lesson (written once per language on the server, then cached).
export async function fetchLessonTheory(sessionId: string): Promise<{ theory: string; words: number }> {
  return (await apiClient.post<{ theory: string; words: number }>(`${LEARN}/sessions/${sessionId}/theory`, {}, { timeout: 180_000 })).data;
}

// Adaptive weak-spot practice: micro-review (also posted to the chat) + fresh questions on the topic.
// explanation is set only for a NEW round; remediation is the stored micro-review (also for an unanswered round handed back).
export interface RemedialRound {
  explanation: string | null;
  remediation: { id: string; explanation: string; createdAt: string } | null;
  tasks: MentorTask[];
  status: MasteryStatus;
  sessionId: string;
}
export async function requestRemedial(sessionId: string, topic: string): Promise<RemedialRound> {
  return (await apiClient.post<RemedialRound>(`${LEARN}/sessions/${sessionId}/remedial`, { topic }, { timeout: 120_000 })).data;
}

export async function submitMentorTask(taskId: string, answer: string, file?: File): Promise<GradedTask> {
  const form = new FormData();
  if (answer) form.append('answer', answer);
  if (file) form.append('file', file);
  return (await apiClient.post<{ task: GradedTask }>(`${LEARN}/tasks/${taskId}/submit`, form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 180_000 })).data.task;
}

export async function finishLesson(sessionId: string): Promise<LessonSession> {
  return (await apiClient.post<{ session: LessonSession }>(`${LEARN}/sessions/${sessionId}/finish`, {}, { timeout: 180_000 })).data.session;
}

// ============================================================
// Teacher reports — Backend services/courseMentorAgent/teacherReports.ts.
// ============================================================

export interface ClassStudentRow {
  enrollmentId: string;
  studentId: string;
  name: string;
  email: string;
  active: boolean;
  joinedAt: string;
  lessonsCompleted: number;
  lessonsStarted: number;
  behindBy: number;
  averageScore: number | null;
  tasksDone: number;
  lastActivity: string | null;
  // The student's own pass (null when none, or when the class is covered by the teacher's plan).
  pass: { tier: MentorPassTier; expiresAt: string } | null;
  // Teacher unlock override for this student (lessons with position <= this are open).
  unlockedThrough: number;
}

export interface ClassOverview {
  totalLessons: number;
  dueLessons: number;
  // true = the teacher's school / pilot plan covers every student (no passes needed).
  classCovered: boolean;
  groupUnlockedThrough: number;
  // Lessons open this many days before their date (0 = on the day).
  openAheadDays: number;
  students: ClassStudentRow[];
}

export interface StudentReportSession {
  id: string;
  status: 'IN_PROGRESS' | 'COMPLETED';
  score: number | null;
  evaluation: (LessonEvaluation & { engagement?: string }) | null;
  startedAt: string;
  completedAt: string | null;
  messageCount: number;
  lesson: { position: number; title: string; date: string; kind: MentorLessonKind };
  // attempts: every answer to the task, oldest first, only when there was more than one (the row itself is the latest).
  tasks: (Omit<MentorTask, 'gradedAt'> & { attachment: boolean | null; attempts?: TaskAttempt[] })[];
}

export interface StudentReport {
  id: string;
  joinedAt: string;
  student: { name: string; email: string };
  sessions: StudentReportSession[];
  // Weak-points loop: before/after per topic (same view the student sees on the course page).
  mastery?: MasteryView;
}

export async function getClassOverview(courseId: string): Promise<ClassOverview> {
  return (await apiClient.get<ClassOverview>(`${BASE}/${courseId}/students`)).data;
}

export async function getStudentReport(courseId: string, enrollmentId: string): Promise<StudentReport> {
  return (await apiClient.get<{ report: StudentReport }>(`${BASE}/${courseId}/students/${enrollmentId}`)).data.report;
}

export async function getTaskAttachmentUrl(courseId: string, taskId: string): Promise<string> {
  return (await apiClient.get<{ url: string }>(`${BASE}/${courseId}/tasks/${taskId}/attachment`)).data.url;
}

// ============================================================
// Teacher: lesson unlocks + analytics — Backend lessonAccess.ts / teacherAnalytics.ts.
// ============================================================

export interface UnlockRequest { scope: 'group' | 'student'; enrollmentId?: string; mode: 'next' | 'all' | 'reset' }

export async function setOpenAheadDays(courseId: string, days: number): Promise<{ openAheadDays: number }> {
  return (await apiClient.put<{ openAheadDays: number }>(`${BASE}/${courseId}/open-ahead`, { days })).data;
}

export async function unlockLessons(courseId: string, input: UnlockRequest): Promise<{ unlockedThrough: number; totalLessons: number }> {
  return (await apiClient.post<{ unlockedThrough: number; totalLessons: number }>(`${BASE}/${courseId}/unlock`, input)).data;
}

export interface AnalyticsStudent {
  enrollmentId: string;
  name: string;
  email: string;
  completionPct: number;
  lessonsCompleted: number;
  quizAttempts: number;
  quizAvg: number | null;
  wrongAnswers: number;
  remedialDone: number;
  weakTopics: { topic: string; status: MasteryStatus; failures: number }[];
}

export interface CourseAnalytics {
  summary: { students: number; avgCompletionPct: number | null; quizAvg: number | null; quizAttempts: number; studentsWithWeakSpots: number };
  students: AnalyticsStudent[];
  topStruggling: { topic: string; attempts: number; wrong: number; wrongRate: number; studentsAffected: number; stillWeak: number }[];
  wrongAnswers: { enrollmentId: string; student: string; lesson: string; topic: string; type: string; question: string; studentAnswer: string; correctAnswer: string; score: number; gradedAt: string; remedial: boolean }[];
}

export interface AnalyticsSummary { headline: string; strengths: string[]; struggles: string[]; actions: string[] }

/** AI written summary of the whole class (Backend analyticsSummary.ts); costs one model call, cached on the server for a while. */
export async function getClassSummary(courseId: string): Promise<AnalyticsSummary> {
  return (await apiClient.post<{ summary: AnalyticsSummary }>(`${BASE}/${courseId}/analytics/summary`)).data.summary;
}

export async function getStudentSummary(courseId: string, enrollmentId: string): Promise<AnalyticsSummary> {
  return (await apiClient.post<{ summary: AnalyticsSummary }>(`${BASE}/${courseId}/students/${enrollmentId}/summary`)).data.summary;
}

export type ImprovementKind = 'MORE_EXAMPLES' | 'MORE_PRACTICE' | 'REMEMBER_POINT' | 'CLARIFY_TOPIC';
export interface ImprovementProposal {
  id: string; lessonId: string; lessonTitle: string; lessonPosition: number; topic: string; kind: ImprovementKind; status: string;
  evidence: { answers: number; wrong: number; wrongRate: number; studentsAffected: number; stillWeak: number; confusedChats: number };
  rationale: string; stale: boolean;
  preview: { before: Record<string, string[]>; after: Record<string, string[]> } | null;
}

/** The agent drafts lesson improvements from the analytics (Backend improvementAgent.ts); nothing changes until applyImprovement. */
export async function runImprovementAnalysis(courseId: string): Promise<{ weakLessons: number; proposals: number; failed: number }> {
  return (await apiClient.post<{ weakLessons: number; proposals: number; failed: number }>(`${BASE}/${courseId}/improvements/run`)).data;
}

export async function listImprovements(courseId: string): Promise<ImprovementProposal[]> {
  return (await apiClient.get<{ proposals: ImprovementProposal[] }>(`${BASE}/${courseId}/improvements`)).data.proposals;
}

export async function decideImprovement(courseId: string, proposalId: string, decision: 'apply' | 'reject'): Promise<void> {
  await apiClient.post(`${BASE}/${courseId}/improvements/${proposalId}/${decision}`);
}

export async function getCourseAnalytics(courseId: string): Promise<CourseAnalytics> {
  return (await apiClient.get<CourseAnalytics>(`${BASE}/${courseId}/analytics`)).data;
}
