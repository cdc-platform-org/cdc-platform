/**
 * Admin routes of the knowledge base's ingestion tools, mounted inside /api/admin/knowledge AFTER its admin guard (adminKnowledge.ts).
 * Endpoints:
 *   POST /bulk-import   { items: [...] }  curated notes (written as is) and official pages (fetched + distilled, PENDING), per folder
 *   POST /discover      { folderId }      "მოიძიე და შეავსე საქაღალდე": distilled notes from the folder's official registry sources
 *   POST /distill       { title, text, kind, folderId, originUrl? }  a video transcript / diagram description -> a Georgian note (PENDING)
 * The work lives in services/knowledgeCurator (bulkImport.ts, discovery.ts, distill.ts). Runs that fetch pages or call the model
 * share the curator's daily budget (runBudget.ts) and its per-admin rate limit; a bulk import of ready texts alone costs nothing.
 */
import { NextFunction, Request, Response, Router } from 'express';
import { rateLimit } from '../../middleware/rateLimit';
import { logAdminAction } from '../../services/account/auditLogService';
import { KnowledgeLibraryError } from '../../services/knowledgeBase';
import { bulkImport } from '../../services/knowledgeCurator/bulkImport';
import { discoverForFolder } from '../../services/knowledgeCurator/discovery';
import { distillTranscript } from '../../services/knowledgeCurator/distill';
import { bookCuratorRun } from '../../services/knowledgeCurator/runBudget';
import { bulkImportSchema, discoverSchema, distillSchema } from '../../schemas/knowledgeLibrarySchemas';

const router = Router();

const ingestionLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 6, message: 'Too many knowledge runs. Please wait a few minutes.', keyGenerator: (req) => req.user?.id ?? req.ip ?? 'unknown' });

type Handler = (req: Request, res: Response) => Promise<unknown>;
const handle = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => {
  fn(req, res).catch((err) => {
    if (err instanceof KnowledgeLibraryError) return res.status(err.status).json({ message: err.message, code: err.code });
    next(err);
  });
};

const DAILY_CAP = { message: 'The daily limit of curator runs is used up.', code: 'DAILY_CAP' };

router.post('/bulk-import', ingestionLimit, handle(async (req, res) => {
  const parsed = bulkImportSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  const fetchesPages = parsed.data.items.some((item) => !item.content?.trim() && item.originUrl);
  if (fetchesPages && !(await bookCuratorRun(req.user!.id, 'KnowledgeFolder', 'bulk-import'))) return res.status(429).json(DAILY_CAP);
  const result = await bulkImport(parsed.data.items);
  await logAdminAction({ action: 'knowledge.bulk-import', targetType: 'CdcKnowledgeDocument', targetId: 'bulk', performedById: req.user!.id, metadata: { items: parsed.data.items.length, created: result.created, duplicates: result.duplicates, failed: result.failed } });
  res.json({ data: result });
}));

router.post('/discover', ingestionLimit, handle(async (req, res) => {
  const parsed = discoverSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  if (!(await bookCuratorRun(req.user!.id, 'KnowledgeFolder', parsed.data.folderId))) return res.status(429).json(DAILY_CAP);
  const result = await discoverForFolder(parsed.data.folderId);
  await logAdminAction({ action: 'knowledge.discover', targetType: 'KnowledgeFolder', targetId: parsed.data.folderId, performedById: req.user!.id, metadata: { created: result.created.length, skipped: result.skipped.length, failed: result.failed.length, pages: result.pagesFetched } });
  res.json({ data: result });
}));

router.post('/distill', ingestionLimit, handle(async (req, res) => {
  const parsed = distillSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  if (!(await bookCuratorRun(req.user!.id, 'KnowledgeFolder', parsed.data.folderId))) return res.status(429).json(DAILY_CAP);
  const result = await distillTranscript(parsed.data);
  await logAdminAction({ action: 'knowledge.distill', targetType: 'CdcKnowledgeDocument', targetId: result.sourceFilename, performedById: req.user!.id, metadata: { kind: parsed.data.kind, outcome: result.outcome, version: result.version } });
  res.json({ data: result });
}));

export default router;
