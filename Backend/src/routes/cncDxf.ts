/**
 * Express router mounted at `/api/cnc-dxf` (see server.ts): Photo to CNC DXF.
 * Endpoints (multipart: `photo` + the settings as fields):
 *   POST /preview      - watermarked-or-clean live SVG preview, no file to download. The free demo (trial) gets ONE, watermarked.
 *   POST /generate     - the .dxf + .svg of a standard server-side vectorisation (1 credit for holders of the paid pass)
 *   POST /generate-ai  - the same from an AI-drawn portrait stencil (5 credits); needs `consent=true` because the photo is sent to the AI provider
 * Logic: services/cncDxf/. Access, trial and credits: requireDigitalToolAccess('cnc-dxf', ...). A photo is never stored.
 */
import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { authenticate, requireApproved } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { multerErrorHandler } from '../middleware/productUploads';
import { requireDigitalToolAccess } from '../services/marketplace/digitalToolAccessService';
import { AiStencilUnavailableError, DrawingTooComplexError, InvalidImageError, aiStencilImage, toDxf, toSvg, vectorizeImage } from '../services/cncDxf';
import { LIMITS, normalizeParams, type CncParams } from '../services/cncDxf/types';

const router = Router();
router.use(authenticate, requireApproved);

const ACCEPTED = new Set(['image/jpeg', 'image/png', 'image/webp']);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: LIMITS.maxUploadBytes, files: 1 },
  fileFilter: (_req, file, cb) => (ACCEPTED.has(file.mimetype) ? cb(null, true) : cb(new Error('Use a JPG, PNG or WebP picture.'))),
});

const previewLimit = rateLimit({ windowMs: 60 * 1000, max: 40, message: 'Too many previews. Please wait a moment.', keyGenerator: (req) => req.user?.id ?? req.ip ?? 'anon' });
const generateLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 30, message: 'Too many files. Please wait a few minutes.', keyGenerator: (req) => req.user?.id ?? req.ip ?? 'anon' });
const aiLimit = rateLimit({ windowMs: 60 * 60 * 1000, max: 12, message: 'Too many AI stencils this hour. Please try again later.', keyGenerator: (req) => req.user?.id ?? req.ip ?? 'anon' });

// Parses the upload and validates the form BEFORE access is metered, so a bad form never spends a trial preview or credits.
function parseForm(req: Request, res: Response, next: NextFunction) {
  upload.single('photo')(req, res, (err: unknown) => multerErrorHandler(req, res, err, () => {
    if (!req.file) return res.status(400).json({ code: 'NO_PHOTO', message: 'Choose a photo first.' });
    const parsed = normalizeParams(req.body ?? {});
    if (!parsed.ok) return res.status(400).json({ code: 'VALIDATION', message: parsed.message });
    res.locals.cnc = parsed.value;
    next();
  }));
}

function requireConsent(req: Request, res: Response, next: NextFunction) {
  if (String(req.body?.consent) !== 'true') return res.status(400).json({ code: 'CONSENT_REQUIRED', message: 'Confirm that you may use this photo and that it is sent to the AI service.' });
  next();
}

function handleError(err: unknown, res: Response) {
  if (err instanceof InvalidImageError) return res.status(422).json({ code: 'INVALID_IMAGE', message: err.message });
  if (err instanceof DrawingTooComplexError) return res.status(422).json({ code: 'TOO_COMPLEX', message: err.message });
  if (err instanceof AiStencilUnavailableError) return res.status(501).json({ code: 'AI_UNAVAILABLE', message: err.message });
  throw err;
}

function filename(params: CncParams, ext: string): string {
  return `portrait-${params.preset === 'WOOD_CUT' ? 'wood' : 'leather'}-${Math.round(params.widthMm)}mm.${ext}`;
}

function filePayload(drawing: Awaited<ReturnType<typeof vectorizeImage>>, params: CncParams) {
  return { dxf: toDxf(drawing), svg: toSvg(drawing), widthMm: drawing.widthMm, heightMm: drawing.heightMm, stats: drawing.stats, filenames: { dxf: filename(params, 'dxf'), svg: filename(params, 'svg') } };
}

router.post('/preview', previewLimit, parseForm, requireDigitalToolAccess('cnc-dxf', { meter: 1 }), async (req: Request, res: Response) => {
  const params = res.locals.cnc as CncParams;
  // The free demo (trial) shows the result with a watermark; anyone with real access sees it clean.
  const watermarked = res.locals.toolAccess?.source === 'TRIAL';
  try {
    const drawing = await vectorizeImage(req.file!.buffer, params, { preview: true });
    res.json({ data: { svg: toSvg(drawing, { watermark: watermarked }), widthMm: drawing.widthMm, heightMm: drawing.heightMm, stats: drawing.stats, watermarked } });
  } catch (err) {
    handleError(err, res);
  }
});

// The files are for people who have the tool, not for the free demo: a trial user gets 403 (nothing is charged).
function noFilesForTrial(_req: Request, res: Response, next: NextFunction) {
  if (res.locals.toolAccess?.source === 'TRIAL') return res.status(403).json({ code: 'TRIAL_NO_DOWNLOAD', message: 'The free demo shows a watermarked preview only. Get access to download the .dxf file.' });
  next();
}

router.post('/generate', generateLimit, parseForm, requireDigitalToolAccess('cnc-dxf', { credits: 'cnc-dxf.vector' }), noFilesForTrial, async (req: Request, res: Response) => {
  const params = res.locals.cnc as CncParams;
  try {
    res.json({ data: filePayload(await vectorizeImage(req.file!.buffer, params), params) });
  } catch (err) {
    handleError(err, res);
  }
});

router.post('/generate-ai', aiLimit, parseForm, requireConsent, requireDigitalToolAccess('cnc-dxf', { credits: 'cnc-dxf.ai-portrait' }), noFilesForTrial, async (req: Request, res: Response) => {
  const params = res.locals.cnc as CncParams;
  try {
    const stencil = await aiStencilImage(req.file!.buffer, req.file!.mimetype);
    res.json({ data: { ...filePayload(await vectorizeImage(stencil, params), params), ai: true } });
  } catch (err) {
    handleError(err, res);
  }
});

export default router;
