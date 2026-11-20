/**
 * Express router mounted at `/api/educator-hub/tools` (see server.ts):
 * complex task, year / thematic plan, worksheet, eschool journal comments.
 * Each generation spends one trial generation (cap 15) and is saved to the
 * teacher's "My materials" (returned as materialId).
 * Logic: services/educator/educatorToolsService.ts.
 */
import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { authenticate, requireApproved } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { requireDigitalToolAccess } from '../services/marketplace/digitalToolAccessService';
import { getCurriculumProfile, defaultProfileForLocale } from '../config/curriculumProfiles';
import { isAiAgentConfigured, EducatorAiError } from '../services/educator/educatorHubAiService';
import { educatorLanguageSchema } from '../services/educator/educatorLanguage';
import { hasReachedGenerationLimit, recordEducatorGeneration } from '../services/educator/educatorUsageService';
import { saveTeacherMaterialSafe } from '../services/educator/teacherMaterialService';
import { complexTaskLabels, yearPlanLabels } from '../services/educator/educatorToolLabels';
import {
  generateComplexTask, generateYearPlan, generateWorksheet, generateJournalComments, WORKSHEET_EXERCISES,
} from '../services/educator/educatorToolsService';

const router = Router();
router.use(authenticate, requireApproved);
const generateRateLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 20, message: 'Too many generation requests. Please wait a few minutes.' });
const meter = requireDigitalToolAccess('educator-hub', { meter: 1 });

// Validate before the trial meter so a bad form never spends a generation.
function validate(schema: z.ZodTypeAny) {
  return (req: Request, res: Response, next: NextFunction) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ code: 'VALIDATION', errors: parsed.error.errors });
    res.locals.body = parsed.data;
    next();
  };
}

const base = {
  profileId: z.string().min(2).max(4).optional(),
  language: educatorLanguageSchema,
};
const profileFor = (body: { profileId?: string; language: string }) => (body.profileId && getCurriculumProfile(body.profileId)) || defaultProfileForLocale(body.language);

async function run(req: Request, res: Response, type: 'COMPLEX_TASK' | 'YEAR_PLAN' | 'WORKSHEET' | 'JOURNAL_COMMENT', work: () => Promise<{ data: unknown; material: { title: string; subject?: string; grade?: string; body: string } }>) {
  if (!isAiAgentConfigured()) return res.status(501).json({ message: 'AI generation is not configured yet.' });
  if (await hasReachedGenerationLimit(req.user!.id)) return res.status(429).json({ code: 'QUOTA_EXCEEDED', message: 'Monthly generation limit reached.' });
  try {
    const { data, material } = await work();
    await recordEducatorGeneration(req.user!.id, type);
    const materialId = await saveTeacherMaterialSafe(req.user!.id, { type, ...material, content: { input: res.locals.body, output: data } });
    res.json({ data, materialId });
  } catch (err) {
    if (err instanceof EducatorAiError) return res.status(err.status).json({ message: err.message });
    throw err;
  }
}

const complexSchema = z.object({
  ...base,
  subject: z.string().trim().min(1).max(120), grade: z.string().trim().min(1).max(20), topic: z.string().trim().min(2).max(300),
  issues: z.string().trim().max(1000).optional(), outcomes: z.string().trim().max(1500).optional(), product: z.string().trim().max(300).optional(),
  days: z.number().int().min(1).max(30).optional(),
});
router.post('/complex-task', generateRateLimit, validate(complexSchema), meter, async (req, res) => {
  const body = res.locals.body as z.infer<typeof complexSchema>;
  await run(req, res, 'COMPLEX_TASK', async () => {
    const data = await generateComplexTask({ ...body, profile: profileFor(body), labels: complexTaskLabels(body.language) });
    return { data, material: { title: data.title, subject: body.subject, grade: body.grade, body: data.markdown } };
  });
});

const yearSchema = z.object({
  ...base,
  subject: z.string().trim().min(1).max(120), grade: z.string().trim().min(1).max(20),
  weeks: z.number().int().min(4).max(45), hoursPerWeek: z.number().int().min(1).max(12), notes: z.string().trim().max(2000).optional(),
});
router.post('/year-plan', generateRateLimit, validate(yearSchema), meter, async (req, res) => {
  const body = res.locals.body as z.infer<typeof yearSchema>;
  await run(req, res, 'YEAR_PLAN', async () => {
    const data = await generateYearPlan({ ...body, profile: profileFor(body), labels: yearPlanLabels(body.language) });
    return { data, material: { title: data.title, subject: body.subject, grade: body.grade, body: data.markdown } };
  });
});

const worksheetSchema = z.object({
  ...base,
  subject: z.string().trim().min(1).max(120), grade: z.string().trim().min(1).max(20), topic: z.string().trim().min(2).max(300),
  exerciseTypes: z.array(z.enum(WORKSHEET_EXERCISES)).min(1).max(WORKSHEET_EXERCISES.length),
  count: z.number().int().min(3).max(30), difficulty: z.enum(['EASY', 'MEDIUM', 'HARD', 'MIXED']), sourceText: z.string().max(8000).optional(),
});
router.post('/worksheet', generateRateLimit, validate(worksheetSchema), meter, async (req, res) => {
  const body = res.locals.body as z.infer<typeof worksheetSchema>;
  await run(req, res, 'WORKSHEET', async () => {
    const data = await generateWorksheet({ ...body, profile: profileFor(body) });
    // The answer key goes on its own printed page (see the Frontend print CSS).
    return { data, material: { title: data.title, subject: body.subject, grade: body.grade, body: `${data.studentSheet}\n\n---\n\n${data.answerKey}` } };
  });
});

const journalSchema = z.object({
  ...base,
  subject: z.string().trim().max(120).optional(), assignment: z.string().trim().max(500).optional(),
  tone: z.enum(['WARM', 'NEUTRAL', 'FORMAL']).default('WARM'),
  students: z.array(z.object({ name: z.string().trim().min(1).max(80), score: z.string().trim().max(20).optional(), note: z.string().trim().max(300).optional() })).min(1).max(40),
});
router.post('/journal-comments', generateRateLimit, validate(journalSchema), meter, async (req, res) => {
  const body = res.locals.body as z.infer<typeof journalSchema>;
  await run(req, res, 'JOURNAL_COMMENT', async () => {
    const comments = await generateJournalComments({ ...body, profile: profileFor(body) });
    const title = [body.subject, body.assignment].filter(Boolean).join(' — ') || comments.map(c => c.name).slice(0, 3).join(', ');
    return { data: { comments }, material: { title, subject: body.subject, body: comments.map(c => `**${c.name}**: ${c.comment}`).join('\n\n') } };
  });
});

export default router;
