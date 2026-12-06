/**
 * Admin router for the landing-page showcase photos of an ecosystem tool, mounted by routes/admin/adminToolAccess.ts
 * at `/api/admin/tool-access/configs/:toolKey/showcase` (so it inherits that router's admin guard:
 * authenticate + SUPER_ADMIN / MANAGER). Every change is written to the audit log.
 * Endpoints:
 *   GET    /              - the photos in display order
 *   POST   /              - multipart `image` (JPG / PNG / WebP, max 8 MB) + title? + description? -> append
 *   POST   /:id/image     - multipart `image` -> replace that photo's picture (the old file is deleted)
 *   PATCH  /:id           - { title?, description? }
 *   DELETE /:id           - remove the photo and its file
 *   PUT    /order         - { ids } every id once, in the new order
 * Logic: services/toolAccess/toolShowcaseService.ts. Public read: GET /api/tool-access/tools/:toolKey/showcase.
 */
import { Router, Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import multer from 'multer';
import sharp from 'sharp';
import { logAdminAction } from '../../services/account/auditLogService';
import { deleteManagedImage, uploadImage } from '../../services/integrations/imageStorage';
import { showcaseOrderSchema, showcaseTextSchema } from '../../schemas/toolAccessSchemas';
import { ToolAccessError } from '../../services/toolAccess/toolAccessService';
import {
  SHOWCASE_IMAGE_TYPES, SHOWCASE_LIMITS, addShowcaseItem, deleteShowcaseItem, listShowcase, reorderShowcase, replaceShowcaseImage, updateShowcaseItem,
} from '../../services/toolAccess/toolShowcaseService';

const router = Router({ mergeParams: true });
const TARGET = 'TOOL_SHOWCASE';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: SHOWCASE_LIMITS.maxUploadBytes, files: 1 },
  fileFilter: (_req, file, cb) => (SHOWCASE_IMAGE_TYPES.has(file.mimetype.toLowerCase()) ? cb(null, true) : cb(new Error('Upload a JPG, PNG or WebP picture.'))),
});

function parseImage(req: Request, res: Response, next: NextFunction) {
  upload.single('image')(req, res, (err: unknown) => {
    if (!err) return next();
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ code: 'TOO_LARGE', message: 'The picture exceeds 8 MB.' });
    return res.status(400).json({ code: 'INVALID_IMAGE', message: err instanceof Error ? err.message : 'Upload a JPG, PNG or WebP picture.' });
  });
}

function fail(res: Response, err: unknown) {
  if (err instanceof ToolAccessError) return res.status(err.status).json({ code: err.code, message: err.message });
  throw err;
}

/**
 * The declared mimetype comes from the browser, so the bytes are checked too: uploadImage() stores the original
 * as-is when it cannot re-encode, which must never happen to a non-image.
 */
async function storeImage(req: Request): Promise<string | null> {
  if (!req.file) return null;
  try {
    const meta = await sharp(req.file.buffer, { failOn: 'error' }).metadata();
    if (!meta.format || !['jpeg', 'png', 'webp'].includes(meta.format)) return null;
  } catch {
    return null;
  }
  return uploadImage({ buffer: req.file.buffer, mimetype: req.file.mimetype, folderName: 'tool-showcase', filename: `${req.params.toolKey}-${Date.now()}-${crypto.randomUUID()}.jpg` });
}

const NO_IMAGE = { code: 'INVALID_IMAGE', message: 'Choose a JPG, PNG or WebP picture.' };

router.get('/', async (req: Request, res: Response) => {
  try {
    res.json({ data: await listShowcase(req.params.toolKey) });
  } catch (err) {
    fail(res, err);
  }
});

router.post('/', parseImage, async (req: Request, res: Response) => {
  const text = showcaseTextSchema.safeParse(req.body ?? {});
  if (!text.success) return res.status(400).json({ code: 'INVALID_INPUT', errors: text.error.issues });
  try {
    await listShowcase(req.params.toolKey); // unknown tool / full list: refuse before anything is uploaded
  } catch (err) {
    return fail(res, err);
  }
  const imageUrl = await storeImage(req);
  if (!imageUrl) return res.status(400).json(NO_IMAGE);
  try {
    const { item, items } = await addShowcaseItem(req.user!.id, req.params.toolKey, { imageUrl, ...text.data });
    await logAdminAction({ action: 'TOOL_SHOWCASE_ADDED', targetType: TARGET, targetId: req.params.toolKey, performedById: req.user!.id, metadata: { id: item.id, title: item.title } });
    res.status(201).json({ data: items });
  } catch (err) {
    deleteManagedImage(imageUrl).catch(() => {}); // stored but not saved: do not leave it orphaned
    fail(res, err);
  }
});

router.put('/order', async (req: Request, res: Response) => {
  const parsed = showcaseOrderSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ code: 'INVALID_INPUT', errors: parsed.error.issues });
  try {
    const items = await reorderShowcase(req.user!.id, req.params.toolKey, parsed.data.ids);
    await logAdminAction({ action: 'TOOL_SHOWCASE_REORDERED', targetType: TARGET, targetId: req.params.toolKey, performedById: req.user!.id, metadata: { ids: parsed.data.ids } });
    res.json({ data: items });
  } catch (err) {
    fail(res, err);
  }
});

router.post('/:id/image', parseImage, async (req: Request, res: Response) => {
  try {
    const current = await listShowcase(req.params.toolKey);
    if (!current.some((i) => i.id === req.params.id)) return res.status(404).json({ code: 'SHOWCASE_NOT_FOUND', message: 'Showcase photo not found.' });
  } catch (err) {
    return fail(res, err);
  }
  const imageUrl = await storeImage(req);
  if (!imageUrl) return res.status(400).json(NO_IMAGE);
  try {
    const { previousUrl, items } = await replaceShowcaseImage(req.user!.id, req.params.toolKey, req.params.id, imageUrl);
    deleteManagedImage(previousUrl).catch(() => {});
    await logAdminAction({ action: 'TOOL_SHOWCASE_IMAGE_REPLACED', targetType: TARGET, targetId: req.params.toolKey, performedById: req.user!.id, metadata: { id: req.params.id } });
    res.json({ data: items });
  } catch (err) {
    deleteManagedImage(imageUrl).catch(() => {});
    fail(res, err);
  }
});

router.patch('/:id', async (req: Request, res: Response) => {
  const parsed = showcaseTextSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ code: 'INVALID_INPUT', errors: parsed.error.issues });
  try {
    const items = await updateShowcaseItem(req.user!.id, req.params.toolKey, req.params.id, parsed.data);
    await logAdminAction({ action: 'TOOL_SHOWCASE_UPDATED', targetType: TARGET, targetId: req.params.toolKey, performedById: req.user!.id, metadata: { id: req.params.id, ...parsed.data } });
    res.json({ data: items });
  } catch (err) {
    fail(res, err);
  }
});

router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const { removed, items } = await deleteShowcaseItem(req.user!.id, req.params.toolKey, req.params.id);
    deleteManagedImage(removed.imageUrl).catch(() => {});
    await logAdminAction({ action: 'TOOL_SHOWCASE_DELETED', targetType: TARGET, targetId: req.params.toolKey, performedById: req.user!.id, metadata: { id: removed.id, title: removed.title } });
    res.json({ data: items });
  } catch (err) {
    fail(res, err);
  }
});

export default router;
