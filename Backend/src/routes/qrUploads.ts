/**
 * Express router mounted at `/api/qr-uploads` (see server.ts). Any signed-in, not-banned user.
 * Endpoints (multipart field "file"):
 *   POST /image      PNG / JPEG / WebP up to 10 MB          -> { data: { url } }  (re-encoded to WebP by uploadImage; must decode)
 *   POST /document   PDF / DOCX / PPTX / XLSX up to 25 MB   -> { data: { url } }
 *   POST /video      MP4 / MOV / WebM up to 50 MB           -> { data: { url } }
 * The result is a public CDN URL (Bunny, or local /uploads fallback) that the QR generator turns into a code.
 * Every upload is recorded (services/qrUploads/qrUploadRecords.ts) and counts against a 200 MB per-account quota and a daily limit
 * (QR_DAILY_UPLOAD_LIMIT, default 50 per rolling 24 h); admins can take files down.
 * Safety: the type comes from the file BYTES (never the client Content-Type or name); the stored name is generated here
 * (kind-timestamp-uuid.ext), the original name is never used; uploads are rate limited per user.
 */
import { Router, Request, Response } from 'express';
import multer from 'multer';
import crypto from 'crypto';
import { authenticate, requireNotBannedOrDeleted } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import sharp from 'sharp';
import { deleteManagedImage, uploadImage } from '../services/integrations/imageStorage';
import { QR_USER_QUOTA_BYTES, qrDailyUploadLimit, recordQrUpload, uploadsInLast24h, usedQrBytes } from '../services/qrUploads/qrUploadRecords';
import { sniffDocumentMime, sniffImageMime, sniffVideoMime } from '../services/storage/mediaSniff';

const router = Router();
const MB = 1024 * 1024;

export type QrUploadKind = 'image' | 'document' | 'video';

export const QR_UPLOAD_KINDS: Record<QrUploadKind, { maxMb: number; sniff: (b: Buffer) => string | null; error: string }> = {
  image: { maxMb: 10, sniff: sniffImageMime, error: 'Only PNG, JPG or WebP images are allowed.' },
  document: { maxMb: 25, sniff: sniffDocumentMime, error: 'Only PDF, DOCX, PPTX or XLSX documents are allowed.' },
  video: { maxMb: 50, sniff: sniffVideoMime, error: 'Only MP4, MOV or WebM videos are allowed.' },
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

router.post('/:kind', (req: Request, res: Response) => {
  const kind = req.params.kind as QrUploadKind;
  const spec = Object.prototype.hasOwnProperty.call(QR_UPLOAD_KINDS, kind) ? QR_UPLOAD_KINDS[kind] : null;
  if (!spec) return res.status(404).json({ message: 'Unknown upload type.' });
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: spec.maxMb * MB, files: 1, fields: 0, parts: 1, fieldNameSize: 20 } });
  upload.single('file')(req, res, async (err: unknown) => {
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ message: `The file exceeds ${spec.maxMb} MB.` });
    if (err) return res.status(400).json({ message: 'The upload could not be read.' });
    if (!req.file) return res.status(400).json({ message: 'No file was selected.' });
    const mime = spec.sniff(req.file.buffer);
    if (!mime) return res.status(400).json({ message: spec.error });
    // A real photo must decode: the magic bytes alone would let 8 bytes + junk through (uploadImage stores the original if re-encoding fails).
    if (kind === 'image') {
      try { await sharp(req.file.buffer, { failOn: 'error' }).metadata(); } catch { return res.status(400).json({ message: spec.error }); }
    }
    if ((await uploadsInLast24h(req.user!.id)) >= qrDailyUploadLimit()) {
      return res.status(429).json({ message: 'Daily upload limit reached. Please try again tomorrow.' });
    }
    if ((await usedQrBytes(req.user!.id)) + req.file.buffer.length > QR_USER_QUOTA_BYTES) {
      return res.status(413).json({ message: `Storage limit reached (${QR_USER_QUOTA_BYTES / MB} MB per account). Contact support to free up space.` });
    }
    const filename = `${kind}-${Date.now()}-${crypto.randomUUID()}.${QR_UPLOAD_EXT[mime]}`;
    let url: string | null = null;
    try {
      url = await uploadImage({ buffer: req.file.buffer, mimetype: mime, folderName: 'qr-uploads', filename });
      await recordQrUpload({ userId: req.user!.id, kind, mimeType: mime, buffer: req.file.buffer, url });
      return res.status(201).json({ data: { url } });
    } catch (e) {
      if (url) await deleteManagedImage(url); // stored but not recorded: never leave a file nobody can find or take down
      console.error('[qrUploads] upload failed:', e instanceof Error ? e.message : e);
      return res.status(500).json({ message: 'Upload failed. Please try again.' });
    }
  });
});

export default router;
