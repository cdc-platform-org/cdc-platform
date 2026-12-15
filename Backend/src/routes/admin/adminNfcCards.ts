/**
 * Express router mounted at `/api/admin/nfc-cards` (see server.ts). SUPER_ADMIN / MANAGER only.
 * Endpoints:
 *   GET    /                  all cards (no photo bytes) with counters and the NFC link
 *   POST   /                  create (token generated server-side)
 *   GET    /:id
 *   PUT    /:id               partial update (also the on/off switch: { isActive })
 *   DELETE /:id
 *   POST   /:id/rotate-token  new secret token, the old link dies at once
 *   POST   /:id/photo         multipart "photo" -> square crop for the page + 300x300 JPEG for the .vcf
 *   DELETE /:id/photo
 *   GET    /:id/qr            ?format=png|svg&size=1024 -> attachment
 * Public page API: routes/publicNfcCards.ts. 0 AI cost.
 */
import { Router, Request, Response } from 'express';
import multer from 'multer';
import crypto from 'crypto';
import { authenticate, requireAdminRole } from '../../middleware/auth';
import { nfcCardCreateSchema, nfcCardUpdateSchema } from '../../schemas/nfcCardSchemas';
import { logAdminAction } from '../../services/account/auditLogService';
import { deleteManagedImage, uploadImage } from '../../services/integrations/imageStorage';
import { BunnyStorageUploadError } from '../../services/integrations/bunnyStorage';
import { clearCardPhoto, createCard, deleteCard, getCard, listCards, rotateToken, setCardPhoto, updateCard } from '../../services/nfcCards/cardService';
import { UnsupportedPhotoError, processCardPhoto } from '../../services/nfcCards/photo';
import { qrPng, qrSvg } from '../../services/nfcCards/qr';
import { asciiName } from '../../services/nfcCards/vcard';

const router = Router();
router.use(authenticate, requireAdminRole('SUPER_ADMIN', 'MANAGER'));

const TARGET = 'NfcBusinessCard';
const notFound = (res: Response) => res.status(404).json({ message: 'Card not found.' });

router.get('/', async (_req: Request, res: Response) => {
  res.json({ data: await listCards() });
});

router.post('/', async (req: Request, res: Response) => {
  const parsed = nfcCardCreateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  const card = await createCard(parsed.data, req.user!.id);
  await logAdminAction({ action: 'nfc-card.create', targetType: TARGET, targetId: card.id, performedById: req.user!.id });
  res.status(201).json({ data: card });
});

router.get('/:id', async (req: Request, res: Response) => {
  const card = await getCard(req.params.id);
  if (!card) return notFound(res);
  res.json({ data: card });
});

router.put('/:id', async (req: Request, res: Response) => {
  const parsed = nfcCardUpdateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  const updated = await updateCard(req.params.id, parsed.data);
  if (!updated) return notFound(res);
  const { card, wasActive } = updated;
  // Switching a card on/off is the security-relevant edit (lost card, person left): give it its own audit entry, but only when
  // the status really changed (the editor sends the whole form, isActive included, on every save).
  const action = card.isActive === wasActive ? 'nfc-card.update' : card.isActive ? 'nfc-card.activate' : 'nfc-card.deactivate';
  await logAdminAction({ action, targetType: TARGET, targetId: card.id, performedById: req.user!.id });
  res.json({ data: card });
});

router.delete('/:id', async (req: Request, res: Response) => {
  const removed = await deleteCard(req.params.id);
  if (!removed) return notFound(res);
  if (removed.avatarUrl) deleteManagedImage(removed.avatarUrl).catch(() => {});
  await logAdminAction({ action: 'nfc-card.delete', targetType: TARGET, targetId: req.params.id, performedById: req.user!.id });
  res.status(204).send();
});

router.post('/:id/rotate-token', async (req: Request, res: Response) => {
  const card = await rotateToken(req.params.id);
  if (!card) return notFound(res);
  // The audit entry records THAT it was rotated, never a token value.
  await logAdminAction({ action: 'nfc-card.rotate-token', targetType: TARGET, targetId: card.id, performedById: req.user!.id });
  res.json({ data: card });
});

// --- Photo: buffered in memory (max 10 MB), processed by sharp, stored like every other managed image. SVG is refused on purpose. ---
const PHOTO_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const photoUpload = multer({
  storage: multer.memoryStorage(),
  fileFilter: (_req: Request, file: Express.Multer.File, cb: multer.FileFilterCallback) => {
    if (PHOTO_TYPES.has(file.mimetype.toLowerCase())) cb(null, true);
    else cb(new Error('Upload a JPG, PNG or WebP photo (iPhone HEIC: export it as JPG first).'));
  },
  limits: { fileSize: 10 * 1024 * 1024 },
});

router.post(
  '/:id/photo',
  (req: Request, res: Response, next) => {
    photoUpload.single('photo')(req, res, (err: unknown) => {
      if (!err) return next();
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({ message: 'The photo exceeds 10 MB. Please choose a smaller file.' });
      }
      return res.status(400).json({ message: err instanceof Error ? err.message : 'Upload a JPG, PNG or WebP photo.' });
    });
  },
  async (req: Request, res: Response) => {
    if (!req.file) return res.status(400).json({ message: 'No file was selected.' });
    if (!(await getCard(req.params.id))) return notFound(res);

    let processed;
    try {
      processed = await processCardPhoto(req.file.buffer);
    } catch (err) {
      return res.status(400).json({ message: err instanceof UnsupportedPhotoError ? err.message : 'This file could not be read as an image.' });
    }
    let avatarUrl: string;
    try {
      avatarUrl = await uploadImage({
        buffer: processed.display,
        mimetype: 'image/webp',
        folderName: 'nfc-cards',
        filename: `nfc-card-${Date.now()}-${crypto.randomUUID()}.webp`,
      });
    } catch (err) {
      const message = err instanceof BunnyStorageUploadError ? err.message : 'Photo upload failed. Please try again.';
      return res.status(500).json({ message });
    }
    let saved;
    try {
      saved = await setCardPhoto(req.params.id, avatarUrl, processed.vcardJpeg);
    } catch (err) {
      deleteManagedImage(avatarUrl).catch(() => {}); // the file is already stored: do not leave it orphaned
      throw err;
    }
    if (!saved) {
      deleteManagedImage(avatarUrl).catch(() => {});
      return notFound(res);
    }
    if (saved.previousAvatarUrl) deleteManagedImage(saved.previousAvatarUrl).catch(() => {});
    await logAdminAction({ action: 'nfc-card.photo', targetType: TARGET, targetId: req.params.id, performedById: req.user!.id });
    res.json({ data: saved.card });
  }
);

router.delete('/:id/photo', async (req: Request, res: Response) => {
  const cleared = await clearCardPhoto(req.params.id);
  if (!cleared) return notFound(res);
  if (cleared.previousAvatarUrl) deleteManagedImage(cleared.previousAvatarUrl).catch(() => {});
  await logAdminAction({ action: 'nfc-card.photo-remove', targetType: TARGET, targetId: req.params.id, performedById: req.user!.id });
  res.json({ data: cleared.card });
});

router.get('/:id/qr', async (req: Request, res: Response) => {
  const card = await getCard(req.params.id);
  if (!card) return notFound(res);
  const base = `${asciiName(card.fullName) || 'CDC_Card'}_QR`;
  if (req.query.format === 'svg') {
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${base}.svg"`);
    return res.send(await qrSvg(card.nfcUrl));
  }
  const size = Number(req.query.size);
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Content-Disposition', `attachment; filename="${base}.png"`);
  res.send(await qrPng(card.nfcUrl, Number.isFinite(size) && size > 0 ? size : 1024));
});

export default router;
