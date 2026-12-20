/**
 * Express router mounted at `/api/course-mentor/learn` (see server.ts) — the
 * student side of the AI Course Mentor (stage 2). Logic lives in
 * services/courseMentorAgent/ (enrollmentService, lessonRunner, taskService).
 * Endpoints:
 *   POST /join                                   { code }
 *   GET  /courses
 *   GET  /courses/:courseId
 *   POST /courses/:courseId/lessons/:lessonId/start   { locale }
 *   GET  /sessions/:sessionId
 *   POST /sessions/:sessionId/messages           { text }
 *   POST /sessions/:sessionId/tasks              { homework?, difficulty? }
 *   POST /sessions/:sessionId/theory
 *   POST /sessions/:sessionId/remedial           { topic }
 *   POST /sessions/:sessionId/finish
 *   POST /tasks/:taskId/submit                   multipart: answer?, file?
 *   GET  /tasks/:taskId/attempts                 my earlier answers to one task (before vs after)
 *   GET  /courses/:courseId/mastery              my reinforcement queue + before/after progress (reinforcementService.ts)
 *   POST /courses/:courseId/mastery/:masteryId/practice   micro-review + fresh questions on one weak topic (also after the lesson)
 *   GET  /pass                                  my mentor passes + prices (checkout: routes/payments/mentorPassCheckout.ts)
 * Learning needs a seat (services/courseMentorAgent/seats/seatAccess.ts): the teacher's school / pilot access, or the student's own
 * BASIC / MENTOR pass; without one the AI endpoints answer 402 PASS_REQUIRED.
 */
import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { authenticate, requireApproved } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import {
  CourseMentorError,
  joinCourseByCode,
  listMyCourses,
  getMyCourse,
  startLessonSession,
  getLessonSession,
  sendStudentMessage,
  finishLessonSession,
  generateTasks,
  submitTask,
  getLessonTheory,
  generateRemedial,
  practiceWeakTopic,
  getMyMastery,
  listMyTaskAttempts,
  getDrill,
  answerDrill,
  explainDifferently,
  getDrillReadiness,
  drillAnswerSchema,
  getFinalExam,
  startFinalExam,
  getExamAttempt,
  getExamGuard,
  recordExamGuardEvent,
  submitFinalExam,
  examGuardEventSchema,
  examSubmitSchema,
} from '../services/courseMentorAgent';
import { SUBMISSION_EXTENSIONS } from '../services/courseMentorAgent/submissionContent';
import { activeMentorPasses } from '../services/courseMentorAgent/seats/passService';
import { MENTOR_PASS_DAYS, MENTOR_PASS_PRICE_MINOR, MENTOR_TIER_LIMITS } from '../config/courseMentorPricing';

const router = Router();
router.use(authenticate, requireApproved);

// Short-window guard on top of the daily caps in usageLimits.ts.
// Keyed by user, not IP: a whole class shares one school/NAT IP, and an
// IP-keyed 12/min budget throttled every student together (and 10 joins per
// 10 min per IP stopped the 11th student from joining at all).
const byUser = (req: Request) => `u:${req.user!.id}`;
const chatRateLimit = rateLimit({ windowMs: 60 * 1000, max: 12, keyGenerator: byUser, message: 'Too many messages. Please slow down a little.' });
// The drill is database-only (no model), but a script must not hammer it: ~1 answer every 2 seconds is plenty for a person.
const drillRateLimit = rateLimit({ windowMs: 60 * 1000, max: 40, keyGenerator: byUser, message: 'Too many answers. Please slow down a little.' });
// Final exam: starting / sending a sheet is rare (own limiter, not shared with joining); guard reports come in bursts.
const examRateLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 12, keyGenerator: byUser, message: 'Too many attempts. Please wait a few minutes.' });
const examEventRateLimit = rateLimit({ windowMs: 60 * 1000, max: 60, keyGenerator: byUser, message: 'Too many reports.' });
const joinRateLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 10, keyGenerator: byUser, message: 'Too many attempts. Please wait a few minutes.' });
// Code guessing across many accounts from one IP stays bounded.
const joinIpRateLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 200, message: 'Too many attempts. Please wait a few minutes.' });

// Accepted by file extension (browsers send unreliable mimetypes for code and
// Office files); what is actually readable is decided in submissionContent.ts.
const SUBMISSION_MAX_BYTES = 20 * 1024 * 1024;
const submissionUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: SUBMISSION_MAX_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    file.originalname = Buffer.from(file.originalname, 'latin1').toString('utf8');
    const name = file.originalname.toLowerCase();
    const ext = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : '';
    const ok = SUBMISSION_EXTENSIONS.includes(ext) || /^(image\/(png|jpe?g|webp)|application\/pdf|application\/zip|text\/.+)$/.test(file.mimetype);
    if (ok) cb(null, true);
    else cb(new Error('Accepted files (max 20 MB): PDF, Word (DOCX/DOC), PowerPoint (PPTX), Excel (XLSX), OpenDocument (ODT/ODP/ODS), EPUB, RTF, text and code files, ZIP, and images (PNG, JPG, WEBP).'));
  },
});

const handle =
  (fn: (req: Request, res: Response) => Promise<unknown>) =>
  async (req: Request, res: Response, _next: NextFunction) => {
    try {
      await fn(req, res);
    } catch (err) {
      // `details` first, so it can never overwrite code / message (NOT_ENROLLED carries the catalog courseId to enroll in).
      if (err instanceof CourseMentorError) return res.status(err.status).json({ ...err.details, code: err.code, message: err.message });
      if (err && typeof err === 'object' && 'issues' in err) return res.status(400).json({ code: 'VALIDATION_ERROR', message: 'Invalid input.' });
      console.error('[courseMentorLearn route]', err);
      return res.status(500).json({ message: 'The mentor is temporarily unavailable. Please try again.' });
    }
  };

const localeOf = (req: Request, bodyLocale?: unknown) =>
  typeof bodyLocale === 'string' ? bodyLocale : (req.headers['accept-language'] ?? 'ka').toString().slice(0, 2);

router.post('/join', joinIpRateLimit, joinRateLimit, handle(async (req, res) => {
  const { code } = z.object({ code: z.string().trim().min(4).max(20) }).parse(req.body);
  res.json(await joinCourseByCode(req.user!.id, code));
}));

router.get('/pass', handle(async (req, res) => {
  const passes = await activeMentorPasses(req.user!.id);
  res.json({
    passes: passes.map((p) => ({ tier: p.tier, expiresAt: p.expiresAt.toISOString() })),
    prices: MENTOR_PASS_PRICE_MINOR,
    days: MENTOR_PASS_DAYS,
    basic: { chatPerDay: MENTOR_TIER_LIMITS.BASIC.daily.messages, aiGradesPerMonth: MENTOR_TIER_LIMITS.BASIC.aiGradesPerMonth },
  });
}));

router.get('/courses', handle(async (req, res) => {
  res.json({ courses: await listMyCourses(req.user!.id) });
}));

router.get('/courses/:courseId', handle(async (req, res) => {
  res.json({ course: await getMyCourse(req.user!.id, req.params.courseId) });
}));

router.post('/courses/:courseId/lessons/:lessonId/start', chatRateLimit, handle(async (req, res) => {
  const session = await startLessonSession(req.user!.id, req.params.courseId, req.params.lessonId, localeOf(req, req.body?.locale));
  res.json({ session });
}));

router.get('/sessions/:sessionId', handle(async (req, res) => {
  res.json({ session: await getLessonSession(req.user!.id, req.params.sessionId) });
}));

router.post('/sessions/:sessionId/messages', chatRateLimit, handle(async (req, res) => {
  const { text } = z.object({ text: z.string().min(1).max(6000) }).parse(req.body);
  res.json(await sendStudentMessage(req.user!.id, req.params.sessionId, text));
}));

router.post('/sessions/:sessionId/tasks', chatRateLimit, handle(async (req, res) => {
  const opts = z.object({ homework: z.boolean().default(false), difficulty: z.enum(['easy', 'medium', 'hard']).optional(), test: z.boolean().optional() }).parse(req.body ?? {});
  res.json({ tasks: await generateTasks(req.user!.id, req.params.sessionId, opts) });
}));

// Long-form theory page of the lesson (generated once per language, then cached for every student).
router.post('/sessions/:sessionId/theory', chatRateLimit, handle(async (req, res) => {
  res.json(await getLessonTheory(req.user!.id, req.params.sessionId));
}));

// Adaptive weak-spot practice: re-explanation + fresh questions on a topic the student is still weak on.
router.post('/sessions/:sessionId/remedial', chatRateLimit, handle(async (req, res) => {
  const { topic } = z.object({ topic: z.string().trim().min(1).max(200) }).parse(req.body);
  res.json(await generateRemedial(req.user!.id, req.params.sessionId, topic));
}));

// Weak-points & mastery loop: the queue + progress of one course, and practice on one weak topic from the queue (by its row id,
// never by a topic string from the browser).
router.get('/courses/:courseId/mastery', handle(async (req, res) => {
  res.json(await getMyMastery(req.user!.id, req.params.courseId));
}));

router.post('/courses/:courseId/mastery/:masteryId/practice', chatRateLimit, handle(async (req, res) => {
  res.json(await practiceWeakTopic(req.user!.id, req.params.courseId, req.params.masteryId));
}));

// Mastery Drill (MENTOR_DRILL_ENABLED): stored questions on the weak topics, graded by code; answers in DISPLAY indexes,
// mapped back on the server. "Explain differently" is the only model call (after 3 misses in a row, cached).
router.get('/courses/:courseId/drill', drillRateLimit, handle(async (req, res) => {
  res.json(await getDrill(req.user!.id, req.params.courseId));
}));

router.post('/courses/:courseId/drill/answer', drillRateLimit, handle(async (req, res) => {
  res.json(await answerDrill(req.user!.id, req.params.courseId, drillAnswerSchema.parse(req.body)));
}));

router.post('/courses/:courseId/drill/explain', chatRateLimit, handle(async (req, res) => {
  const { itemId } = z.object({ itemId: z.string().min(1).max(64) }).parse(req.body);
  res.json(await explainDifferently(req.user!.id, req.params.courseId, itemId));
}));

// The "repeat your weak topics" gate in front of the final exam.
router.get('/courses/:courseId/drill/readiness', handle(async (req, res) => {
  res.json(await getDrillReadiness(req.user!.id, req.params.courseId));
}));

// Group final exam (same switch): questions from the lesson banks, graded by code, under the Focus Guard of the attempt.
router.get('/courses/:courseId/final-exam', drillRateLimit, handle(async (req, res) => {
  res.json(await getFinalExam(req.user!.id, req.params.courseId));
}));

router.post('/courses/:courseId/final-exam/start', examRateLimit, handle(async (req, res) => {
  res.json(await startFinalExam(req.user!.id, req.params.courseId));
}));

router.get('/final-exam/:attemptId', handle(async (req, res) => {
  res.json(await getExamAttempt(req.user!.id, req.params.attemptId));
}));

// Focus Guard of one attempt: the same { data: view } shape as /api/course-proctoring, so the browser hook is shared.
router.get('/final-exam/:attemptId/guard', handle(async (req, res) => {
  res.json({ data: await getExamGuard(req.user!.id, req.params.attemptId) });
}));

router.post('/final-exam/:attemptId/events', examEventRateLimit, handle(async (req, res) => {
  const { eventType } = examGuardEventSchema.parse(req.body);
  res.json({ data: await recordExamGuardEvent(req.user!.id, req.params.attemptId, eventType) });
}));

router.post('/final-exam/:attemptId/submit', examRateLimit, handle(async (req, res) => {
  res.json(await submitFinalExam(req.user!.id, req.params.attemptId, examSubmitSchema.parse(req.body)));
}));

router.get('/tasks/:taskId/attempts', handle(async (req, res) => {
  res.json({ attempts: await listMyTaskAttempts(req.user!.id, req.params.taskId) });
}));

router.post('/sessions/:sessionId/finish', handle(async (req, res) => {
  res.json({ session: await finishLessonSession(req.user!.id, req.params.sessionId) });
}));

router.post('/tasks/:taskId/submit', chatRateLimit, handle(async (req, res) => {
  await new Promise<void>((resolve, reject) => submissionUpload.single('file')(req, res, (err?: unknown) => (err ? reject(err) : resolve()))).catch((err) => {
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
      throw new CourseMentorError(413, 'The file is larger than 20 MB. Compress it, split it, or upload only the files that matter.', 'FILE_TOO_LARGE');
    }
    throw new CourseMentorError(400, err instanceof Error ? err.message : 'Upload failed.', 'UPLOAD_ERROR');
  });
  const answer = typeof req.body?.answer === 'string' ? req.body.answer : undefined;
  res.json({ task: await submitTask(req.user!.id, req.params.taskId, { answer, file: req.file ?? undefined }) });
}));

export default router;
