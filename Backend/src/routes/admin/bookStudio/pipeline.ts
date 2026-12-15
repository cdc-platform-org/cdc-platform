/**
 * Book Studio — Phase A1 admin endpoints, mounted by ./index.ts under `/api/admin/book-studio` (auth + SUPER_ADMIN/MANAGER
 * are applied there, before this router).
 *   GET/PUT  /projects/:id/bible                 read / save (optimistic version check; locked parts are refused)
 *   GET      /projects/:id/bible/versions        immutable history; GET /bible/versions/:v one snapshot
 *   POST     /projects/:id/bible/lock|unlock     freeze / release a part ("visual", "character:<id>"); unlock marks it stale
 *   POST     /projects/:id/outline/estimate      price shown BEFORE the click; POST /outline generates (paid); GET /outline;
 *   POST     /projects/:id/outline/approve       admin gate #1 (locks the language)
 *   GET      /projects/:id/chapters[/ :n]        list / one;  GET /chapters/:n/estimate;  POST /chapters/:n/draft (paid)
 *   POST     /projects/:id/chapters/:n/approve   admin gate #2 for one chapter;  GET /projects/:id/stage-runs  audit of model calls
 * Logic lives in services/bookStudio/{bible,pipeline}/; every paid call is reserved through the cost guard there.
 */
import { NextFunction, Request, RequestHandler, Response, Router } from 'express';
import { prisma } from '../../../lib/prisma';
import { biblePartSchema, bibleSaveSchema, bibleVersionNumberSchema, chapterNumberSchema, outlineParamsSchema } from '../../../schemas/bookStudio';
import { getBibleVersion, getOrCreateBible, listBibleVersions, lockBiblePart, saveBible, unlockBiblePart } from '../../../services/bookStudio/bible/bibleService';
import { CostCapError } from '../../../services/bookStudio/cost/costGuard';
import { approveChapter, draftChapter, estimateChapterCost, getChapter, listChapters } from '../../../services/bookStudio/pipeline/chapters';
import { approveOutline, estimateOutlineCost, generateOutline, getOutline } from '../../../services/bookStudio/pipeline/outline';
import { InvalidOutputError } from '../../../services/bookStudio/pipeline/stageRunner';
import { LanguageGuardError } from '../../../services/bookStudio/qa/linguisticQa';

const router = Router();

/** Maps domain errors to HTTP: cap refusals 402 with the cap code, state/lock conflicts 409, bad input 400, bad model answer 502. */
function wrap(fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res).catch((err: unknown) => {
      if (err instanceof CostCapError) {
        const status = err.code === 'ALREADY_RESERVED' ? 409 : 402;
        return res.status(status).json({ message: err.message, code: err.code, limitUsd: err.limitUsd, spentUsd: err.spentUsd, estimateUsd: err.estimateUsd });
      }
      if (err instanceof InvalidOutputError || err instanceof LanguageGuardError) {
        return res.status(502).json({ message: 'The model did not produce a usable answer. The attempts were billed and logged; nothing was saved.', detail: err.message });
      }
      const e = err as { status?: number; message?: string; issues?: unknown };
      if (typeof e.status === 'number' && e.status < 500) return res.status(e.status).json({ message: e.message, issues: e.issues });
      return next(err);
    });
  };
}

const pid = (req: Request) => String(req.params.id);

async function requireProject(req: Request, res: Response): Promise<boolean> {
  const exists = await prisma.studioProject.findUnique({ where: { id: pid(req) }, select: { id: true } });
  if (!exists) { res.status(404).json({ message: 'Project not found.' }); return false; }
  return true;
}

router.get('/projects/:id/bible', wrap(async (req, res) => {
  if (!(await requireProject(req, res))) return;
  const row = await getOrCreateBible(pid(req));
  res.json({ data: { bible: row.json, version: row.version, contentHash: row.contentHash, lockedParts: row.lockedParts, staleParts: row.staleParts } });
}));

router.put('/projects/:id/bible', wrap(async (req, res) => {
  if (!(await requireProject(req, res))) return;
  const parsed = bibleSaveSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Invalid request.', issues: parsed.error.issues });
  const { bible, changed } = await saveBible(pid(req), parsed.data.bible, { adminId: req.user!.id, expectedVersion: parsed.data.expectedVersion, note: parsed.data.note });
  res.json({ data: { version: bible.version, contentHash: bible.contentHash, changed } });
}));

router.get('/projects/:id/bible/versions', wrap(async (req, res) => {
  if (!(await requireProject(req, res))) return;
  res.json({ data: await listBibleVersions(pid(req)) });
}));
router.get('/projects/:id/bible/versions/:v', wrap(async (req, res) => {
  const v = bibleVersionNumberSchema.safeParse(req.params.v);
  if (!v.success) return res.status(400).json({ message: 'Bad version.' });
  const row = await getBibleVersion(pid(req), v.data);
  if (!row) return res.status(404).json({ message: 'Version not found.' });
  res.json({ data: row });
}));

router.post('/projects/:id/bible/lock', wrap(async (req, res) => {
  if (!(await requireProject(req, res))) return;
  const parsed = biblePartSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Invalid part.' });
  const row = await lockBiblePart(pid(req), parsed.data.part, req.user!.id);
  res.json({ data: { lockedParts: row.lockedParts, staleParts: row.staleParts } });
}));
router.post('/projects/:id/bible/unlock', wrap(async (req, res) => {
  if (!(await requireProject(req, res))) return;
  const parsed = biblePartSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Invalid part.' });
  const row = await unlockBiblePart(pid(req), parsed.data.part, req.user!.id);
  res.json({ data: { lockedParts: row.lockedParts, staleParts: row.staleParts } });
}));

router.get('/projects/:id/outline', wrap(async (req, res) => {
  if (!(await requireProject(req, res))) return;
  res.json({ data: await getOutline(pid(req)) });
}));
router.post('/projects/:id/outline/estimate', wrap(async (req, res) => {
  if (!(await requireProject(req, res))) return;
  const parsed = outlineParamsSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ message: 'Invalid parameters.', issues: parsed.error.issues });
  res.json({ data: await estimateOutlineCost(pid(req), parsed.data) });
}));
router.post('/projects/:id/outline', wrap(async (req, res) => {
  if (!(await requireProject(req, res))) return;
  const parsed = outlineParamsSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ message: 'Invalid parameters.', issues: parsed.error.issues });
  const { outline, costUsd } = await generateOutline(pid(req), req.user!.id, parsed.data);
  res.status(201).json({ data: { outline, costUsd } });
}));
router.post('/projects/:id/outline/approve', wrap(async (req, res) => {
  if (!(await requireProject(req, res))) return;
  res.json({ data: await approveOutline(pid(req), req.user!.id) });
}));

router.get('/projects/:id/chapters', wrap(async (req, res) => {
  if (!(await requireProject(req, res))) return;
  res.json({ data: await listChapters(pid(req)) });
}));
router.get('/projects/:id/chapters/:n', wrap(async (req, res) => {
  const n = chapterNumberSchema.safeParse(req.params.n);
  if (!n.success) return res.status(400).json({ message: 'Bad chapter number.' });
  const row = await getChapter(pid(req), n.data);
  if (!row) return res.status(404).json({ message: 'Chapter not found.' });
  res.json({ data: row });
}));
router.get('/projects/:id/chapters/:n/estimate', wrap(async (req, res) => {
  const n = chapterNumberSchema.safeParse(req.params.n);
  if (!n.success) return res.status(400).json({ message: 'Bad chapter number.' });
  if (!(await requireProject(req, res))) return;
  res.json({ data: await estimateChapterCost(pid(req), n.data) });
}));
router.post('/projects/:id/chapters/:n/draft', wrap(async (req, res) => {
  const n = chapterNumberSchema.safeParse(req.params.n);
  if (!n.success) return res.status(400).json({ message: 'Bad chapter number.' });
  if (!(await requireProject(req, res))) return;
  res.status(201).json({ data: await draftChapter(pid(req), n.data, req.user!.id) });
}));
router.post('/projects/:id/chapters/:n/approve', wrap(async (req, res) => {
  const n = chapterNumberSchema.safeParse(req.params.n);
  if (!n.success) return res.status(400).json({ message: 'Bad chapter number.' });
  if (!(await requireProject(req, res))) return;
  res.json({ data: await approveChapter(pid(req), n.data, req.user!.id) });
}));

router.get('/projects/:id/stage-runs', wrap(async (req, res) => {
  if (!(await requireProject(req, res))) return;
  res.json({ data: await prisma.studioStageRun.findMany({ where: { projectId: pid(req) }, orderBy: { createdAt: 'desc' }, take: 200 }) });
}));

export default router;
