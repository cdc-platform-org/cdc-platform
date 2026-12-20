/**
 * AI Course Mentor Agent — public entry point.
 *
 * Folder map (open in VS Code):
 *   README.md              what the agent does, stages, configuration
 *   types.ts               shared types + zod schemas for every model output
 *   calendar.ts            class days and lesson allocation (pure date math)
 *   legacyGeorgianFont.ts  AcadNusx -> Unicode repair for old Georgian PDFs
 *   textProcessing.ts      cleanup, heading detection, chunks, outline
 *   embeddings.ts          Azure OpenAI embeddings (optional)
 *   retrieval.ts           semantic + keyword search over a course's documents
 *   documentIngestion.ts   upload -> parsed chunks (background job)
 *   curriculumPlanner.ts   documents + brief -> modules and dated lessons
 *   courseService.ts       teacher CRUD with ownership checks
 *   mentorModels.ts        gpt-4o-mini vs gpt-4o routing, escalation rules (cost control)
 *   usageLimits.ts         per-student daily caps behind the seat price
 *   enrollmentService.ts   students join by class code, progress overview
 *   lessonRunner.ts        one lesson: opening, chat turns, end-of-lesson evaluation
 *   taskService.ts         practice tasks, 10-question tests, homework; grading
 *   lessonTheory.ts        long-form theory page per lesson (cached)
 *   topicMastery.ts        weak-spot counters per student and topic
 *   remedialService.ts     adaptive follow-up practice on a weak topic (in the lesson or from the queue)
 *   attemptHistory.ts      append-only answer history: every attempt kept (before vs after)
 *   reinforcementService.ts weak-topic queue + before/after progress (student course page + teacher student report)
 *   drillEngine.ts         Mastery Drill: next question, grading, Leitner boxes, exam gate (pure code, no model)
 *   drillBank*.ts          the shared question bank of a lesson: written once, checked by code; drillTeacher.ts = list / hide
 *   drillService.ts        the learner's drill: question, answer, "explain it differently" (cached), readiness
 *   finalExam*.ts          group final exam from the banks, graded by code, under the Focus Guard (per-attempt log)
 *   lessonAccess.ts        calendar lock + teacher unlock (group / one student)
 *   teacherAnalytics.ts    teacher dashboard: completion, quiz scores, wrong answers, top struggling topics
 *   sources/               every file format, links (web, Google, YouTube), OCR
 *   prompts/               all prompt text, separate from control flow
 * HTTP layer: routes/courseMentor.ts (mounted at /api/course-mentor).
 */
export * from './types';
export { listCourseStudents, getStudentReport, getTaskAttachmentDownload } from './teacherReports';
export { listClassDays, allocateLessonsToModules } from './calendar';
export { ingestDocument, ingestUrl, ingestText, SUPPORTED_UPLOAD_EXTENSIONS, MAX_UPLOAD_BYTES } from './documentIngestion';
export { startCoursePlanning } from './curriculumPlanner';
export { searchCourseChunks } from './retrieval';
export { isEmbeddingConfigured } from './embeddings';
export {
  createCourse,
  listTeacherCourses,
  getTeacherCourse,
  updateCourse,
  deleteCourse,
  assertTeacherOwnsCourse,
  deleteDocument,
  updateLesson,
  approvePlan,
} from './courseService';
export type { CourseInput, LessonEdit } from './courseService';
export { joinCourseByCode, listMyCourses, getMyCourse } from './enrollmentService';
export { startLessonSession, getLessonSession, sendStudentMessage, finishLessonSession } from './lessonRunner';
export { generateTasks, submitTask } from './taskService';
export { getLessonTheory } from './lessonTheory';
export { generateRemedial, practiceWeakTopic } from './remedialService';
export { getMyMastery } from './reinforcementService';
export { getDrill, answerDrill, explainDifferently, getDrillReadiness, drillAnswerSchema } from './drillService';
export {
  getFinalExam,
  startFinalExam,
  getExamAttempt,
  getExamGuard,
  recordExamGuardEvent,
  submitFinalExam,
  examGuardEventSchema,
  examSubmitSchema,
  listFinalExamResults,
} from './finalExamService';
export { listLessonBank, setBankItemStatus } from './drillTeacher';
export { listMyTaskAttempts } from './attemptHistory';
export { getCourseAnalytics } from './teacherAnalytics';
export { getClassSummary, getStudentSummary } from './analyticsSummary';
export { runImprovementAnalysis, listImprovements, applyImprovement, rejectImprovement } from './improvementAgent';
export { unlockLessons, setOpenAheadDays } from './lessonAccess';
export type { UnlockInput } from './lessonAccess';
