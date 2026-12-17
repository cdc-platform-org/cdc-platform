/**
 * Express router mounted at `/api/qr-uploads` (see server.ts). Any signed-in, not-banned user.
 * Endpoints (multipart field "file"):
 *   POST /image      PNG / JPEG / WebP          -> { data: { url } }  (re-encoded to WebP by uploadImage; must decode)
 *   POST /document   PDF / DOCX / PPTX / XLSX   -> { data: { url } }
 *   POST /video      MP4 / MOV / WebM           -> { data: { url } }  (plan or admin only: 402 PLAN_REQUIRED otherwise)
 * Size and storage limits depend on the account's tier (services/qrUploads/qrLimits.ts): free = photo/document up to 10 MB, 20 MB
 * stored; plan/admin = photo 10, document 25, video 50 MB, 200 MB stored. Plus a daily limit (QR_DAILY_UPLOAD_LIMIT, default 50).
 * The returned url is the counted short link (/q/<publicId>, routes/qrFiles.ts), never the CDN url: the monthly traffic cap only
 * works if the QR goes through it. Every upload is recorded (services/qrUploads/qrUploadRecords.ts); admins can take files down.
 * Safety: the type comes from the file BYTES (never the client Content-Type or name); the stored name is generated here
 * (kind-timestamp-uuid.ext), the original name is never used; uploads are rate limited per user.
 */
import { Router, Request, Response } from 'express';
import multer from 'multer';
import crypto from 'crypto';
import { authenticate, requireNotBannedOrDeleted } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import sharp from 'sharp';
import { deleteManagedImage, uploadImageWithSize } from '../services/integrations/imageStorage';
import { qrDailyUploadLimit, recordQrUpload, uploadsInLast24h, usedQrBytes } from '../services/qrUploads/qrUploadRecords';
import { QR_TIER_LIMITS, qrTierOf, type QrUploadKind } from '../services/qrUploads/qrLimits';
import { newQrPublicId, qrShortLink } from '../services/qrUploads/qrTraffic';
import { sniffDocumentMime, sniffImageMime, sniffVideoMime } from '../services/storage/mediaSniff';

const router = Router();
const MB = 1024 * 1024;

export type { QrUploadKind };

export const QR_UPLOAD_KINDS: Record<QrUploadKind, { sniff: (b: Buffer) => string | null; error: string }> = {
  image: { sniff: sniffImageMime, error: 'Only PNG, JPG or WebP images are allowed.' },
  document: { sniff: sniffDocumentMime, error: 'Only PDF, DOCX, PPTX or XLSX documents are allowed.' },
  video: { sniff: sniffVideoMime, error: 'Only MP4, MOV or WebM videos are allowed.' },
};

export const QR_UPLOAD_EXT: Record<string, string> = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp',
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm',
};

router.use(authenticate, requireNotBannedOrDeleted);
router.use(rateLimit({
  windowMs: 60 * 60 * 1000, max: 30, message: 'Too many uploads. Please try again later.',
  keyGenerator: (req) => req.user?.id ?? req.ip ?? 'unknown',
}));

router.post('/:kind', async (req: Request, res: Response) => {
  const kind = req.params.kind as QrUploadKind;
  const spec = Object.prototype.hasOwnProperty.call(QR_UPLOAD_KINDS, kind) ? QR_UPLOAD_KINDS[kind] : null;
  if (!spec) return res.status(404).json({ message: 'Unknown upload type.' });
  const userId = req.user!.id;
  const limits = QR_TIER_LIMITS[await qrTierOf(userId)];
  const maxMb = limits.maxMb[kind];
  // Refused before the body is read, so a free account cannot even stream a video in.
  if (!maxMb) return res.status(402).json({ code: 'PLAN_REQUIRED', message: 'Video upload is part of the paid plan.' });

  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: maxMb * MB, files: 1, fields: 0, parts: 1, fieldNameSize: 20 } });
  upload.single('file')(req, res, async (err: unknown) => {
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ message: `The file exceeds ${maxMb} MB.` });
    if (err) return res.status(400).json({ message: 'The upload could not be read.' });
    if (!req.file) return res.status(400).json({ message: 'No file was selected.' });
    const mime = spec.sniff(req.file.buffer);
    if (!mime) return res.status(400).json({ message: spec.error });
    // A real photo must decode: the magic bytes alone would let 8 bytes + junk through (uploadImage stores the original if re-encoding fails).
    if (kind === 'image') {
      try { await sharp(req.file.buffer, { failOn: 'error' }).metadata(); } catch { return res.status(400).json({ message: spec.error }); }
    }
    if ((await uploadsInLast24h(userId)) >= qrDailyUploadLimit()) {
      return res.status(429).json({ message: 'Daily upload limit reached. Please try again tomorrow.' });
    }
    if ((await usedQrBytes(userId)) + req.file.buffer.length > limits.quotaBytes) {
      return res.status(413).json({ code: 'STORAGE_LIMIT', message: `Storage limit reached (${limits.quotaBytes / MB} MB per account). Contact support to free up space.` });
    }
    const filename = `${kind}-${Date.now()}-${crypto.randomUUID()}.${QR_UPLOAD_EXT[mime]}`;
    const publicId = newQrPublicId();
    let url: string | null = null;
    try {
      // The quota check above used the upload's size (an upper bound); the record keeps what was stored (a photo becomes a smaller
      // WebP), because every counted open of the short link adds sizeBytes to the owner's monthly traffic.
      const stored = await uploadImageWithSize({ buffer: req.file.buffer, mimetype: mime, folderName: 'qr-uploads', filename });
      url = stored.url;
      await recordQrUpload({ userId, kind, mimeType: stored.mimetype, sizeBytes: stored.bytes, buffer: req.file.buffer, url, publicId });
      return res.status(201).json({ data: { url: qrShortLink(publicId) } });
    } catch (e) {
      if (url) await deleteManagedImage(url); // stored but not recorded: never leave a file nobody can find or take down
      console.error('[qrUploads] upload failed:', e instanceof Error ? e.message : e);
      return res.status(500).json({ message: 'Upload failed. Please try again.' });
    }
  });
});

export default router;
