/**
 * Express router mounted at `/api/admin/office-tutor` (see server.ts). SUPER_ADMIN only.
 * Admin page: Frontend/pages/admin/office-tutor.tsx.
 *   GET    /status          settings + env gate + models + knowledge counts + last runs
 *   PUT    /settings        {enabled?, dailyFreeLimit?, kaModel?, mainDailyCap?}
 *   GET    /docs            knowledge-base pages (title, source URL, chunks)
 *   POST   /ingest          "Update now": starts a refresh in the background -> 202 {runId}; 409 if one runs
 *   GET    /questions       ?filter=attention|unanswered|down|up|all&app=&page=
 *   GET    /curated         POST /curated   PUT /curated/:id   DELETE /curated/:id
 *   GET    /lessons         extension lesson catalog (read-only)
 *   GET    /usage           ?days=30 -> per-day counts + estimated cost (GEL)
 * Turning the switch on does nothing while the env gate OFFICE_TUTOR_CHAT_ENABLED is off.
 */
import { partialUpdate } from '../../schemas/partialUpdate';
import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { authenticate, requireAdminRole } from '../../middleware/auth';
import { rateLimit } from '../../middleware/rateLimit';
import { logAdminAction } from '../../services/account/auditLogService';
import { isOfficeTutorEnvEnabled, officeTutorMainDeployment, officeTutorMiniDeployment } from '../../config/officeTutor';
import { isEmbeddingConfigured } from '../../services/courseMentorAgent/embeddings';
import { officeTutorCuratedSchema, officeTutorQuestionsQuerySchema, officeTutorSettingsPatchSchema } from '../../schemas/officeTutorSchemas';
import { getOfficeTutorSettings, updateOfficeTutorSettings } from '../../services/officeTutor/settings';
import { knowledgeCounts } from '../../services/officeTutor/retrieval';
import { IngestBusyError, listIngestRuns, runIngest, startIngestRun } from '../../services/officeTutor/ingest';
import { listDocs, listQuestions, usageByDay } from '../../services/officeTutor/adminStats';
import { createCurated, deleteCurated, listCurated, updateCurated } from '../../services/officeTutor/curated';
import { OFFICE_TUTOR_LESSONS } from '../../services/officeTutor/lessons';
import { resetOfficeTutorState } from '../../services/officeTutor/officeTutorChatService';

const router = Router();
router.use(authenticate, requireAdminRole('SUPER_ADMIN'));

const TARGET = 'OfficeTutor';
const ingestLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 3, message: 'Please wait before the next update.', keyGenerator: (req) => req.user?.id ?? 'admin' });

router.get('/status', async (_req: Request, res: Response) => {
  const [settings, counts, runs] = await Promise.all([getOfficeTutorSettings(), knowledgeCounts(), listIngestRuns(5)]);
  res.json({
    data: {
      settings,
      envEnabled: isOfficeTutorEnvEnabled(),
      live: isOfficeTutorEnvEnabled() && settings.enabled,
      models: { mini: officeTutorMiniDeployment(), main: officeTutorMainDeployment() || null },
      embeddingsConfigured: isEmbeddingConfigured(),
      knowledge: counts,
      runs,
    },
  });
});

router.put('/settings', async (req: Request, res: Response) => {
  const parsed = officeTutorSettingsPatchSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  const settings = await updateOfficeTutorSettings(parsed.data, req.user!.email ?? null);
  await logAdminAction({ action: 'office-tutor.settings', targetType: TARGET, targetId: 'default', performedById: req.user!.id, metadata: parsed.data });
  res.json({ data: settings });
});

router.get('/docs', async (_req: Request, res: Response) => {
  res.json({ data: await listDocs() });
});

router.post('/ingest', ingestLimit, async (req: Request, res: Response) => {
  let runId: string;
  try {
    runId = await startIngestRun('admin');
  } catch (err) {
    if (err instanceof IngestBusyError) return res.status(409).json({ message: err.message });
    throw err;
  }
  await logAdminAction({ action: 'office-tutor.ingest', targetType: TARGET, targetId: runId, performedById: req.user!.id });
  // ~340 pages take a minute or two: run in the background, the page polls /status.
  runIngest(runId).catch((err) => console.error('[office-tutor] ingest failed', err));
  res.status(202).json({ data: { runId } });
});

router.get('/questions', async (req: Request, res: Response) => {
  const parsed = officeTutorQuestionsQuerySchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  res.json({ data: await listQuestions(parsed.data.filter, parsed.data.app, parsed.data.page) });
});

router.get('/curated', async (_req: Request, res: Response) => {
  res.json({ data: await listCurated() });
});

router.post('/curated', async (req: Request, res: Response) => {
  const parsed = officeTutorCuratedSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  const row = await createCurated(parsed.data, req.user!.id);
  resetOfficeTutorState(); // a cached model answer must not shadow the new curated one
  await logAdminAction({ action: 'office-tutor.curated.create', targetType: TARGET, targetId: row.id, performedById: req.user!.id });
  res.status(201).json({ data: row });
});

const idParam = z.string().uuid();

router.put('/curated/:id', async (req: Request, res: Response) => {
  const id = idParam.safeParse(req.params.id);
  const parsed = partialUpdate(officeTutorCuratedSchema).safeParse(req.body);
  if (!id.success || !parsed.success) return res.status(400).json({ errors: parsed.success ? [] : parsed.error.issues });
  const row = await updateCurated(id.data, parsed.data);
  if (!row) return res.status(404).json({ message: 'Not found.' });
  resetOfficeTutorState();
  await logAdminAction({ action: 'office-tutor.curated.update', targetType: TARGET, targetId: row.id, performedById: req.user!.id });
  res.json({ data: row });
});

router.delete('/curated/:id', async (req: Request, res: Response) => {
  const id = idParam.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ message: 'Bad id.' });
  const ok = await deleteCurated(id.data);
  if (!ok) return res.status(404).json({ message: 'Not found.' });
  await logAdminAction({ action: 'office-tutor.curated.delete', targetType: TARGET, targetId: id.data, performedById: req.user!.id });
  res.json({ data: { ok: true } });
});

router.get('/lessons', (_req: Request, res: Response) => {
  res.json({ data: OFFICE_TUTOR_LESSONS });
});

router.get('/usage', async (req: Request, res: Response) => {
  const days = Math.min(90, Math.max(1, Number(req.query.days) || 30));
  res.json({ data: await usageByDay(days) });
});

export default router;
