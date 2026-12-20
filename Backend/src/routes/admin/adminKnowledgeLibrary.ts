/**
 * Knowledge library admin API - mounted INSIDE routes/admin/adminKnowledge.ts, after its admin guard
 * (`/api/admin/knowledge`, SUPER_ADMIN / MANAGER only). Endpoints:
 *   GET   /folders                  the folder tree with PUBLISHED / DRAFT / ARCHIVED / INTERNAL counts
 *   POST  /folders                  new folder            PATCH /folders/:id   rename / move / describe
 *   GET   /documents?folderId&status&visibility&type&q   documents (all statuses: this is the admin side)
 *   PATCH /documents                publish / archive / change folder / visibility / text / links (body has sourceFilename)
 *   POST  /reindex                  chunk published documents that have no chunks yet and embed one batch
 *   GET   /curator/status           what the curator can do right now (AI, embeddings, search layer, today's runs)
 *   POST  /curator/run              the curator agent drafts entries for a gap or a topic (rate limited, daily cap)
 *   POST  /curator/freshness        re-check the sources ("check for updates"): changed sources -> new version; broken links,
 *                                   outdated and duplicate material -> the hygiene queue (never the trash); a forced run books a
 *                                   curator run (over the cap: links only, no model)
 *   GET   /issues                   the hygiene queue: open problems ("პრობლემური მასალები") with document, folder and reason
 *   POST  /issues/trash             move the chosen problems' documents to the trash (their vectors go with them)
 *   POST  /issues/:id/ignore        keep the document, hide the problem until it changes
 * The public read endpoint (GET /api/admin/knowledge) stays in adminKnowledge.ts and sees only PUBLISHED + PUBLIC.
 * Thin: validation here, logic in services/knowledgeBase and services/knowledgeCurator.
 */
import { NextFunction, Request, Response, Router } from 'express';
import { prisma } from '../../lib/prisma';
import { rateLimit } from '../../middleware/rateLimit';
import { logAdminAction } from '../../services/account/auditLogService';
import { isAzureOpenAiConfigured } from '../../services/ai/azureOpenAiService';
import { isEmbeddingConfigured } from '../../services/courseMentorAgent/embeddings';
import { KnowledgeLibraryError, createFolder, ignoreIssue, listDocuments, listFolders, listIssues, reindexPublished, trashIssues, updateDocument, updateFolder } from '../../services/knowledgeBase';
import { DEFAULT_MAX_PAGES, SOURCE_REGISTRY, assertFreshnessIdle, checkFreshness, curateTopic, getSearchProvider } from '../../services/knowledgeCurator';
import { CURATOR_DAILY_RUN_CAP, bookCuratorRun, curatorRunsToday } from '../../services/knowledgeCurator/runBudget';
import { curatorRunSchema, documentListQuerySchema, documentPatchSchema, folderCreateSchema, folderUpdateSchema, freshnessSchema, issueIdSchema, issueTrashSchema } from '../../schemas/knowledgeLibrarySchemas';

const router = Router();

/** Curator runs per day for the whole platform (each run is at most a few pages and model calls); shared with ingestion runs. */
export { CURATOR_DAILY_RUN_CAP };

const curatorLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 6, message: 'Too many curator runs. Please wait a few minutes.', keyGenerator: (req) => req.user?.id ?? req.ip ?? 'unknown' });
const reindexLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 10, message: 'Too many reindex requests. Please wait a few minutes.', keyGenerator: (req) => req.user?.id ?? req.ip ?? 'unknown' });

type Handler = (req: Request, res: Response) => Promise<unknown>;
// A library error carries its own HTTP status and a stable code the admin UI can show; anything else is a real bug.
const handle = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => {
  fn(req, res).catch((err) => {
    if (err instanceof KnowledgeLibraryError) return res.status(err.status).json({ message: err.message, code: err.code });
    next(err);
  });
};

const runsToday = curatorRunsToday;

router.get('/folders', handle(async (req, res) => res.json({ data: await listFolders() })));

router.post('/folders', handle(async (req, res) => {
  const parsed = folderCreateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  const folder = await createFolder(parsed.data);
  await logAdminAction({ action: 'knowledge-folder.create', targetType: 'KnowledgeFolder', targetId: folder.id, performedById: req.user!.id });
  res.status(201).json({ data: folder });
}));

router.patch('/folders/:id', handle(async (req, res) => {
  const parsed = folderUpdateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  await updateFolder(req.params.id, parsed.data);
  await logAdminAction({ action: 'knowledge-folder.update', targetType: 'KnowledgeFolder', targetId: req.params.id, performedById: req.user!.id });
  res.json({ data: { id: req.params.id } });
}));

router.get('/documents', handle(async (req, res) => {
  const parsed = documentListQuerySchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  const { type, ...rest } = parsed.data;
  res.json({ data: await listDocuments({ ...rest, resourceType: type }) });
}));

router.patch('/documents', handle(async (req, res) => {
  const parsed = documentPatchSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  const { sourceFilename, ...patch } = parsed.data;
  const result = await updateDocument(sourceFilename, patch);
  await logAdminAction({ action: 'knowledge-document.update', targetType: 'CdcKnowledgeDocument', targetId: sourceFilename, performedById: req.user!.id, metadata: { fields: Object.keys(patch), status: result.status, visibility: result.visibility } });
  res.json({ data: result });
}));

router.post('/reindex', reindexLimit, handle(async (req, res) => {
  const result = await reindexPublished();
  await logAdminAction({ action: 'knowledge-index.reindex', targetType: 'CdcKnowledgeChunk', targetId: 'all', performedById: req.user!.id, metadata: { chunkedDocuments: result.chunkedDocuments, embedded: result.embedded, remaining: result.remaining } });
  res.json({ data: result });
}));

router.get('/curator/status', handle(async (req, res) => {
  const used = await runsToday();
  res.json({
    data: {
      aiConfigured: isAzureOpenAiConfigured(),
      embeddingsConfigured: isEmbeddingConfigured(),
      searchProvider: getSearchProvider()?.name ?? null,
      registryEntries: SOURCE_REGISTRY.length,
      maxPagesPerRun: Number(process.env.KNOWLEDGE_CURATOR_MAX_PAGES) || DEFAULT_MAX_PAGES,
      runsLeftToday: Math.max(0, CURATOR_DAILY_RUN_CAP - used),
    },
  });
}));

router.post('/curator/run', curatorLimit, handle(async (req, res) => {
  const parsed = curatorRunSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });

  // Photo / video runs write the topic into text Aia may read later: only a topic an admin typed, never a gap's guest-written one.
  if ((parsed.data.materialType === 'PHOTO' || parsed.data.materialType === 'VIDEO') && !parsed.data.topic) return res.status(400).json({ message: 'Photo and video runs need a typed topic.', code: 'TOPIC_REQUIRED' });
  let topic = parsed.data.topic ?? '';
  let moduleHints: string[] = [];
  let gapId: string | null = null;
  if (parsed.data.gapId) {
    const gap = await prisma.aiaKnowledgeGap.findUnique({ where: { id: parsed.data.gapId }, select: { id: true, topic: true, moduleHints: true } });
    if (!gap) return res.status(404).json({ message: 'No such topic.', code: 'GAP_NOT_FOUND' });
    gapId = gap.id;
    topic = topic || gap.topic;
    moduleHints = Array.isArray(gap.moduleHints) ? gap.moduleHints.filter((hint): hint is string => typeof hint === 'string') : [];
  }
  // Booked before it starts, cap checked after booking (runBudget.ts explains why).
  if (!(await bookCuratorRun(req.user!.id, 'AiaKnowledgeGap', gapId ?? 'topic'))) return res.status(429).json({ message: 'The daily limit of curator runs is used up.', code: 'DAILY_CAP' });
  // autoVerify: only pages from the eight official web-development sites (sourceRegistry.AUTO_VERIFY_HOSTS) are VERIFIED by the agent; all else waits as PENDING (owner rule 2026-12-09).
  const result = await curateTopic({ topic, moduleHints, gapId, materialType: parsed.data.materialType, folderId: parsed.data.folderId, autoVerify: true });
  await logAdminAction({ action: 'knowledge-curator.result', targetType: 'AiaKnowledgeGap', targetId: gapId ?? 'topic', performedById: req.user!.id, metadata: { materialType: parsed.data.materialType ?? 'ALL', created: result.created.length, skipped: result.skipped.length, failed: result.failed.length, pages: result.pagesFetched } });
  res.json({ data: result });
}));

router.post('/curator/freshness', curatorLimit, handle(async (req, res) => {
  const parsed = freshnessSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  // A forced run may distil changed sources again (model calls): it counts as a curator run. With the daily budget used up it still
  // checks the links (plain HTTP, the admin's button keeps working) but distils nothing; changed sources are listed as not updated.
  assertFreshnessIdle(); // a click while the daily job runs must not use up a run
  const withinBudget = !parsed.data.force || (await bookCuratorRun(req.user!.id, 'CdcKnowledgeDocument', 'freshness'));
  const result = await checkFreshness({ force: parsed.data.force }, withinBudget ? {} : { redistill: undefined });
  await logAdminAction({ action: 'knowledge-curator.freshness', targetType: 'CdcKnowledgeDocument', targetId: 'all', performedById: req.user!.id, metadata: { checked: result.checked, broken: result.broken.length, trashed: result.trashed.length, updated: result.updated.length, openIssues: result.issues?.open ?? null } });
  res.json({ data: result });
}));

router.get('/issues', handle(async (req, res) => res.json({ data: await listIssues() })));

router.post('/issues/trash', handle(async (req, res) => {
  const parsed = issueTrashSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  const result = await trashIssues(parsed.data.ids, req.user!.id);
  await logAdminAction({ action: 'knowledge-issue.trash', targetType: 'CdcKnowledgeDocument', targetId: 'issues', performedById: req.user!.id, metadata: { trashed: result.trashed.map((t) => t.sourceFilename), skipped: result.skipped.length } });
  res.json({ data: result });
}));

router.post('/issues/:id/ignore', handle(async (req, res) => {
  const id = issueIdSchema.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ errors: id.error.issues });
  await ignoreIssue(id.data, req.user!.id);
  await logAdminAction({ action: 'knowledge-issue.ignore', targetType: 'KnowledgeIssue', targetId: id.data, performedById: req.user!.id });
  res.json({ data: { id: id.data } });
}));

export default router;
