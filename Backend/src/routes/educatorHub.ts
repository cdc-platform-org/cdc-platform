/**
 * Express router mounted at `/api/educator-hub` (see server.ts).
 * Endpoints:
 *   GET /state
 *   POST /trial/start
 *   POST /generate-test
 *   POST /quizzes
 *   GET /quizzes/:quizId/submissions
 *   POST /generate-rubric
 *   POST /grade-homework
 *   POST /generate-differentiated-task
 *   POST /generate-lesson-plan
 *   POST /generate-bureaucracy-doc
 *   POST /generate-parent-letter
 */
import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, requireApproved, requireCurrentEducatorSession } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { multerErrorHandler } from '../middleware/productUploads';
import { EDUCATOR_VIP_PRICE_GEL } from '../services/educator/educatorVipService';
import { saveTeacherMaterialSafe } from '../services/educator/teacherMaterialService';
import { educatorLanguageSchema } from '../services/educator/educatorLanguage';
import { requireDigitalToolAccess, resolveDigitalToolAccess, lockedCode } from '../services/marketplace/digitalToolAccessService';
import { startAiToolTrial, AiToolTrialError } from '../services/marketplace/aiToolTrialService';
import { getEducatorUsage, hasReachedGenerationLimit, hasReachedGradingLimit, recordEducatorGeneration } from '../services/educator/educatorUsageService';
import {
  isAiAgentConfigured,
  generateTestAndAnswerKey,
  generateRubric,
  gradeHomework,
  generateDifferentiatedTask,
  generateLessonPlan,
  generateBureaucracyDoc,
  generateParentLetter,
  EducatorAiError,
} from '../services/educator/educatorHubAiService';
import { createTeacherQuiz, getQuizSubmissionsForTeacher, TeacherQuizError } from '../services/educator/teacherQuizService';

const router = Router();
router.use(authenticate, requireApproved);

// ---- Access gate — one decision for the whole tool (VIP, 30-day purchase,
// course, admin grant, legacy or unified 7-day trial; see
// digitalToolAccessService.ts). Generation/grading routes spend one trial
// generation; reads don't. /state and /trial/start stay open so a visitor
// without access can still see the paywall and start the trial. ----
const requireEducatorVipAccess = requireDigitalToolAccess('educator-hub');
const requireEducatorGeneration = requireDigitalToolAccess('educator-hub', { meter: 1 });

const generateRateLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 20, message: 'Too many generation requests. Please wait a few minutes.' });

// GET /state — VIP status, trial availability, and current usage, so the
// frontend can render the correct CTA (start trial / usage meter / upsell)
// before the teacher has generated anything this session. Same reasoning
// as englishTutor.ts's own GET /state.
router.get('/state', async (req: Request, res: Response) => {
  const user = await prisma.user.findUnique({
    where: { id: req.user!.id },
    select: { educatorVipActive: true, educatorVipPaidUntil: true },
  });
  if (!user) return res.status(404).json({ message: 'User not found.' });

  const access = await resolveDigitalToolAccess(req.user!.id, req.user!.email, 'educator-hub');
  const collegeAccess = access.source === 'COURSE';
  const hasAccess = access.allowed;
  const trialActive = access.source === 'TRIAL' || access.source === 'LEGACY_TRIAL';
  const usage = hasAccess ? await getEducatorUsage(req.user!.id) : null;

  res.json({
    data: {
      hasAccess,
      collegeAccess,
      isVipActive: user.educatorVipActive || (!!user.educatorVipPaidUntil && user.educatorVipPaidUntil.getTime() > Date.now()),
      // When the paid period ends (null for an admin grant or no purchase).
      educatorVipPaidUntil: user.educatorVipPaidUntil,
      priceGel: EDUCATOR_VIP_PRICE_GEL / 100,
      trialAvailable: access.trial.state === 'AVAILABLE',
      trialActive,
      educatorVipTrialEndDate: trialActive ? access.endsAt : null,
      trial: access.trial,
      lockedReason: hasAccess ? null : lockedCode(access),
      usage,
    },
  });
});

// Cardless 7-day trial — POST-only, one-time, capped in generations
// (config/aiToolTrials.ts). Same as POST /digital-tools/educator-hub/trial.
router.post('/trial/start', async (req: Request, res: Response) => {
  try {
    const trial = await startAiToolTrial(req.user!.id, 'educator-hub', { ip: req.ip });
    res.status(201).json({ data: { educatorVipTrialEndDate: trial.endsAt, trialDays: trial.days, trial } });
  } catch (err) {
    if (err instanceof AiToolTrialError) return res.status(400).json({ code: err.code, message: err.message });
    throw err;
  }
});

function handleAiError(err: unknown, res: Response) {
  if (err instanceof EducatorAiError) return res.status(err.status).json({ message: err.message });
  throw err;
}

// ---- Module 1: Smart Test & Answer Key Generator ----

// multipart/form-data (not JSON) since an optional source photo/PDF page can
// ride along — same shape as Module 3's homeworkUpload below, just a wider
// mimetype allowlist since Gemini's vision input natively reads PDF pages
// (including scanned ones) the same way it reads an image, no separate
// OCR/text-extraction step needed.
const testSourceUpload = multer({
  storage: multer.memoryStorage(),
  fileFilter: (req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
    if (allowed.includes(file.mimetype)) cb(null, true);
    else cb(new Error('Only JPG, PNG, WEBP images or PDF files are allowed.'));
  },
  limits: { fileSize: 15 * 1024 * 1024 }, // 15MB
});

function handleTestSourceUpload(req: Request, res: Response, next: NextFunction) {
  testSourceUpload.single('sourceFile')(req, res, (err: any) => multerErrorHandler(req, res, err, next));
}

const generateTestSchema = z.object({
  subject: z.string().min(1).max(200),
  grade: z.string().min(1).max(50),
  topic: z.string().min(1).max(500),
  // Sent as a JSON-encoded string since this is now a multipart form body,
  // not JSON — every field arrives as a string.
  questionTypes: z
    .string()
    .transform((raw, ctx) => {
      try {
        return JSON.parse(raw);
      } catch {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'questionTypes must be a JSON array.' });
        return z.NEVER;
      }
    })
    .pipe(z.array(z.enum(['MULTIPLE_CHOICE', 'OPEN', 'MATCHING'])).min(1)),
  difficulty: z.enum(['EASY', 'MEDIUM', 'HARD', 'MIXED']),
  questionCount: z.coerce.number().int().min(1).max(30),
  language: educatorLanguageSchema,
  sourceText: z.string().max(12000).optional(),
});

router.post(
  '/generate-test',
  generateRateLimit,
  requireCurrentEducatorSession,
  requireEducatorGeneration,
  handleTestSourceUpload,
  async (req: Request, res: Response) => {
    if (!isAiAgentConfigured()) return res.status(501).json({ message: 'AI generation is not configured yet.' });
    const parsed = generateTestSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });

    if (await hasReachedGenerationLimit(req.user!.id)) {
      return res.status(429).json({ code: 'QUOTA_EXCEEDED', message: 'ამ თვის გენერაციების ლიმიტი ამოწურულია.' });
    }

    try {
      const result = await generateTestAndAnswerKey({
        ...parsed.data,
        sourceFile: req.file ? { mimeType: req.file.mimetype, data: req.file.buffer.toString('base64') } : undefined,
      });
      await recordEducatorGeneration(req.user!.id, 'TEST_GENERATOR');
      const materialId = await saveTeacherMaterialSafe(req.user!.id, { type: 'TEST', title: `${parsed.data.subject} — ${parsed.data.topic}`, subject: parsed.data.subject, grade: parsed.data.grade, body: `${result.testSheet}\n\n---\n\n${result.answerKey}`, content: { input: parsed.data, output: result } });
      res.json({ data: result, materialId });
    } catch (err) {
      handleAiError(err, res);
    }
  }
);

// ---- Module 1b: Share a generated test as a no-login student quiz ----
// The public student-facing routes (fetch quiz / submit answers) live in
// routes/teacherQuiz.ts, mounted separately at /api/quiz — outside this
// router's router.use(authenticate, ...) above, since a student never logs
// in. These two stay here since creating/viewing results is a normal
// authenticated Educator Hub action, same gate as the other modules.

const createQuizSchema = z.object({
  title: z.string().min(1).max(200),
  language: z.enum(['ka', 'en']),
  questions: z
    .array(
      z.object({
        question: z.string().min(1),
        type: z.enum(['MULTIPLE_CHOICE', 'FREE_TEXT']),
        options: z.record(z.string(), z.string()).optional(),
        correctAnswer: z.string().min(1),
      })
    )
    .min(1),
});

router.post('/quizzes', requireCurrentEducatorSession, requireEducatorVipAccess, async (req: Request, res: Response) => {
  const parsed = createQuizSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });

  const quiz = await createTeacherQuiz({ teacherId: req.user!.id, ...parsed.data });
  res.json({ data: { id: quiz.id, shareToken: quiz.shareToken } });
});

router.get('/quizzes/:quizId/submissions', requireCurrentEducatorSession, requireEducatorVipAccess, async (req: Request, res: Response) => {
  try {
    const submissions = await getQuizSubmissionsForTeacher(req.user!.id, req.params.quizId);
    res.json({ data: submissions });
  } catch (err) {
    if (err instanceof TeacherQuizError) return res.status(err.status).json({ message: err.message });
    throw err;
  }
});

// ---- Module 2: Assessment Rubrics & Matrix Builder ----

const generateRubricSchema = z.object({
  subject: z.string().min(1).max(200),
  grade: z.string().min(1).max(50),
  assessmentType: z.enum(['FORMATIVE', 'SUMMATIVE', 'DIAGNOSTIC', 'PROJECT']),
  skillOrTopic: z.string().min(1).max(500),
  scoringScale: z.string().min(1).max(200),
  language: educatorLanguageSchema,
});

router.post('/generate-rubric', generateRateLimit, requireCurrentEducatorSession, requireEducatorGeneration, async (req: Request, res: Response) => {
  if (!isAiAgentConfigured()) return res.status(501).json({ message: 'AI generation is not configured yet.' });
  const parsed = generateRubricSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });

  if (await hasReachedGenerationLimit(req.user!.id)) {
    return res.status(429).json({ code: 'QUOTA_EXCEEDED', message: 'ამ თვის გენერაციების ლიმიტი ამოწურულია.' });
  }

  try {
    const result = await generateRubric(parsed.data);
    await recordEducatorGeneration(req.user!.id, 'RUBRIC');
    const materialId = await saveTeacherMaterialSafe(req.user!.id, { type: 'RUBRIC', title: `${parsed.data.subject} — ${parsed.data.skillOrTopic}`, subject: parsed.data.subject, grade: parsed.data.grade, body: result.rubric, content: { input: parsed.data, output: result } });
    res.json({ data: result, materialId });
  } catch (err) {
    handleAiError(err, res);
  }
});

// ---- Module 3: Automated Homework Grading & Feedback Writer ----

const homeworkUpload = multer({
  storage: multer.memoryStorage(),
  fileFilter: (req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    if (allowed.includes(file.mimetype)) cb(null, true);
    else cb(new Error('Only JPG, PNG, or WEBP images are allowed.'));
  },
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
});

function handleHomeworkUpload(req: Request, res: Response, next: NextFunction) {
  homeworkUpload.single('studentWork')(req, res, (err: any) => multerErrorHandler(req, res, err, next));
}

const gradeHomeworkSchema = z.object({
  assignmentPrompt: z.string().min(1).max(4000),
  studentWorkText: z.string().max(20000).optional(),
  gradingScale: z.string().min(1).max(100),
  language: educatorLanguageSchema,
});

router.post(
  '/grade-homework',
  generateRateLimit,
  requireCurrentEducatorSession,
  requireEducatorGeneration,
  handleHomeworkUpload,
  async (req: Request, res: Response) => {
    if (!isAiAgentConfigured()) return res.status(501).json({ message: 'AI generation is not configured yet.' });
    const parsed = gradeHomeworkSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
    if (!req.file && !parsed.data.studentWorkText) {
      return res.status(400).json({ message: 'Provide the student work as text or as an uploaded image.' });
    }

    if (await hasReachedGradingLimit(req.user!.id)) {
      return res.status(429).json({ code: 'QUOTA_EXCEEDED', message: 'ამ თვის გასწორებების ლიმიტი ამოწურულია.' });
    }

    try {
      const result = await gradeHomework({
        assignmentPrompt: parsed.data.assignmentPrompt,
        studentWorkText: parsed.data.studentWorkText,
        studentWorkImage: req.file ? { mimeType: req.file.mimetype, data: req.file.buffer.toString('base64') } : undefined,
        gradingScale: parsed.data.gradingScale,
        language: parsed.data.language,
      });
      await recordEducatorGeneration(req.user!.id, 'GRADING');
      const materialId = await saveTeacherMaterialSafe(req.user!.id, { type: 'GRADING', title: parsed.data.assignmentPrompt.slice(0, 120), subject: undefined, grade: undefined, body: `${result.score}\n\n${result.errorAnalysis}\n\n${result.feedback}`, content: { input: parsed.data, output: result } });
      res.json({ data: result, materialId });
    } catch (err) {
      handleAiError(err, res);
    }
  }
);

// ---- Module 4: Differentiated Assignments & SEN Adaptations ----

const generateDifferentiatedTaskSchema = z.object({
  subject: z.string().min(1).max(200),
  grade: z.string().min(1).max(50),
  topic: z.string().min(1).max(500),
  senAdaptations: z.boolean(),
  language: educatorLanguageSchema,
});

router.post('/generate-differentiated-task', generateRateLimit, requireCurrentEducatorSession, requireEducatorGeneration, async (req: Request, res: Response) => {
  if (!isAiAgentConfigured()) return res.status(501).json({ message: 'AI generation is not configured yet.' });
  const parsed = generateDifferentiatedTaskSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });

  if (await hasReachedGenerationLimit(req.user!.id)) {
    return res.status(429).json({ code: 'QUOTA_EXCEEDED', message: 'ამ თვის გენერაციების ლიმიტი ამოწურულია.' });
  }

  try {
    const result = await generateDifferentiatedTask(parsed.data);
    await recordEducatorGeneration(req.user!.id, 'SEN');
    const materialId = await saveTeacherMaterialSafe(req.user!.id, { type: 'SEN', title: `${parsed.data.subject} — ${parsed.data.topic}`, subject: parsed.data.subject, grade: parsed.data.grade, body: [result.basicLevel, result.standardLevel, result.advancedLevel, result.senAdaptations].filter(Boolean).join('\n\n---\n\n'), content: { input: parsed.data, output: result } });
    res.json({ data: result, materialId });
  } catch (err) {
    handleAiError(err, res);
  }
});

// ---- Module 5: ESG (National Curriculum) Lesson Planner ----

const generateLessonPlanSchema = z.object({
  subject: z.string().min(1).max(200),
  grade: z.string().min(1).max(50),
  topic: z.string().min(1).max(500),
  durationMinutes: z.coerce.number().int().min(5).max(180),
  lessonType: z.enum(['STANDARD', 'STEM', 'PROJECT_BASED']),
  language: educatorLanguageSchema,
});

router.post('/generate-lesson-plan', generateRateLimit, requireCurrentEducatorSession, requireEducatorGeneration, async (req: Request, res: Response) => {
  if (!isAiAgentConfigured()) return res.status(501).json({ message: 'AI generation is not configured yet.' });
  const parsed = generateLessonPlanSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });

  if (await hasReachedGenerationLimit(req.user!.id)) {
    return res.status(429).json({ code: 'QUOTA_EXCEEDED', message: 'ამ თვის გენერაციების ლიმიტი ამოწურულია.' });
  }

  try {
    const result = await generateLessonPlan(parsed.data);
    await recordEducatorGeneration(req.user!.id, 'LESSON_PLAN');
    const materialId = await saveTeacherMaterialSafe(req.user!.id, { type: 'LESSON_PLAN', title: `${parsed.data.subject} — ${parsed.data.topic}`, subject: parsed.data.subject, grade: parsed.data.grade, body: result.lessonPlan, content: { input: parsed.data, output: result } });
    res.json({ data: result, materialId });
  } catch (err) {
    handleAiError(err, res);
  }
});

// ---- Module 6: School Bureaucracy & Documentation ----

const generateBureaucracyDocSchema = z.object({
  documentType: z.enum(['ACTIVITY_REPORT', 'SELF_ASSESSMENT', 'CLUB_PLAN', 'PROJECT_APPLICATION']),
  subject: z.string().min(1).max(200),
  grade: z.string().min(1).max(50),
  keyPoints: z.string().min(1).max(4000),
  language: educatorLanguageSchema,
});

router.post('/generate-bureaucracy-doc', generateRateLimit, requireCurrentEducatorSession, requireEducatorGeneration, async (req: Request, res: Response) => {
  if (!isAiAgentConfigured()) return res.status(501).json({ message: 'AI generation is not configured yet.' });
  const parsed = generateBureaucracyDocSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });

  if (await hasReachedGenerationLimit(req.user!.id)) {
    return res.status(429).json({ code: 'QUOTA_EXCEEDED', message: 'ამ თვის გენერაციების ლიმიტი ამოწურულია.' });
  }

  try {
    const result = await generateBureaucracyDoc(parsed.data);
    await recordEducatorGeneration(req.user!.id, 'BUREAUCRACY');
    const materialId = await saveTeacherMaterialSafe(req.user!.id, { type: 'BUREAUCRACY', title: `${parsed.data.subject} — ${parsed.data.documentType}`, subject: parsed.data.subject, grade: parsed.data.grade, body: result.document, content: { input: parsed.data, output: result } });
    res.json({ data: result, materialId });
  } catch (err) {
    handleAiError(err, res);
  }
});

// ---- Module 7: Student Reports & Parent Letters ----

const generateParentLetterSchema = z.object({
  studentName: z.string().min(1).max(200),
  grade: z.string().min(1).max(50),
  letterPurpose: z.enum(['PRAISE', 'ACADEMIC_IMPROVEMENT', 'BEHAVIORAL_NOTE', 'ATTENDANCE']),
  teacherNotes: z.string().min(1).max(4000),
  language: educatorLanguageSchema,
});

router.post('/generate-parent-letter', generateRateLimit, requireCurrentEducatorSession, requireEducatorGeneration, async (req: Request, res: Response) => {
  if (!isAiAgentConfigured()) return res.status(501).json({ message: 'AI generation is not configured yet.' });
  const parsed = generateParentLetterSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });

  if (await hasReachedGenerationLimit(req.user!.id)) {
    return res.status(429).json({ code: 'QUOTA_EXCEEDED', message: 'ამ თვის გენერაციების ლიმიტი ამოწურულია.' });
  }

  try {
    const result = await generateParentLetter(parsed.data);
    await recordEducatorGeneration(req.user!.id, 'PARENT_REPORT');
    const materialId = await saveTeacherMaterialSafe(req.user!.id, { type: 'PARENT_LETTER', title: `${parsed.data.studentName} — ${parsed.data.letterPurpose}`, subject: undefined, grade: parsed.data.grade, body: result.letter, content: { input: parsed.data, output: result } });
    res.json({ data: result, materialId });
  } catch (err) {
    handleAiError(err, res);
  }
});

export default router;
