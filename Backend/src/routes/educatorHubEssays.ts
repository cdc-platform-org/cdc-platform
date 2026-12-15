/**
 * Express router mounted at `/api/educator-hub/essays` (see server.ts):
 * country-aware essay / writing assignments for the Educator Hub.
 * Endpoints:
 *   GET  /profiles   — curriculum profiles (grade bands, scale, genres, rubric defaults)
 *   POST /generate   — student task sheet + teacher guide + rubric (1 trial generation)
 *   POST /grade      — grade one student's work against the rubric (text or photo)
 * Logic: services/educator/essayAssignmentService.ts; data: config/curriculumProfiles.
 */
import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { authenticate, requireApproved } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { multerErrorHandler } from '../middleware/productUploads';
import { requireDigitalToolAccess } from '../services/marketplace/digitalToolAccessService';
import { CURRICULUM_PROFILES, getCurriculumProfile } from '../config/curriculumProfiles';
import { isAiAgentConfigured, EducatorAiError } from '../services/educator/educatorHubAiService';
import { ESSAY_TYPES, generateEssayAssignment, gradeEssay } from '../services/educator/essayAssignmentService';
import { educatorLanguageSchema } from '../services/educator/educatorLanguage';
import { hasReachedGenerationLimit, hasReachedGradingLimit, recordEducatorGeneration } from '../services/educator/educatorUsageService';
import { saveTeacherMaterialSafe } from '../services/educator/teacherMaterialService';

const router = Router();
router.use(authenticate, requireApproved);

const generateRateLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 20, message: 'Too many generation requests. Please wait a few minutes.' });
const requireGeneration = requireDigitalToolAccess('educator-hub', { meter: 1, credits: 'educator.essay-generate' });
const requireGrading = requireDigitalToolAccess('educator-hub', { meter: 1, credits: 'educator.essay-grade' });

router.get('/profiles', (_req: Request, res: Response) => {
  res.json({ data: CURRICULUM_PROFILES });
});

const workSchema = z.object({ title: z.string().trim().min(1).max(200), author: z.string().trim().max(120).optional() });
const criterionSchema = z.object({ label: z.string().trim().min(1).max(120), points: z.number().int().min(1).max(100), descriptor: z.string().trim().max(500).optional() });

// Works required per type: CHOICE 2–5, COMPARATIVE exactly 2, others 0–1 (topic then required).
const generateSchema = z.object({
  profileId: z.string().min(2).max(4),
  gradeBandId: z.string().min(1).max(40),
  grade: z.string().trim().min(1).max(20),
  subject: z.string().trim().min(1).max(120),
  type: z.enum(ESSAY_TYPES),
  works: z.array(workSchema).max(5).default([]),
  topic: z.string().trim().max(1000).optional(),
  wordMin: z.number().int().min(30).max(5000),
  wordMax: z.number().int().min(30).max(6000),
  criteria: z.array(criterionSchema).min(1).max(8),
  teacherNotes: z.string().trim().max(2000).optional(),
  language: educatorLanguageSchema,
}).superRefine((value, ctx) => {
  if (value.wordMax < value.wordMin) ctx.addIssue({ code: 'custom', path: ['wordMax'], message: 'WORD_RANGE' });
  if (value.type === 'CHOICE' && (value.works.length < 2 || value.works.length > 5)) ctx.addIssue({ code: 'custom', path: ['works'], message: 'CHOICE_NEEDS_2_TO_5' });
  if (value.type === 'COMPARATIVE' && value.works.length !== 2) ctx.addIssue({ code: 'custom', path: ['works'], message: 'COMPARATIVE_NEEDS_2' });
  if (['SINGLE', 'ARGUMENTATIVE'].includes(value.type) && !value.topic) ctx.addIssue({ code: 'custom', path: ['topic'], message: 'TOPIC_REQUIRED' });
  if (value.type === 'TEXT_ANALYSIS' && !value.topic && value.works.length === 0) ctx.addIssue({ code: 'custom', path: ['works'], message: 'WORK_OR_TOPIC_REQUIRED' });
});

function handleAiError(err: unknown, res: Response) {
  if (err instanceof EducatorAiError) return res.status(err.status).json({ message: err.message });
  throw err;
}

// Validation runs before the trial meter, so a bad form never spends a trial generation.
function validate(schema: z.ZodTypeAny) {
  return (req: Request, res: Response, next: NextFunction) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ code: 'VALIDATION', errors: parsed.error.issues });
    res.locals.body = parsed.data;
    next();
  };
}

router.post('/generate', generateRateLimit, validate(generateSchema), requireGeneration, async (_req: Request, res: Response) => {
  if (!isAiAgentConfigured()) return res.status(501).json({ message: 'AI generation is not configured yet.' });
  const body = res.locals.body as z.infer<typeof generateSchema>;
  const profile = getCurriculumProfile(body.profileId);
  const band = profile?.gradeBands.find(b => b.id === body.gradeBandId);
  if (!profile || !band) return res.status(400).json({ code: 'UNKNOWN_PROFILE', message: 'Unknown curriculum profile or grade band.' });
  if (await hasReachedGenerationLimit(res.req.user!.id)) return res.status(429).json({ code: 'QUOTA_EXCEEDED', message: 'Monthly generation limit reached.' });
  try {
    const result = await generateEssayAssignment({ ...body, profile, gradeBandLabel: band.label });
    await recordEducatorGeneration(res.req.user!.id, 'ESSAY_ASSIGNMENT');
    const rubricMd = result.rubric.map(r => `### ${r.label} (${r.maxPoints})\n${r.levels.map(l => `- **${l.points}** — ${l.descriptor}`).join('\n')}`).join('\n\n');
    const materialId = await saveTeacherMaterialSafe(res.req.user!.id, { type: 'ESSAY', title: result.title, subject: body.subject, grade: body.grade, body: `${result.studentSheet}\n\n---\n\n${result.teacherGuide}\n\n---\n\n${rubricMd}`, content: { input: body, output: result } });
    res.json({ data: result, materialId });
  } catch (err) {
    handleAiError(err, res);
  }
});

const photoUpload = multer({
  storage: multer.memoryStorage(),
  fileFilter: (_req, file, cb) => {
    if (['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) cb(null, true);
    else cb(new Error('Only JPG, PNG, or WEBP images are allowed.'));
  },
  limits: { fileSize: 10 * 1024 * 1024 },
});

// The grade form is multipart (optional photo), so the JSON part arrives as one field.
const gradeSchema = z.object({
  profileId: z.string().min(2).max(4),
  language: educatorLanguageSchema,
  type: z.enum(ESSAY_TYPES),
  title: z.string().trim().min(1).max(300),
  task: z.string().trim().min(1).max(12000),
  works: z.array(workSchema).max(5).default([]),
  wordMin: z.number().int().min(0).max(5000),
  wordMax: z.number().int().min(1).max(6000),
  rubric: z.array(z.object({ label: z.string().trim().min(1).max(120), maxPoints: z.number().min(1).max(100), descriptor: z.string().max(500).optional() })).min(1).max(8),
  studentText: z.string().max(20000).optional(),
});

function parseGradePayload(req: Request, res: Response, next: NextFunction) {
  photoUpload.single('studentWork')(req, res, (err: unknown) => multerErrorHandler(req, res, err, () => {
    let payload: unknown;
    try { payload = JSON.parse(String(req.body?.payload ?? '')); } catch { return res.status(400).json({ code: 'VALIDATION', message: 'Invalid payload.' }); }
    const parsed = gradeSchema.safeParse(payload);
    if (!parsed.success) return res.status(400).json({ code: 'VALIDATION', errors: parsed.error.issues });
    if (!req.file && !parsed.data.studentText?.trim()) return res.status(400).json({ code: 'NO_WORK', message: 'Provide the student work as text or as a photo.' });
    res.locals.body = parsed.data;
    next();
  }));
}

router.post('/grade', generateRateLimit, parseGradePayload, requireGrading, async (req: Request, res: Response) => {
  if (!isAiAgentConfigured()) return res.status(501).json({ message: 'AI generation is not configured yet.' });
  const body = res.locals.body as z.infer<typeof gradeSchema>;
  const profile = getCurriculumProfile(body.profileId);
  if (!profile) return res.status(400).json({ code: 'UNKNOWN_PROFILE', message: 'Unknown curriculum profile.' });
  if (await hasReachedGradingLimit(req.user!.id)) return res.status(429).json({ code: 'QUOTA_EXCEEDED', message: 'Monthly grading limit reached.' });
  try {
    const result = await gradeEssay({
      ...body, profile,
      studentImage: req.file ? { mimeType: req.file.mimetype, data: req.file.buffer.toString('base64') } : undefined,
    });
    await recordEducatorGeneration(req.user!.id, 'GRADING');
    const gradeMd = [`**${result.mark}** (${result.totalPoints} / ${result.maxPoints})`, ...result.criteria.map(c => `- **${c.label}** ${c.points} / ${c.maxPoints}: ${c.comment}`), result.strengths, result.improvements, result.feedbackToStudent].join('\n\n');
    const materialId = await saveTeacherMaterialSafe(req.user!.id, { type: 'ESSAY_GRADE', title: `${body.title} — ${result.mark}`, body: gradeMd, content: { input: { ...body, studentText: body.studentText?.slice(0, 20000) }, output: result } });
    res.json({ data: result, materialId });
  } catch (err) {
    handleAiError(err, res);
  }
});

export default router;
