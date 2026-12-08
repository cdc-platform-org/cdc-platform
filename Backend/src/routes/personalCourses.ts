/**
 * Express router mounted at `/api/personal-courses` (see server.ts): "Lego Aia" - the learner's own AI-built courses with a
 * priority (FOCUS_NOW / ACTIVE / BACKLOG), the lessons of those courses and the in-lesson personal mentor.
 * Own account only: the user id always comes from the token, every query is scoped to it, and someone else's course or lesson
 * answers 404 exactly like a missing one. Access to AI follows the learner's trial / pass (services/personalCourses/plan.ts).
 *   GET   /                          the board: courses grouped by priority, the plan, today's next step, an activation suggestion
 *   POST  /advice                    Aia's priority advice for a screening (deterministic, no AI cost)
 *   POST  /                          build a course from the screening (one metered AI call); 402 PLAN_REQUIRED without trial / pass
 *   GET   /:id                       one course with its modules and lessons (the syllabus)
 *   PATCH /:id/priority              { priority, swap? } move between Focus now / Active / Backlog
 *   POST  /:id/modules               { topic } add ONE new module (2-5 lessons, one metered AI call) at the end of this course; progress is kept
 *   POST  /:id/archive               soft delete
 *   GET   /lessons/:lessonId         the lesson (content null until opened) + its mentor chat
 *   POST  /lessons/:lessonId/open    generate the lesson content (one metered AI call, once)
 *   POST  /lessons/:lessonId/quiz    { answers } graded on the server
 *   POST  /lessons/:lessonId/open-answer  { index, answer } an open question checked against the stored sample (no AI)
 *   PATCH /lessons/:lessonId/complete  { completed }
 *   POST  /lessons/:lessonId/mentor  { message } one turn with the personal mentor
 *   POST  /lessons/:lessonId/code-submission  { html, css, js } hand in the Code Studio work (max 150 KB; drafts stay in the browser)
 * Thin: validation here, rules in services/personalCourses/.
 */
import { Router, Request, Response, NextFunction } from 'express';
import { authenticate, requireNotBannedOrDeleted } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { CourseMentorError } from '../services/courseMentorAgent/types';
import { PersonalCourseError, addModule, adviseNewCourse, archiveCourse, checkOpenAnswer, createCourse, getBoard, getCourseDetail, getLesson, openLesson, sendMentorMessage, setLessonCompleted, setPriority, submitCode, submitQuiz } from '../services/personalCourses';
import { addModuleSchema, codeSubmissionSchema, completeSchema, createCourseSchema, idSchema, mentorMessageSchema, openAnswerSchema, prioritySchema, quizSubmitSchema, screeningSchema } from '../schemas/personalCourseSchemas';

const router = Router();
router.use(authenticate, requireNotBannedOrDeleted);

const byUser = (req: Request): string => req.user?.id ?? req.ip ?? 'unknown';
const limit = (max: number, message: string) => rateLimit({ windowMs: 10 * 60 * 1000, max, message, keyGenerator: byUser });
const generalLimit = limit(240, 'Too many requests. Please wait a few minutes.');
const buildLimit = limit(10, 'Too many new courses. Please wait a few minutes.');
const openLimit = limit(40, 'Too many lessons opened. Please wait a few minutes.');
const chatLimit = limit(60, 'Too many messages. Please wait a few minutes.');
const submitLimit = limit(30, 'Too many submissions. Please wait a few minutes.');

// Typed errors become their HTTP answer (the daily / monthly AI limits come as CourseMentorError 429); provider errors become a generic 502; everything else goes to the error middleware.
const handle = (fn: (req: Request, res: Response) => Promise<void>) => async (req: Request, res: Response, next: NextFunction) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (err instanceof PersonalCourseError) {
      res.status(err.status).json({ message: err.message, code: err.code, ...(err.details ?? {}) });
      return;
    }
    if (err instanceof CourseMentorError) {
      res.status(err.status).json({ message: err.message, code: err.code });
      return;
    }
    // An error that carries an HTTP status and is none of ours comes from the AI provider (the SDK's own error, e.g. a content-filter
    // refusal): its text names provider internals and must not reach the browser. Logged without the learner's text.
    if (typeof (err as { status?: unknown })?.status === 'number') {
      console.error('[personalCourses] AI provider error, status', (err as { status: number }).status);
      res.status(502).json({ message: 'The AI service could not answer right now. Please try again.', code: 'AI_UNAVAILABLE' });
      return;
    }
    next(err);
  }
};

// An id that is not even a uuid cannot belong to anyone: the same 404 as an unknown or foreign one.
const idParam = (req: Request, name: string): string => {
  const parsed = idSchema.safeParse(req.params[name]);
  if (!parsed.success) throw new PersonalCourseError(404, 'Not found.', 'NOT_FOUND');
  return parsed.data;
};

router.get('/', generalLimit, handle(async (req, res) => {
  res.json({ data: await getBoard(req.user!.id) });
}));

router.post('/advice', generalLimit, handle(async (req, res) => {
  const parsed = screeningSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ errors: parsed.error.issues }); return; }
  res.json({ data: await adviseNewCourse(req.user!.id, parsed.data) });
}));

router.post('/', generalLimit, buildLimit, handle(async (req, res) => {
  const parsed = createCourseSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ errors: parsed.error.issues }); return; }
  res.status(201).json({ data: await createCourse(req.user!.id, parsed.data) });
}));

router.get('/lessons/:lessonId', generalLimit, handle(async (req, res) => {
  res.json({ data: await getLesson(req.user!.id, idParam(req, 'lessonId')) });
}));

router.post('/lessons/:lessonId/open', generalLimit, openLimit, handle(async (req, res) => {
  res.json({ data: await openLesson(req.user!.id, idParam(req, 'lessonId')) });
}));

router.post('/lessons/:lessonId/quiz', generalLimit, handle(async (req, res) => {
  const lessonId = idParam(req, 'lessonId');
  const parsed = quizSubmitSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ errors: parsed.error.issues }); return; }
  res.json({ data: await submitQuiz(req.user!.id, lessonId, parsed.data.answers) });
}));

router.post('/lessons/:lessonId/open-answer', generalLimit, handle(async (req, res) => {
  const lessonId = idParam(req, 'lessonId');
  const parsed = openAnswerSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ errors: parsed.error.issues }); return; }
  res.json({ data: await checkOpenAnswer(req.user!.id, lessonId, parsed.data.index, parsed.data.answer) });
}));

router.patch('/lessons/:lessonId/complete', generalLimit, handle(async (req, res) => {
  const lessonId = idParam(req, 'lessonId');
  const parsed = completeSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ errors: parsed.error.issues }); return; }
  res.json({ data: await setLessonCompleted(req.user!.id, lessonId, parsed.data.completed) });
}));

router.post('/lessons/:lessonId/mentor', generalLimit, chatLimit, handle(async (req, res) => {
  const lessonId = idParam(req, 'lessonId');
  const parsed = mentorMessageSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ errors: parsed.error.issues }); return; }
  res.json({ data: await sendMentorMessage(req.user!.id, lessonId, parsed.data.message) });
}));

router.post('/lessons/:lessonId/code-submission', generalLimit, submitLimit, handle(async (req, res) => {
  const lessonId = idParam(req, 'lessonId');
  const parsed = codeSubmissionSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ code: 'BAD_CODE', errors: parsed.error.issues }); return; }
  res.json({ data: await submitCode(req.user!.id, lessonId, parsed.data) });
}));

router.get('/:id', generalLimit, handle(async (req, res) => {
  res.json({ data: await getCourseDetail(req.user!.id, idParam(req, 'id')) });
}));

router.patch('/:id/priority', generalLimit, handle(async (req, res) => {
  const courseId = idParam(req, 'id');
  const parsed = prioritySchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ errors: parsed.error.issues }); return; }
  res.json({ data: await setPriority(req.user!.id, courseId, parsed.data.priority, parsed.data.swap) });
}));

router.post('/:id/modules', generalLimit, buildLimit, handle(async (req, res) => {
  const courseId = idParam(req, 'id');
  const parsed = addModuleSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ errors: parsed.error.issues }); return; }
  res.status(201).json({ data: await addModule(req.user!.id, courseId, parsed.data.topic) });
}));

router.post('/:id/archive', generalLimit, handle(async (req, res) => {
  res.json({ data: await archiveCourse(req.user!.id, idParam(req, 'id')) });
}));

export default router;
