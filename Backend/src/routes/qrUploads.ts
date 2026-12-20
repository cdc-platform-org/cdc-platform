/**
 * Express router mounted at `/api/qr-uploads` (see server.ts). Any signed-in, not-banned user.
 * Endpoints:
 *   POST /images-to-pdf  multipart "images" (1..N photos, in page order) + optional "title"
 *                        -> 201 { data: { url, viewerUrl, publicId, brandingRemoved, pages, sizeBytes } }
 *                        Photos -> PDF: N = 5 on the free tier (more = 403 PLAN_LIMIT_IMAGES), 30 with a plan or as admin (more = 400
 *                        TOO_MANY_IMAGES); each photo up to the tier's image size, the whole upload up to pdfImages.maxTotalMb.
 *                        After the launch promo a free account gets 402 PLAN_REQUIRED (only link codes stay free, qrLimits.ts).
 *                        The PDF is built by services/qrUploads/imagesToPdf.ts and stored like an uploaded document, together with
 *                        its pages as web images for the photo viewer (viewerUrl = <site>/qr/<publicId>, what the QR should hold).
 *   POST /image          PNG / JPEG / WebP          -> { data: { url, viewerUrl, publicId, brandingRemoved } }  (re-encoded to WebP; must decode)
 *   POST /document       PDF / DOCX / PPTX / XLSX   -> { data: { url } }
 *   POST /video          MP4 / MOV / WebM           -> { data: { url } }  (plan or admin only: 402 PLAN_REQUIRED otherwise)
 *   (photo and document: also 402 PLAN_REQUIRED for a free account once the launch promo is over)
 *   (multipart field "file" for the three single-file endpoints; documents and videos get viewerUrl null)
 *   PATCH /:publicId/branding  { removed: boolean } -> { data: { publicId, brandingRemoved } }  the owner's switch for the CDC corner
 *                        button on the photo viewer; removing needs a paid QR plan (402 PREMIUM_REQUIRED, also during the promo),
 *                        someone else's / unknown file = 404. Rules: services/qrUploads/qrBranding.ts.
 * Size and storage limits depend on the account's tier and the promo (services/qrUploads/qrLimits.ts qrUploadLimits): free = photo/document
 * up to 10 MB, 20 MB stored, during the promo only; plan/admin = photo 10, document 25, video 50 MB, 200 MB stored. Plus a daily limit (QR_DAILY_UPLOAD_LIMIT, default 50).
 * The returned url is the counted short link (/q/<publicId>, routes/qrFiles.ts), never the CDN url: the monthly traffic cap only
 * works if the QR goes through it. Every upload is recorded (services/qrUploads/qrStore.ts); admins can take files down.
 * Safety: the type comes from the file BYTES (never the client Content-Type or name); the stored name is generated
 * (kind-timestamp-uuid.ext), the original name is never used; uploads are rate limited per user.
 */
import { Router, Request, Response } from 'express';
import multer from 'multer';
import sharp from 'sharp';
import { authenticate, requireNotBannedOrDeleted } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { QR_TIER_LIMITS, qrTierOf, qrUploadLimits, type QrUploadKind } from '../services/qrUploads/qrLimits';
import { qrStoreRefusal, storeQrFile } from '../services/qrUploads/qrStore';
import { acquirePdfBuildSlot, buildPdfWithPages, cleanPdfTitle, PdfImageError, type PdfPageImage } from '../services/qrUploads/imagesToPdf';
import { setQrBranding } from '../services/qrUploads/qrBranding';
import { sniffDocumentMime, sniffImageMime, sniffVideoMime } from '../services/storage/mediaSniff';
import { qrBrandingSchema } from '../schemas/qrSchemas';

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

const byUser = (req: Request) => req.user?.id ?? req.ip ?? 'unknown';

const PLAN_REQUIRED_MESSAGE: Record<QrUploadKind, string> = {
  image: 'Photo QR codes are part of the paid plan. Link QR codes stay free.',
  document: 'Document QR codes are part of the paid plan. Link QR codes stay free.',
  video: 'Video upload is part of the paid plan.',
};

router.use(authenticate, requireNotBannedOrDeleted);

// Registered before the upload rate limit below: switching the CDC button does not use up uploads (it has its own limit).
const brandingRateLimit = rateLimit({ windowMs: 60 * 60 * 1000, max: 120, message: 'Too many changes. Please try again later.', keyGenerator: byUser });
router.patch('/:publicId/branding', brandingRateLimit, async (req: Request, res: Response) => {
  const body = qrBrandingSchema.safeParse(req.body);
  if (!body.success) return res.status(400).json({ message: 'Send { removed: true | false }.' });
  const result = await setQrBranding(req.user!.id, req.params.publicId, body.data.removed);
  if (result.ok) return res.json({ data: { publicId: req.params.publicId, brandingRemoved: result.brandingRemoved } });
  if (result.code === 'PREMIUM_REQUIRED') {
    return res.status(402).json({ code: 'PREMIUM_REQUIRED', message: 'Removing the CDC button is part of the paid plan.' });
  }
  return res.status(404).json({ message: 'QR file not found.' });
});

router.use(rateLimit({ windowMs: 60 * 60 * 1000, max: 30, message: 'Too many uploads. Please try again later.', keyGenerator: byUser }));

// Photos -> PDF. Building holds every photo in memory and keeps sharp busy, so besides the hourly limit an account builds one PDF at a
// time, and the whole process at most PDF_MAX_PARALLEL_BUILDS (acquirePdfBuildSlot, taken before the upload is read). The account lock
// remembers when it was taken: an entry older than PDF_LOCK_STALE_MS is ignored, so a request that hangs can never lock the account out
// for good (the client's own timeout is 5 minutes). Lock and slot are given back when the handler ends or the connection closes.
const pdfRateLimit = rateLimit({ windowMs: 60 * 60 * 1000, max: 20, message: 'Too many PDFs. Please try again later.', keyGenerator: byUser });
const PDF_LOCK_STALE_MS = 10 * 60 * 1000;
const pdfBuildsInProgress = new Map<string, number>();

router.post('/images-to-pdf', pdfRateLimit, async (req: Request, res: Response) => {
  const userId = req.user!.id;
  const tier = await qrTierOf(userId);
  const limits = qrUploadLimits(tier);
  // A free account after the promo: refused before the body is read (Photos -> PDF is a photo code, part of the plan).
  if (!limits.maxMb.image || limits.pdfImages.maxImages < 1) {
    return res.status(402).json({ code: 'PLAN_REQUIRED', message: PLAN_REQUIRED_MESSAGE.image });
  }
  const { maxImages, maxTotalMb } = limits.pdfImages;
  const maxImageMb = limits.maxMb.image;
  // Node ends a body at its Content-Length, so this caps what multer can buffer in memory. A body without a length (chunked) is refused.
  const declared = Number(req.headers['content-length']);
  if (!Number.isFinite(declared) || declared <= 0) return res.status(411).json({ message: 'The upload could not be read.' });
  if (declared > maxTotalMb * MB + MB) {
    return res.status(413).json({ code: 'PDF_UPLOAD_TOO_LARGE', maxTotalMb, message: `The photos together exceed ${maxTotalMb} MB.` });
  }
  const lockedAt = pdfBuildsInProgress.get(userId);
  if (lockedAt !== undefined && Date.now() - lockedAt < PDF_LOCK_STALE_MS) {
    return res.status(429).json({ code: 'PDF_IN_PROGRESS', message: 'A PDF is already being created. Please wait.' });
  }
  if (req.destroyed) return;

  const lockToken = Date.now();
  pdfBuildsInProgress.set(userId, lockToken);
  let releaseSlot: (() => void) | null = null;
  let finished = false;
  let parsed = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    releaseSlot?.();
    // Only our own entry: a request that took over a stale lock keeps its lock.
    if (pdfBuildsInProgress.get(userId) === lockToken) pdfBuildsInProgress.delete(userId);
  };
  // A closed connection frees lock and slot while waiting or reading the upload (the waits that could hang); once the photos are read
  // the build runs to its end (each decode has a time limit) and the finally below frees them, so the slot count stays true.
  res.once('close', () => { if (!parsed) finish(); });
  try {
    const slot = await acquirePdfBuildSlot();
    if (!slot) return res.status(503).json({ code: 'PDF_BUSY', message: 'Many PDFs are being created right now. Please try again in a minute.' });
    if (finished) { slot(); return; } // the connection closed while waiting for a slot
    releaseSlot = slot;
    // A full account is refused before its photos are read and processed (storeQrFile checks again with the real size).
    const refusal = await qrStoreRefusal(userId, limits.quotaBytes, 1);
    if (refusal) return res.status(refusal.status).json(refusal.body);
    // The client left during the waits above: multer would wait forever on a dead stream, so stop here (no await until multer).
    if (req.destroyed) return;

    // files: maxImages makes busboy stop at the first photo over the tier's count (LIMIT_FILE_COUNT); parts leaves room for the title
    // field so that the count, not the part limit, is what trips.
    const upload = multer({
      storage: multer.memoryStorage(),
      limits: { fileSize: maxImageMb * MB, files: maxImages, fields: 1, fieldSize: 2048, parts: maxImages + 2, fieldNameSize: 20 },
    }).array('images');
    const parseError = await new Promise<unknown>((resolve) => upload(req, res, (err: unknown) => resolve(err)));
    parsed = true;
    if (finished) return; // the connection closed while the photos were being read
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];

    const tooMany = (parseError instanceof multer.MulterError && parseError.code === 'LIMIT_FILE_COUNT') || files.length > maxImages;
    if (tooMany && tier === 'free') {
      const planMax = QR_TIER_LIMITS.plan.pdfImages.maxImages;
      return res.status(403).json({
        code: 'PLAN_LIMIT_IMAGES', tier, maxImages, planMaxImages: planMax,
        message: `Free accounts can combine up to ${maxImages} photos into one PDF. Choose a plan for up to ${planMax}.`,
      });
    }
    if (tooMany) return res.status(400).json({ code: 'TOO_MANY_IMAGES', maxImages, message: `Up to ${maxImages} photos fit in one PDF.` });
    if (parseError instanceof multer.MulterError && parseError.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ code: 'IMAGE_TOO_LARGE', maxMb: maxImageMb, message: `Each photo must be ${maxImageMb} MB or smaller.` });
    }
    if (parseError) return res.status(400).json({ message: 'The upload could not be read.' });
    if (files.length === 0) return res.status(400).json({ code: 'NO_IMAGES', message: 'Add at least one photo.' });

    const invalid = files.findIndex((f) => !sniffImageMime(f.buffer));
    if (invalid !== -1) return res.status(400).json({ code: 'INVALID_IMAGE', index: invalid, message: QR_UPLOAD_KINDS.image.error });

    const title = cleanPdfTitle(req.body?.title);
    let pdf: Buffer;
    let pages: PdfPageImage[];
    try {
      ({ pdf, pages } = await buildPdfWithPages(files.map((f) => f.buffer), { title }));
    } catch (e) {
      if (e instanceof PdfImageError) return res.status(400).json({ code: 'INVALID_IMAGE', index: e.index, message: QR_UPLOAD_KINDS.image.error });
      throw e;
    }
    const maxPdfMb = limits.maxMb.document ?? 10;
    if (pdf.length > maxPdfMb * MB) {
      return res.status(413).json({ code: 'PDF_TOO_LARGE', maxMb: maxPdfMb, message: `The PDF would exceed ${maxPdfMb} MB. Use fewer photos.` });
    }
    // A paying account's QR starts without the CDC corner button (services/qrUploads/qrBranding.ts).
    const stored = await storeQrFile({
      userId, kind: 'document', buffer: pdf, mime: 'application/pdf', ext: 'pdf', quotaBytes: limits.quotaBytes,
      pages: pages.map((p) => ({ buffer: p.jpeg, width: p.width, height: p.height })), title, brandingRemoved: tier !== 'free',
    });
    if (!stored.ok) return res.status(stored.status).json(stored.body);
    const { url, viewerUrl, publicId, brandingRemoved, sizeBytes } = stored;
    return res.status(201).json({ data: { url, viewerUrl, publicId, brandingRemoved, pages: files.length, sizeBytes } });
  } finally {
    finish();
  }
});

router.post('/:kind', async (req: Request, res: Response) => {
  const kind = req.params.kind as QrUploadKind;
  const spec = Object.prototype.hasOwnProperty.call(QR_UPLOAD_KINDS, kind) ? QR_UPLOAD_KINDS[kind] : null;
  if (!spec) return res.status(404).json({ message: 'Unknown upload type.' });
  const userId = req.user!.id;
  const tier = await qrTierOf(userId);
  const limits = qrUploadLimits(tier);
  const maxMb = limits.maxMb[kind];
  // Refused before the body is read, so a free account cannot even stream a video in (nor, after the promo, a photo or document).
  if (!maxMb) return res.status(402).json({ code: 'PLAN_REQUIRED', message: PLAN_REQUIRED_MESSAGE[kind] });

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
    const stored = await storeQrFile({ userId, kind, buffer: req.file.buffer, mime, ext: QR_UPLOAD_EXT[mime], quotaBytes: limits.quotaBytes, brandingRemoved: tier !== 'free' });
    if (!stored.ok) return res.status(stored.status).json(stored.body);
    return res.status(201).json({ data: { url: stored.url, viewerUrl: stored.viewerUrl, publicId: stored.publicId, brandingRemoved: stored.brandingRemoved } });
  });
});

export default router;
