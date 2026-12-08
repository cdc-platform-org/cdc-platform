/**
 * Aia knowledge hub admin API - mounted INSIDE routes/admin/adminKnowledge.ts at /hub, after its admin guard
 * (`/api/admin/knowledge/hub`, SUPER_ADMIN / MANAGER only). Tools, links and media that Aia knows about:
 *   GET    /?category=tools|links|media     the entries of one category, every stage (VERIFIED / PENDING / TRASH)
 *   POST   /                                new entry (body has category)
 *   PUT    /entry?id=aia-hub/...            replace an entry's fields
 *   PATCH  /entry?id=aia-hub/...            { stage } - VERIFIED (Aia reads it) / PENDING / TRASH
 *   POST   /entry/move?id=aia-hub/...       { category } - move to another category (its folder); answers the new id
 *   DELETE /entry?id=aia-hub/...            delete for good: only an entry in the trash (409 NOT_IN_TRASH otherwise)
 * The id travels in the query because it contains slashes. Documents ("knowledge sources") use the library API
 * (adminKnowledgeLibrary.ts). Thin: validation here, logic in services/knowledgeBase/hubEntries.ts.
 */
import { NextFunction, Request, Response, Router } from 'express';
import { logAdminAction } from '../../services/account/auditLogService';
import { KnowledgeLibraryError, createHubEntry, deleteHubEntry, listHubEntries, moveHubEntry, setHubEntryStage, updateHubEntry } from '../../services/knowledgeBase';
import { hubCategorySchema, hubEntryBodySchema, hubEntryCreateSchema, hubEntryIdSchema, hubEntryMoveSchema, hubEntryStageSchema } from '../../schemas/aiaHubSchemas';

const router = Router();

type Handler = (req: Request, res: Response) => Promise<unknown>;
const handle = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => {
  fn(req, res).catch((err) => {
    if (err instanceof KnowledgeLibraryError) return res.status(err.status).json({ message: err.message, code: err.code });
    next(err);
  });
};

function entryId(req: Request, res: Response): string | null {
  const parsed = hubEntryIdSchema.safeParse(req.query.id);
  if (!parsed.success) {
    res.status(400).json({ message: 'Invalid entry id.', code: 'BAD_ID' });
    return null;
  }
  return parsed.data;
}

router.get('/', handle(async (req, res) => {
  const parsed = hubCategorySchema.safeParse(req.query.category);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  res.json({ data: await listHubEntries(parsed.data) });
}));

router.post('/', handle(async (req, res) => {
  const parsed = hubEntryCreateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  const { category, ...input } = parsed.data;
  const id = await createHubEntry(category, input);
  await logAdminAction({ action: 'aia-hub.create', targetType: 'CdcKnowledgeDocument', targetId: id, performedById: req.user!.id, metadata: { category } });
  res.status(201).json({ data: { id } });
}));

router.put('/entry', handle(async (req, res) => {
  const id = entryId(req, res);
  if (!id) return undefined;
  const parsed = hubEntryBodySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  await updateHubEntry(id, parsed.data);
  await logAdminAction({ action: 'aia-hub.update', targetType: 'CdcKnowledgeDocument', targetId: id, performedById: req.user!.id });
  res.json({ data: { id } });
}));

router.patch('/entry', handle(async (req, res) => {
  const id = entryId(req, res);
  if (!id) return undefined;
  const parsed = hubEntryStageSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  await setHubEntryStage(id, parsed.data.stage);
  await logAdminAction({ action: 'aia-hub.stage', targetType: 'CdcKnowledgeDocument', targetId: id, performedById: req.user!.id, metadata: { stage: parsed.data.stage } });
  res.json({ data: { id, stage: parsed.data.stage } });
}));

router.post('/entry/move', handle(async (req, res) => {
  const id = entryId(req, res);
  if (!id) return undefined;
  const parsed = hubEntryMoveSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  const newId = await moveHubEntry(id, parsed.data.category);
  await logAdminAction({ action: 'aia-hub.move', targetType: 'CdcKnowledgeDocument', targetId: newId, performedById: req.user!.id, metadata: { from: id, category: parsed.data.category } });
  res.json({ data: { id: newId } });
}));

router.delete('/entry', handle(async (req, res) => {
  const id = entryId(req, res);
  if (!id) return undefined;
  await deleteHubEntry(id);
  await logAdminAction({ action: 'aia-hub.delete', targetType: 'CdcKnowledgeDocument', targetId: id, performedById: req.user!.id });
  res.status(204).end();
}));

export default router;
