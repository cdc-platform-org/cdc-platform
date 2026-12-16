import apiClient from './apiClient';
import { currentSiteLocale } from '../utils/locale';
import type { CertificateLang } from '../components/certificates/CertificateLanguagePicker';
import {
  Course,
  CoursePayload,
  LmsSection,
  CourseProgressSummary,
  AdminSection,
  AdminLesson,
  SectionPayload,
  LessonPayload,
  CertificateVerification,
  Exam,
  ExamSettingsPayload,
  ExamStatus,
  ExamStartResult,
  ExamSubmitResult,
  ExamAnswerLetter,
  SyllabusSection,
  MyCourseWithProgress,
  AssignmentSubmission,
  AdminAssignmentSubmission,
  AssignmentStatus,
  CourseLeaderboard,
  CourseDiscussionPost,
} from '../types/lms';

// --- Course CRUD (admin) / listing (public) ---

export async function getCourses(includeDrafts = false): Promise<Course[]> {
  const response = await apiClient.get<{ data: Course[] }>('/courses', { params: includeDrafts ? { includeDrafts: true } : undefined });
  return response.data.data;
}

export async function getCourse(courseId: string, learning = false): Promise<Course> {
  const response = await apiClient.get<{ data: Course }>(`/courses/${courseId}`, { params: learning ? { learning: true } : undefined });
  return response.data.data;
}

export async function createCourse(payload: CoursePayload): Promise<Course> {
  const response = await apiClient.post<{ data: Course }>('/courses', payload);
  return response.data.data;
}

export async function updateCourse(courseId: string, payload: Partial<CoursePayload>): Promise<Course> {
  const response = await apiClient.put<{ data: Course }>(`/courses/${courseId}`, payload);
  return response.data.data;
}

export async function deleteCourse(courseId: string, force = false): Promise<void> {
  await apiClient.delete(`/admin/courses/${courseId}`, { params: force ? { force: true } : undefined });
}

export async function uploadCourseThumbnail(courseId: string, file: File): Promise<Course> {
  const formData = new FormData();
  formData.append('thumbnail', file);
  const response = await apiClient.post<{ data: Course }>(`/courses/${courseId}/thumbnail`, formData);
  return response.data.data;
}

export async function uploadCourseCoverImage(courseId: string, file: File): Promise<Course> {
  const formData = new FormData();
  formData.append('coverImage', file);
  const response = await apiClient.post<{ data: Course }>(`/courses/${courseId}/cover-image`, formData);
  return response.data.data;
}

export async function uploadCourseMentorAvatar(courseId: string, file: File): Promise<Course> {
  const formData = new FormData();
  formData.append('mentorAvatar', file);
  const response = await apiClient.post<{ data: Course }>(`/courses/${courseId}/mentor-avatar`, formData);
  return response.data.data;
}

export async function getSyllabus(courseId: string): Promise<SyllabusSection[]> {
  const response = await apiClient.get<{ data: SyllabusSection[] }>(`/courses/${courseId}/syllabus`);
  return response.data.data;
}

// --- Student dashboard: enrolled courses with progress + certificate flag ---

export async function getMyCourses(): Promise<MyCourseWithProgress[]> {
  const response = await apiClient.get<{ data: MyCourseWithProgress[] }>('/courses/mine');
  return response.data.data;
}

// --- Student curriculum / progress / certificate (learn page) ---

export async function getCurriculum(courseId: string): Promise<LmsSection[]> {
  const response = await apiClient.get<{ data: LmsSection[] }>(`/courses/${courseId}/curriculum`);
  return response.data.data;
}

/**
 * The curriculum plus whether the learner has FULL access. Without it (not enrolled, no pass / trial) the server still answers with the
 * free lessons (the first 2 of the course) and sends the other lessons as locked shells (`locked: true`, no video / notes / tasks).
 */
export async function getCurriculumAccess(courseId: string): Promise<{ sections: LmsSection[]; fullAccess: boolean }> {
  const response = await apiClient.get<{ data: LmsSection[]; meta?: { fullAccess?: boolean } }>(`/courses/${courseId}/curriculum`);
  return { sections: response.data.data, fullAccess: response.data.meta?.fullAccess !== false };
}

export async function getProgressSummary(courseId: string): Promise<CourseProgressSummary> {
  const response = await apiClient.get<{ data: CourseProgressSummary }>(`/courses/${courseId}/progress`);
  return response.data.data;
}

export async function setLessonProgress(lessonId: string, completed: boolean): Promise<void> {
  await apiClient.post(`/courses/lessons/${lessonId}/progress`, { completed });
}

// `lang` is what the student chose in the confirm dialog (one of the 9 platform languages); the server prints exactly that.
// `nameEn` is the Latin spelling of the name confirmed for every version but the Georgian one.
export async function downloadCertificate(courseId: string, lang: CertificateLang = 'ka', nameEn?: string): Promise<Blob> {
  const response = await apiClient.get(`/courses/${courseId}/certificate`, { params: { lang, ...(lang !== 'ka' && nameEn ? { nameEn } : {}) }, responseType: 'blob' });
  return response.data;
}

// --- Admin curriculum editor ---

export async function getAdminCurriculum(courseId: string): Promise<AdminSection[]> {
  const response = await apiClient.get<{ data: AdminSection[] }>(`/courses/${courseId}/curriculum/admin`);
  return response.data.data;
}

export async function createSection(courseId: string, payload: SectionPayload): Promise<AdminSection> {
  const response = await apiClient.post<{ data: AdminSection }>(`/courses/${courseId}/sections`, payload);
  return response.data.data;
}

export async function updateSection(sectionId: string, payload: Partial<SectionPayload>): Promise<AdminSection> {
  const response = await apiClient.put<{ data: AdminSection }>(`/courses/sections/${sectionId}`, payload);
  return response.data.data;
}

export async function deleteSection(sectionId: string): Promise<void> {
  await apiClient.delete(`/courses/sections/${sectionId}`);
}

export async function createLesson(sectionId: string, payload: LessonPayload): Promise<AdminLesson> {
  const response = await apiClient.post<{ data: AdminLesson }>(`/courses/sections/${sectionId}/lessons`, payload);
  return response.data.data;
}

export async function updateLesson(lessonId: string, payload: Partial<LessonPayload>): Promise<AdminLesson> {
  const response = await apiClient.put<{ data: AdminLesson }>(`/courses/lessons/${lessonId}`, payload);
  return response.data.data;
}

export async function deleteLesson(lessonId: string): Promise<void> {
  await apiClient.delete(`/courses/lessons/${lessonId}`);
}

// --- AI translation ("✨ Auto-Translate to English via Gemini") ---
//
// All-optional in and out — see Backend's aiTranslateService.translateCourse.
// CourseForm calls this with {title, description}; SectionCard calls it with
// {sections: [{title, lessons}]} for just that one section. Both reuse the
// same endpoint since the response only ever contains the keys that were
// actually asked for.

export interface TranslateCourseLessonInput {
  title: string;
  assignmentPrompt?: string;
}

export interface TranslateCourseSectionInput {
  title: string;
  lessons?: TranslateCourseLessonInput[];
}

export interface TranslateCourseParams {
  title?: string;
  description?: string;
  sections?: TranslateCourseSectionInput[];
}

export interface TranslateCourseLessonResult {
  titleEn: string;
  assignmentPromptEn?: string;
}

export interface TranslateCourseSectionResult {
  titleEn: string;
  lessons?: TranslateCourseLessonResult[];
}

export interface TranslateCourseResult {
  titleEn?: string;
  descriptionEn?: string;
  sections?: TranslateCourseSectionResult[];
}

export async function translateCourse(params: TranslateCourseParams): Promise<TranslateCourseResult> {
  const response = await apiClient.post<{ data: TranslateCourseResult }>('/ai/translate-course', params);
  return response.data.data;
}

export async function uploadLessonVideo(
  lessonId: string,
  file: File,
  onProgress?: (percent: number) => void
): Promise<AdminLesson> {
  const formData = new FormData();
  formData.append('video', file);
  const response = await apiClient.post<{ data: AdminLesson }>(`/courses/lessons/${lessonId}/video`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    onUploadProgress: (evt) => {
      if (onProgress && evt.total) onProgress(Math.round((evt.loaded / evt.total) * 100));
    },
  });
  return response.data.data;
}

export interface AiVideoLessonJob { lessonId: string; language: string; status: 'running' | 'done' | 'failed'; done: number; total: number; error?: string }

/** Starts "AI video lesson": slides + voice-over + AIA quiz checkpoints from the lesson text (Backend generationAdmin.ts). */
export async function startAiVideoLesson(lessonId: string, language: string): Promise<AiVideoLessonJob> {
  const response = await apiClient.post<{ data: AiVideoLessonJob }>(`/courses/lessons/${lessonId}/ai-video-lesson`, { language });
  return response.data.data;
}

export async function getAiVideoLessonJob(lessonId: string): Promise<AiVideoLessonJob | null> {
  const response = await apiClient.get<{ data: AiVideoLessonJob | null }>(`/courses/lessons/${lessonId}/ai-video-lesson`);
  return response.data.data;
}

export async function regenerateLessonSubtitles(lessonId: string): Promise<AdminLesson> {
  const response = await apiClient.post<{ data: AdminLesson }>(`/courses/lessons/${lessonId}/subtitles/regenerate`);
  return response.data.data;
}

// --- AI Exam & Certification Gate ---

export async function getExamStatus(courseId: string): Promise<ExamStatus> {
  const response = await apiClient.get<{ data: ExamStatus }>(`/courses/${courseId}/exam/status`);
  return response.data.data;
}

export async function startExam(courseId: string, lang?: 'ka' | 'en'): Promise<ExamStartResult> {
  const response = await apiClient.post<{ data: ExamStartResult }>(`/courses/${courseId}/exam/start`, { lang });
  return response.data.data;
}

export async function submitExam(
  courseId: string,
  sessionToken: string,
  answers: Record<string, ExamAnswerLetter>
): Promise<ExamSubmitResult> {
  const response = await apiClient.post<{ data: ExamSubmitResult }>(`/courses/${courseId}/exam/submit`, {
    sessionToken,
    answers,
  });
  return response.data.data;
}

// --- Admin: exam settings ---

export async function getExamSettings(courseId: string): Promise<Exam | null> {
  const response = await apiClient.get<{ data: Exam | null }>(`/courses/${courseId}/exam`);
  return response.data.data;
}

export async function updateExamSettings(courseId: string, payload: ExamSettingsPayload): Promise<Exam> {
  const response = await apiClient.put<{ data: Exam }>(`/courses/${courseId}/exam`, payload);
  return response.data.data;
}

// --- Public certificate verification (no auth — the QR code target) ---

export async function verifyCertificate(code: string): Promise<CertificateVerification> {
  const response = await apiClient.get<{ data: CertificateVerification }>(`/courses/verify/${code}`);
  return response.data.data;
}

// --- Homework assignments ---

export interface SubmitAssignmentPayload {
  fileUrl?: string;
  linkUrl?: string;
  comment?: string;
}

export async function uploadSubmissionFile(lessonId: string, file: File): Promise<string> {
  const formData = new FormData();
  formData.append('file', file);
  const response = await apiClient.post<{ data: { url: string } }>(`/courses/lessons/${lessonId}/submissions/upload`, formData);
  return response.data.data.url;
}

export async function submitAssignment(lessonId: string, payload: SubmitAssignmentPayload): Promise<AssignmentSubmission> {
  const response = await apiClient.post<{ data: AssignmentSubmission }>(`/courses/lessons/${lessonId}/submissions`, payload);
  return response.data.data;
}

export async function getMySubmission(lessonId: string): Promise<AssignmentSubmission | null> {
  const response = await apiClient.get<{ data: AssignmentSubmission | null }>(`/courses/lessons/${lessonId}/submissions/mine`);
  return response.data.data;
}

export async function getAdminSubmissions(status?: AssignmentStatus): Promise<AdminAssignmentSubmission[]> {
  const response = await apiClient.get<{ data: AdminAssignmentSubmission[] }>('/courses/admin/submissions', {
    params: status ? { status } : undefined,
  });
  return response.data.data;
}

export async function gradeSubmission(id: string, status: 'APPROVED' | 'NEEDS_REVISION', feedback?: string): Promise<AssignmentSubmission> {
  const response = await apiClient.post<{ data: AssignmentSubmission }>(`/courses/admin/submissions/${id}/grade`, { status, feedback });
  return response.data.data;
}

// --- AI Course Tutor ---

export interface TutorChatTurn {
  role: 'USER' | 'ASSISTANT';
  content: string;
}

export async function askCourseTutor(
  params: {
    courseId: string;
    lessonId: string;
    userMessage: string;
    chatHistory: TutorChatTurn[];
  },
  _isRetry = false
): Promise<string> {
  try {
    // The tutor answers in the student's site language.
    const response = await apiClient.post<{ reply: string }>('/ai/course-tutor', { ...params, locale: currentSiteLocale() });
    return response.data.reply;
  } catch (err: any) {
    // 502 is specifically how routes/ai.ts's /course-tutor reports any
    // Gemini-side failure — including the "503 Service Unavailable / high
    // demand" overload this model returns fairly often in practice
    // (observed directly during backend testing). A single automatic retry
    // after a short delay smooths over exactly that transient case, without
    // ever retrying a real client error (400 validation, 403 not-enrolled,
    // 404 lesson) that a retry can't fix.
    if (err?.response?.status === 502 && !_isRetry) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      return askCourseTutor(params, true);
    }
    throw err;
  }
}

// --- Leaderboard (public, shown on /courses/[id]) ---

export async function getCourseLeaderboard(courseId: string): Promise<CourseLeaderboard> {
  const response = await apiClient.get<{ data: CourseLeaderboard }>(`/courses/${courseId}/leaderboard`);
  return response.data.data;
}

// --- Course discussion (enrolled-only, shown on /courses/[id]/learn) ---

export async function getCourseDiscussion(courseId: string): Promise<CourseDiscussionPost[]> {
  const response = await apiClient.get<{ data: CourseDiscussionPost[] }>(`/courses/${courseId}/discussion`);
  return response.data.data;
}

export async function createCourseDiscussionPost(
  courseId: string,
  payload: { content: string; parentId?: string }
): Promise<CourseDiscussionPost> {
  const response = await apiClient.post<{ data: CourseDiscussionPost }>(`/courses/${courseId}/discussion`, payload);
  return response.data.data;
}

export async function deleteCourseDiscussionPost(postId: string): Promise<void> {
  await apiClient.delete(`/courses/discussion/${postId}`);
}

export interface LessonSelfCheckData {
  quiz: Array<{ q: string; options: string[]; answer: number; whyKa: string; whyEn: string }>;
  taskKa: string;
  taskEn: string;
}
/** The quiz and open task of a curated lesson (null for lessons without one). */
export async function getLessonSelfCheck(lessonId: string): Promise<LessonSelfCheckData | null> {
  return (await apiClient.get<{ data: LessonSelfCheckData | null }>(`/courses/lessons/${lessonId}/self-check`)).data.data;
}

export type LessonContentFormat = 'video' | 'slides' | 'audioDrill' | 'practice' | 'quiz';
// The kinds of practical work behind the `practice` format.
export type PracticalType = 'roleplay' | 'writing' | 'caseStudy' | 'audioTask';

type GenerationStarted = { message: string; data: { queuedLessons: number; alreadyRunning: boolean; language: 'en' | 'ka' } };

export interface GenerationStatus {
  running: boolean;
  total: number;
  done: number;
  failed: { lessonId: string; title: string; format: LessonContentFormat; error: string }[];
}

// Queues a whole course (or one section); the work runs on the server and is read with getGenerationStatus.
export async function generateCourseVideos(
  courseId: string,
  overwriteExisting = false,
  language: 'en' | 'ka' = 'en',
  options: {
    sectionId?: string;
    lessonFormats?: Record<string, LessonContentFormat[]>;
    lessonAssignmentTypes?: Record<string, PracticalType[]>;
  } = {}
): Promise<GenerationStarted> {
  const response = await apiClient.post(`/courses/${courseId}/generate-videos`, { overwriteExisting, language, ...options });
  return response.data;
}

export async function getGenerationStatus(courseId: string): Promise<GenerationStatus> {
  const response = await apiClient.get<{ data: GenerationStatus }>(`/courses/${courseId}/generation-status`);
  return response.data.data;
}

export async function generateLessonVideo(
  lessonId: string,
  language: 'en' | 'ka' = 'en',
  formats?: LessonContentFormat[],
  assignmentTypes?: PracticalType[]
): Promise<GenerationStarted> {
  const response = await apiClient.post(`/courses/lessons/${lessonId}/generate-video`, {
    language,
    ...(formats && formats.length > 0 ? { formats } : {}),
    ...(assignmentTypes && assignmentTypes.length > 0 ? { assignmentTypes } : {}),
  });
  return response.data;
}

export interface RevoiceVideo { lessonId: string; title: string; language: string; video: { voice?: string; hasPlan: boolean; voices: string[] } }
export interface RevoiceStatus { videos: RevoiceVideo[]; running: { lessonId: string; language: string; voice: string; addVoice: boolean; done: number; total: number }[]; maxPerRequest: number }
export interface RevoiceResult { started: { lessonId: string; title: string; language: string; kind: 'addVoice' | 'rebuild' }[]; skipped: { lessonId: string; language: string; reason: string }[]; remaining: number; limit: number; voice: string }

/** Which AI video lessons of a course are in which voice, which have a stored plan, and what runs now (Backend generationAdmin.ts). */
export async function getRevoiceStatus(courseId: string): Promise<RevoiceStatus> {
  const response = await apiClient.get<{ data: RevoiceStatus }>(`/courses/${courseId}/ai-video-status`);
  return response.data.data;
}

/** Starts one small batch of re-voicing jobs (the server caps the batch and the queue); repeat while `remaining` > 0. */
export async function startRevoice(courseId: string, voice: string, languages?: string[]): Promise<RevoiceResult> {
  const response = await apiClient.post<{ data: RevoiceResult }>(`/courses/${courseId}/ai-video-revoice`, { voice, ...(languages ? { languages } : {}) });
  return response.data.data;
}

/** Re-voices one lesson's AI video(s) in `voice` (same caps as the course action; Backend generationAdmin.ts). */
export async function startLessonRevoice(lessonId: string, voice: string, language?: string): Promise<RevoiceResult> {
  const response = await apiClient.post<{ data: RevoiceResult }>(`/courses/lessons/${lessonId}/ai-video-revoice`, { voice, ...(language ? { languages: [language] } : {}) });
  return response.data.data;
}
