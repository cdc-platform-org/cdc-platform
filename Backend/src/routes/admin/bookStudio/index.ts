/**
 * Express router mounted at `/api/admin/book-studio` (see server.ts) — the Book Studio's own admin API.
 * Endpoints:
 *   GET    /                         overview: settings, spend today/month, modules, recent projects
 *   PUT    /settings                 caps, module switches, providers (SUPER_ADMIN only; raising a cap is audited)
 *   GET    /projects                 list
 *   POST   /projects                 create ({ title, genre, language: EN|KA, trimPreset, paperType, bleed, modules })
 *   GET    /projects/:id             one project with spend per module
 *   PATCH  /projects/:id/status      DRAFT | ACTIVE | PAUSED_BUDGET | ARCHIVED
 *   GET    /costs                    cost ledger (?projectId=)
 *   GET    /kdp/calc                 KDP geometry for a trim/page count/paper (pure maths, no AI cost)
 *
 * Isolation (plan §9B): nothing here imports the Digital Market product agent; the one-way "send to store"
 * bridge arrives in a later phase. Logic: services/bookStudio/. Schemas: schemas/bookStudio.ts.
 */
import { Router, Request, Response } from 'express';
import pipelineRouter from './pipeline';
import { authenticate, requireAdminRole } from '../../../middleware/auth';
import { createStudioProjectSchema, kdpCalcQuerySchema, studioProjectStatusSchema, studioSettingsUpdateSchema } from '../../../schemas/bookStudio';
import { listStudioModules } from '../../../services/bookStudio/modules';
import { getStudioSettings, updateStudioSettings } from '../../../services/bookStudio/settings';
import {
  createStudioProject, getSpendSummary, getStudioProject, listCostEvents, listStudioProjects, setStudioProjectStatus, writeAudit,
} from '../../../services/bookStudio/projects';
import {
  barcodeZone, coverDimensions, gutterForPageCount, interiorPageSize, minOuterMargin, normalizePageCount, spineTextAllowed,
} from '../../../services/bookStudio/kdp/kdpSpecs';

const router = Router();
router.use(authenticate, requireAdminRole('SUPER_ADMIN', 'MANAGER'));
// Phase A1: Bible, outline, chapters (same auth as everything above).
router.use(pipelineRouter);

router.get('/', async (_req: Request, res: Response) => {
  const [settings, spend, projects] = await Promise.all([getStudioSettings(), getSpendSummary(), listStudioProjects(50)]);
  res.json({ data: { settings, spend, modules: listStudioModules(), projects } });
});

router.put('/settings', requireAdminRole('SUPER_ADMIN'), async (req: Request, res: Response) => {
  const parsed = studioSettingsUpdateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Invalid settings.', issues: parsed.error.issues });
  const before = await getStudioSettings();
  const after = await updateStudioSettings(parsed.data);
  await writeAudit(req.user!.id, 'settings.update', null, { before, after });
  res.json({ data: after });
});

router.get('/projects', async (_req: Request, res: Response) => {
  res.json({ data: await listStudioProjects() });
});

router.post('/projects', async (req: Request, res: Response) => {
  const parsed = createStudioProjectSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Invalid project.', issues: parsed.error.issues });
  // Caps are SUPER_ADMIN-only: a manager gets the settings default for the language and cannot override it here.
  if (parsed.data.spendCapUsd !== undefined && req.adminRole !== 'SUPER_ADMIN') {
    return res.status(403).json({ message: 'Only a SUPER_ADMIN can set a custom project spend cap.' });
  }
  res.status(201).json({ data: await createStudioProject(req.user!.id, parsed.data) });
});

router.get('/projects/:id', async (req: Request, res: Response) => {
  const project = await getStudioProject(String(req.params.id));
  if (!project) return res.status(404).json({ message: 'Project not found.' });
  res.json({ data: project });
});

router.patch('/projects/:id/status', async (req: Request, res: Response) => {
  const parsed = studioProjectStatusSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Invalid status.', issues: parsed.error.issues });
  const id = String(req.params.id);
  if (!(await getStudioProject(id))) return res.status(404).json({ message: 'Project not found.' });
  res.json({ data: await setStudioProjectStatus(req.user!.id, id, parsed.data.status) });
});

router.get('/costs', async (req: Request, res: Response) => {
  const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : undefined;
  res.json({ data: await listCostEvents(projectId) });
});

router.get('/kdp/calc', (req: Request, res: Response) => {
  const parsed = kdpCalcQuerySchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ message: 'Invalid query.', issues: parsed.error.issues });
  const { trim, pages, paper, bleed } = parsed.data;
  try {
    const finalPages = normalizePageCount(pages);
    res.json({
      data: {
        finalPages,
        gutterIn: gutterForPageCount(finalPages),
        minOuterMarginIn: minOuterMargin(bleed),
        interiorPage: interiorPageSize(trim, bleed),
        cover: coverDimensions(trim, finalPages, paper),
        spineTextAllowed: spineTextAllowed(finalPages),
        barcodeZone: barcodeZone(trim),
      },
    });
  } catch (err) {
    if (err instanceof RangeError) return res.status(400).json({ message: err.message });
    throw err;
  }
});

export default router;
