/**
 * Express router mounted at `/api/course-mentor` (see server.ts) — AI Course
 * Mentor Agent, teacher side (stage 1). Logic lives in services/courseMentorAgent/.
 * Endpoints:
 *   GET    /courses
 *   POST   /courses
 *   GET    /courses/:courseId
 *   PUT    /courses/:courseId
 *   DELETE /courses/:courseId
 *   POST   /courses/:courseId/documents          (multipart "file")
 *   POST   /courses/:courseId/links              { url } (web page, Google Docs/Drive, YouTube)
 *   POST   /courses/:courseId/texts              { title, text } (pasted material)
 *   DELETE /courses/:courseId/documents/:documentId
 *   POST   /courses/:courseId/plan               (start / re-run the planner)
 *   POST   /courses/:courseId/approve
 *   PATCH  /courses/:courseId/lessons/:lessonId
 *   GET    /courses/:courseId/students                  (teacher report: class overview)
 *   GET    /courses/:courseId/students/:enrollmentId    (one student: lessons, answers, scores)
 *   GET    /courses/:courseId/analytics                 (completion, quiz scores, wrong answers, top struggling topics)
 *   POST   /courses/:courseId/analytics/summary           (AI written summary of the whole class; rate limited)
 *   POST   /courses/:courseId/students/:enrollmentId/summary (AI written summary of one student; rate limited)
 *   POST   /courses/:courseId/improvements/run             (the agent drafts lesson improvements from the analytics; rate limited)
 *   GET    /courses/:courseId/improvements?status=PROPOSED  (proposals with a Before / After)
 *   POST   /courses/:courseId/improvements/:proposalId/apply | /reject   (only the teacher's click changes a lesson)
 *   POST   /courses/:courseId/unlock                    { scope: group|student, enrollmentId?, mode: next|all|reset }
 *   PUT    /courses/:courseId/open-ahead                { days: 0-7 } (lessons open this many days before their date)
 *   GET    /courses/:courseId/tasks/:taskId/attachment  (signed link to a student's file)
 *   GET    /quota                                       (free plan usage: courses, OCR pages, planner runs)
 * Access: any approved account. A teacher without the 'course-mentor' tool (admin / AccessGrant: a school or a pilot) is on the free
 * plan (seats/teacherQuota.ts limits planning and OCR); their students buy their own passes (seats/seatAccess.ts).
 */
import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, requireApproved } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { assertCanCreateCourse, claimPlanRun, enforceCourseLimit, getTeacherQuota, releasePlanRun } from '../services/courseMentorAgent/seats/teacherQuota';
import { isAiAgentConfigured } from '../services/ai/aiAgentService';
import { courseInputSchema, lessonEditSchema } from '../schemas/courseMentorSchemas';
import {
  CourseMentorError,
  createCourse,
  listTeacherCourses,
  getTeacherCourse,
  updateCourse,
  deleteCourse,
  assertTeacherOwnsCourse,
  deleteDocument,
  updateLesson,
  approvePlan,
  ingestDocument,
  ingestUrl,
  ingestText,
  startCoursePlanning,
  SUPPORTED_UPLOAD_EXTENSIONS,
  MAX_UPLOAD_BYTES,
  listCourseStudents,
  getStudentReport,
  getTaskAttachmentDownload,
  getCourseAnalytics,
  getClassSummary,
  getStudentSummary,
  runImprovementAnalysis,
  listImprovements,
  applyImprovement,
  rejectImprovement,
  unlockLessons,
  setOpenAheadDays,
  listLessonBank,
  setBankItemStatus,
  listFinalExamResults,
} from '../services/courseMentorAgent';

const router = Router();
router.use(authenticate, requireApproved);

const MAX_DOCUMENTS_PER_COURSE = 20;
const planRateLimit = rateLimit({ windowMs: 60 * 60 * 1000, max: 6, message: 'Too many planning runs. Please wait a while.' });
const summaryRateLimit = rateLimit({ windowMs: 60 * 60 * 1000, max: 30, message: 'Too many summaries. Please wait a while.' });
const improvementRateLimit = rateLimit({ windowMs: 60 * 60 * 1000, max: 6, message: 'Too many analyses. Please wait a while.' });
const uploadRateLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 30, message: 'Too many uploads. Please wait a few minutes.' });

const documentUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    // Browsers send non-ASCII filenames as latin1-decoded UTF-8 bytes.
    file.originalname = Buffer.from(file.originalname, 'latin1').toString('utf8');
    const ext = file.originalname.split('.').pop()?.toLowerCase() ?? '';
    if (SUPPORTED_UPLOAD_EXTENSIONS.includes(ext)) cb(null, true);
    else cb(new Error(`Supported files: ${SUPPORTED_UPLOAD_EXTENSIONS.join(', ')}.`));
  },
});

// Wraps async handlers: CourseMentorError -> its status + safe message,
// zod errors -> 400, everything else -> 500 without internals.
const handle =
  (fn: (req: Request, res: Response) => Promise<unknown>) =>
  async (req: Request, res: Response, _next: NextFunction) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (err instanceof CourseMentorError) return res.status(err.status).json({ code: err.code, message: err.message });
      if (err && typeof err === 'object' && 'issues' in err) {
        return res.status(400).json({ code: 'VALIDATION_ERROR', message: 'Invalid input.', issues: (err as { issues: unknown }).issues });
      }
      console.error('[courseMentor route]', err);
      return res.status(500).json({ message: 'Something went wrong. Please try again.' });
    }
  };

router.get('/quota', handle(async (req, res) => {
  res.json({ quota: await getTeacherQuota(req.user!.id) });
}));

router.get('/courses', handle(async (req, res) => {
  res.json({ courses: await listTeacherCourses(req.user!.id) });
}));

router.post('/courses', handle(async (req, res) => {
  const input = courseInputSchema.parse(req.body);
  await assertCanCreateCourse(req.user!.id);
  const course = await createCourse(req.user!.id, input);
  await enforceCourseLimit(req.user!.id, course.id); // parallel creates: the extra course is removed again
  res.status(201).json({ course: { id: course.id } });
}));

router.get('/courses/:courseId', handle(async (req, res) => {
  res.json({ course: await getTeacherCourse(req.user!.id, req.params.courseId) });
}));

router.put('/courses/:courseId', handle(async (req, res) => {
  const input = courseInputSchema.parse(req.body);
  await updateCourse(req.user!.id, req.params.courseId, input);
  res.json({ ok: true });
}));

router.delete('/courses/:courseId', handle(async (req, res) => {
  await deleteCourse(req.user!.id, req.params.courseId);
  res.json({ ok: true });
}));

router.post(
  '/courses/:courseId/documents',
  uploadRateLimit,
  // Ownership is checked BEFORE multer reads a 40 MB body into memory.
  handle(async (req, res) => {
    const course = await assertTeacherOwnsCourse(req.user!.id, req.params.courseId);
    if (course.status === 'PLANNING') throw new CourseMentorError(409, 'Wait until the plan is generated.', 'ALREADY_PLANNING');
    await new Promise<void>((resolve, reject) =>
      documentUpload.single('file')(req, res, (err?: unknown) => (err ? reject(err) : resolve()))
    ).catch((err) => {
      throw new CourseMentorError(400, err instanceof Error ? err.message : 'Upload failed.', 'UPLOAD_ERROR');
    });
    if (!req.file) throw new CourseMentorError(400, 'Choose a file to upload.', 'NO_FILE');
    const count = await prisma.mentorSourceDocument.count({ where: { courseId: course.id } });
    if (count >= MAX_DOCUMENTS_PER_COURSE) throw new CourseMentorError(400, `A course can have at most ${MAX_DOCUMENTS_PER_COURSE} documents.`, 'TOO_MANY_DOCUMENTS');
    const doc = await ingestDocument(course.id, req.file);
    res.status(202).json({ document: doc });
  })
);

router.post('/courses/:courseId/links', uploadRateLimit, handle(async (req, res) => {
  const { url, locale } = z.object({ url: z.string().trim().url().max(2000), locale: z.string().max(5).optional() }).parse(req.body);
  const course = await assertTeacherOwnsCourse(req.user!.id, req.params.courseId);
  if (course.status === 'PLANNING') throw new CourseMentorError(409, 'Wait until the plan is generated.', 'ALREADY_PLANNING');
  const count = await prisma.mentorSourceDocument.count({ where: { courseId: course.id } });
  if (count >= MAX_DOCUMENTS_PER_COURSE) throw new CourseMentorError(400, `A course can have at most ${MAX_DOCUMENTS_PER_COURSE} documents.`, 'TOO_MANY_DOCUMENTS');
  res.status(202).json({ document: await ingestUrl(course.id, url, locale ?? course.teachingLocale) });
}));

router.post('/courses/:courseId/texts', uploadRateLimit, handle(async (req, res) => {
  const { title, text } = z.object({ title: z.string().trim().min(1).max(250), text: z.string().trim().min(20).max(2_000_000) }).parse(req.body);
  const course = await assertTeacherOwnsCourse(req.user!.id, req.params.courseId);
  if (course.status === 'PLANNING') throw new CourseMentorError(409, 'Wait until the plan is generated.', 'ALREADY_PLANNING');
  const count = await prisma.mentorSourceDocument.count({ where: { courseId: course.id } });
  if (count >= MAX_DOCUMENTS_PER_COURSE) throw new CourseMentorError(400, `A course can have at most ${MAX_DOCUMENTS_PER_COURSE} documents.`, 'TOO_MANY_DOCUMENTS');
  res.status(202).json({ document: await ingestText(course.id, title, text) });
}));

router.delete('/courses/:courseId/documents/:documentId', handle(async (req, res) => {
  await deleteDocument(req.user!.id, req.params.courseId, req.params.documentId);
  res.json({ ok: true });
}));

router.post('/courses/:courseId/plan', planRateLimit, handle(async (req, res) => {
  if (!isAiAgentConfigured()) throw new CourseMentorError(503, 'AI is not configured on this server.', 'AI_NOT_CONFIGURED');
  await assertTeacherOwnsCourse(req.user!.id, req.params.courseId);
  const counted = await claimPlanRun(req.user!.id);
  try {
    await startCoursePlanning(req.params.courseId);
  } catch (err) {
    if (counted) await releasePlanRun(req.user!.id); // refused before any AI call (documents processing, already planning...)
    throw err;
  }
  res.status(202).json({ ok: true });
}));

router.post('/courses/:courseId/approve', handle(async (req, res) => {
  await approvePlan(req.user!.id, req.params.courseId);
  res.json({ ok: true });
}));

router.patch('/courses/:courseId/lessons/:lessonId', handle(async (req, res) => {
  const edit = lessonEditSchema.parse(req.body);
  res.json({ lesson: await updateLesson(req.user!.id, req.params.courseId, req.params.lessonId, edit) });
}));

// Mastery Drill bank of a lesson (every question with its key), and hiding / restoring one question.
router.get('/courses/:courseId/lessons/:lessonId/question-bank', handle(async (req, res) => {
  res.json(await listLessonBank(req.user!.id, req.params.courseId, req.params.lessonId));
}));

// Group final exam: every attempt with its score and Focus Guard flags (the teacher reviews flagged ones).
router.get('/courses/:courseId/final-exam/results', handle(async (req, res) => {
  res.json(await listFinalExamResults(req.user!.id, req.params.courseId));
}));

router.patch('/courses/:courseId/question-bank/:itemId', handle(async (req, res) => {
  const { status } = z.object({ status: z.enum(['ACTIVE', 'RETIRED']) }).parse(req.body);
  res.json(await setBankItemStatus(req.user!.id, req.params.courseId, req.params.itemId, status));
}));

router.get('/courses/:courseId/students', handle(async (req, res) => {
  res.json(await listCourseStudents(req.user!.id, req.params.courseId));
}));

router.get('/courses/:courseId/students/:enrollmentId', handle(async (req, res) => {
  res.json({ report: await getStudentReport(req.user!.id, req.params.courseId, req.params.enrollmentId) });
}));

router.get('/courses/:courseId/analytics', handle(async (req, res) => {
  res.json(await getCourseAnalytics(req.user!.id, req.params.courseId));
}));

router.post('/courses/:courseId/analytics/summary', summaryRateLimit, handle(async (req, res) => {
  res.json({ summary: await getClassSummary(req.user!.id, req.params.courseId) });
}));

router.post('/courses/:courseId/students/:enrollmentId/summary', summaryRateLimit, handle(async (req, res) => {
  res.json({ summary: await getStudentSummary(req.user!.id, req.params.courseId, req.params.enrollmentId) });
}));

router.post('/courses/:courseId/improvements/run', improvementRateLimit, handle(async (req, res) => {
  res.json(await runImprovementAnalysis(req.user!.id, req.params.courseId));
}));

router.get('/courses/:courseId/improvements', handle(async (req, res) => {
  const { status } = z.object({ status: z.enum(['PROPOSED', 'APPLIED', 'REJECTED', 'STALE']).default('PROPOSED') }).parse(req.query);
  res.json({ proposals: await listImprovements(req.user!.id, req.params.courseId, status) });
}));

router.post('/courses/:courseId/improvements/:proposalId/apply', handle(async (req, res) => {
  res.json(await applyImprovement(req.user!.id, req.params.courseId, req.params.proposalId));
}));

router.post('/courses/:courseId/improvements/:proposalId/reject', handle(async (req, res) => {
  res.json(await rejectImprovement(req.user!.id, req.params.courseId, req.params.proposalId));
}));

// Lift the daily calendar lock for the whole group or one student (next lesson / all lessons), or put it back.
router.post('/courses/:courseId/unlock', handle(async (req, res) => {
  const input = z.object({ scope: z.enum(['group', 'student']), enrollmentId: z.string().uuid().optional(), mode: z.enum(['next', 'all', 'reset']) }).parse(req.body);
  res.json(await unlockLessons(req.user!.id, req.params.courseId, input));
}));

// Automatic early opening for the whole group: every lesson opens `days` days before its date.
router.put('/courses/:courseId/open-ahead', handle(async (req, res) => {
  const { days } = z.object({ days: z.number().int().min(0).max(7) }).parse(req.body);
  res.json(await setOpenAheadDays(req.user!.id, req.params.courseId, days));
}));

router.get('/courses/:courseId/tasks/:taskId/attachment', handle(async (req, res) => {
  res.json({ url: await getTaskAttachmentDownload(req.user!.id, req.params.courseId, req.params.taskId) });
}));

export default router;
