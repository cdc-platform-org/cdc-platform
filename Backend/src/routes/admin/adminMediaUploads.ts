/**
 * Express router mounted at `/api/admin/media` (see server.ts). SUPER_ADMIN / MANAGER only.
 * Endpoints:
 *   POST /image   multipart "image" (PNG, JPEG, WebP, up to 10 MB) -> { data: { url } }  (main banners, QR generator)
 *   POST /video   multipart "video" (MP4, WebM, up to 100 MB)       -> { data: { url } }  (QR generator)
 * Files go to Bunny Storage (public CDN URL), or the local /uploads fallback when Bunny is not configured.
 * The format is checked from the file bytes, not from the client-sent Content-Type.
 */
import { Router, Request, Response } from 'express';
import multer from 'multer';
import crypto from 'crypto';
import { authenticate, requireAdminRole } from '../../middleware/auth';
import { rateLimit } from '../../middleware/rateLimit';
import { uploadImage } from '../../services/integrations/imageStorage';
import { BunnyStorageUploadError } from '../../services/integrations/bunnyStorage';
import { sniffImageMime, sniffVideoMime } from '../../services/storage/mediaSniff';
import { logAdminAction } from '../../services/account/auditLogService';

const router = Router();
router.use(authenticate, requireAdminRole('SUPER_ADMIN', 'MANAGER'));
router.use(rateLimit({ windowMs: 60 * 60 * 1000, max: 60, message: 'Too many uploads. Please try again later.' }));

const MB = 1024 * 1024;
const imageUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * MB, files: 1 } });
const videoUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 100 * MB, files: 1 } });

function receive(upload: multer.Multer, field: string, maxMb: number) {
  return (req: Request, res: Response, next: () => void) => {
    upload.single(field)(req, res, (err: unknown) => {
      if (!err) return next();
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ message: `The file exceeds ${maxMb} MB.` });
      return res.status(400).json({ message: 'The upload could not be read.' });
    });
  };
}

const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' };

async function store(req: Request, res: Response, kind: 'image' | 'video') {
  if (!req.file) return res.status(400).json({ message: 'No file was selected.' });
  const mime = kind === 'image' ? sniffImageMime(req.file.buffer) : sniffVideoMime(req.file.buffer);
  if (!mime) return res.status(400).json({ message: kind === 'image' ? 'Only PNG, JPG or WebP images are allowed.' : 'Only MP4 or WebM videos are allowed.' });
  const filename = `${kind}-${Date.now()}-${crypto.randomUUID()}.${EXT[mime]}`;
  try {
    const url = await uploadImage({ buffer: req.file.buffer, mimetype: mime, folderName: 'admin-media', filename });
    await logAdminAction({ action: 'media.upload', targetType: 'AdminMedia', targetId: filename, performedById: req.user!.id });
    return res.status(201).json({ data: { url } });
  } catch (err) {
    return res.status(500).json({ message: err instanceof BunnyStorageUploadError ? err.message : 'Upload failed. Please try again.' });
  }
}

router.post('/image', receive(imageUpload, 'image', 10), (req, res) => store(req, res, 'image'));
router.post('/video', receive(videoUpload, 'video', 100), (req, res) => store(req, res, 'video'));

export default router;
