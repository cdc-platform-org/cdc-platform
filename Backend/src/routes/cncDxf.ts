/**
 * Express router mounted at `/api/cnc-dxf` (see server.ts): the CNC & laser studio (Photo to CNC DXF).
 * Photo tab endpoints (multipart: `photo` + the settings as fields):
 *   POST /preview      - live preview (SVG image + CAM statistics + the layer geometry used by the Pre-Flight material
 *                        view). The free demo (trial) gets ONE: a watermarked PNG and statistics, never vectors.
 *   POST /generate     - DXF R12 + DXF R2000 + SVG + a high-resolution JPG (base64, white paper) of a standard server-side vectorisation (1 credit for holders of the paid pass)
 *   POST /generate-ai  - the same from an AI-drawn portrait stencil (5 credits), plus the stencil PNG so the user can keep
 *                        tuning it with free previews; needs `consent=true` because the photo is sent to the AI provider.
 * Text & drawing tabs (JSON: { design, settings }, schemas/cncDesignSchemas.ts; settings as in the photo form):
 *   POST /text/preview, /draw/preview    - live preview, same rules as /preview (the free demo gets one watermarked PNG)
 *   POST /text/generate, /draw/generate  - the files (1 credit, like /generate)
 *   POST /sketch-ai                      - { prompt, consent, settings }: AI stencil from a description (5 credits),
 *                                          traced like /generate-ai; the stencil comes back for free re-tuning.
 * Credits are taken by the access middleware BEFORE the work and given back automatically when the answer is an error
 * (status >= 400), so a failed or unconfigured AI call (501) costs nothing.
 * Logic: services/cncDxf/. Access, trial and credits: requireDigitalToolAccess('cnc-dxf', ...). A photo is never stored.
 */
import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import sharp from 'sharp';
import { authenticate, requireApproved } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { multerErrorHandler } from '../middleware/productUploads';
import { requireDigitalToolAccess } from '../services/marketplace/digitalToolAccessService';
import { AiStencilUnavailableError, DrawingTooComplexError, EmptyDesignError, InvalidImageError, aiSketchImage, aiStencilImage, toDxf, toJpg, toLayerGeometry, toSvg, vectorizeDrawing, vectorizeImage, vectorizeText } from '../services/cncDxf';
import type { VectorDrawing } from '../services/cncDxf/types';
import { cncDrawDesignSchema, cncSketchPromptSchema, cncTextDesignSchema } from '../schemas/cncDesignSchemas';
import type { ZodTypeAny } from 'zod';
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
/** Width of the free demo's raster preview. */
const TRIAL_PREVIEW_PX = 480;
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
  if (err instanceof EmptyDesignError) return res.status(422).json({ code: 'EMPTY_DESIGN', message: err.message });
  if (err instanceof AiStencilUnavailableError) return res.status(501).json({ code: 'AI_UNAVAILABLE', message: err.message });
  throw err;
}

const PRESET_SLUG: Record<CncParams['preset'], string> = { WOOD_CUT: 'wood', LEATHER_ACRYLIC: 'leather-acrylic', METAL_PLASMA: 'metal-plasma', CNC_VCARVE: 'cnc-vcarve' };

type Kind = 'portrait' | 'text' | 'drawing' | 'sketch';

function filename(kind: Kind, params: CncParams, widthMm: number, suffix: string): string {
  return `${kind}-${PRESET_SLUG[params.preset]}-${Math.round(widthMm)}mm${suffix}`;
}

async function filePayload(drawing: VectorDrawing, params: CncParams, kind: Kind = 'portrait') {
  const w = kind === 'portrait' || kind === 'sketch' ? params.widthMm : drawing.widthMm;
  return {
    dxf: toDxf(drawing, { version: 'R2000' }),
    dxfR12: toDxf(drawing, { version: 'R12' }),
    svg: toSvg(drawing),
    // Base64 (no data: prefix): the browser decodes it for the JPG button and the .zip.
    jpg: (await toJpg(drawing)).toString('base64'),
    previewSvg: toSvg(drawing, { preview: true }),
    geometry: toLayerGeometry(drawing),
    widthMm: drawing.widthMm,
    heightMm: drawing.heightMm,
    artworkWidthMm: drawing.artworkWidthMm,
    artworkHeightMm: drawing.artworkHeightMm,
    stats: drawing.stats,
    filenames: { dxf: filename(kind, params, w, '-R2000.dxf'), dxfR12: filename(kind, params, w, '-R12.dxf'), svg: filename(kind, params, w, '.svg'), jpg: filename(kind, params, w, '.jpg') },
  };
}

/** The live preview answer: clean SVG + layer geometry, or for the free demo a watermarked PNG and no vectors. */
async function sendPreview(res: Response, drawing: VectorDrawing) {
  // The free demo (trial) shows the result with a watermark; anyone with real access sees it clean.
  const watermarked = res.locals.toolAccess?.source === 'TRIAL';
  const stats = { widthMm: drawing.widthMm, heightMm: drawing.heightMm, artworkWidthMm: drawing.artworkWidthMm, artworkHeightMm: drawing.artworkHeightMm, stats: drawing.stats };
  if (watermarked) {
    // The free demo gets a small PNG with the watermark burned in: no vectors at all, since an SVG's paths
    // (watermark or not) are as good as the file.
    const png = await sharp(Buffer.from(toSvg(drawing, { preview: true, watermark: true }))).resize({ width: TRIAL_PREVIEW_PX, withoutEnlargement: false }).png().toBuffer();
    res.json({ data: { svg: null, image: `data:image/png;base64,${png.toString('base64')}`, geometry: null, ...stats, watermarked } });
    return;
  }
  res.json({ data: { svg: toSvg(drawing, { preview: true }), image: null, geometry: toLayerGeometry(drawing), ...stats, watermarked } });
}

router.post('/preview', previewLimit, parseForm, requireDigitalToolAccess('cnc-dxf', { meter: 1 }), async (req: Request, res: Response) => {
  try {
    await sendPreview(res, await vectorizeImage(req.file!.buffer, res.locals.cnc as CncParams, { preview: true }));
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
    res.json({ data: await filePayload(await vectorizeImage(req.file!.buffer, params), params) });
  } catch (err) {
    handleError(err, res);
  }
});

router.post('/generate-ai', aiLimit, parseForm, requireConsent, requireDigitalToolAccess('cnc-dxf', { credits: 'cnc-dxf.ai-portrait' }), noFilesForTrial, async (req: Request, res: Response) => {
  const params = res.locals.cnc as CncParams;
  try {
    const stencil = await aiStencilImage(req.file!.buffer, req.file!.mimetype);
    const stencilPng = `data:image/png;base64,${stencil.toString('base64')}`;
    try {
      const drawing = await vectorizeImage(stencil, params, { kind: 'graphic' });
      // The stencil goes back to this user only (never stored): later setting changes re-trace it with free previews.
      res.json({ data: { ...(await filePayload(drawing, params)), ai: true, stencilPng } });
    } catch (err) {
      // The AI drawing was made (and paid to the provider): keep the charge and hand over the stencil, so the user
      // can lower the detail and trace it with free previews instead of paying for a new drawing.
      if (err instanceof DrawingTooComplexError || err instanceof InvalidImageError) {
        res.json({ data: { ai: true, stencilPng, traceError: err instanceof DrawingTooComplexError ? 'TOO_COMPLEX' : 'INVALID_IMAGE' } });
        return;
      }
      throw err;
    }
  } catch (err) {
    handleError(err, res);
  }
});

// ---- Text & signs / Drawing tabs (JSON bodies) ----

// Validates { design, settings } BEFORE access is metered, like parseForm does for the photo tab.
function parseDesign(schema: ZodTypeAny) {
  return (req: Request, res: Response, next: NextFunction) => {
    const design = schema.safeParse(req.body?.design);
    if (!design.success) return res.status(400).json({ code: 'VALIDATION', message: design.error.issues[0]?.message ?? 'Check the design.' });
    const settings = req.body?.settings && typeof req.body.settings === 'object' ? req.body.settings : {};
    const parsed = normalizeParams(settings);
    if (!parsed.ok) return res.status(400).json({ code: 'VALIDATION', message: parsed.message });
    res.locals.cnc = parsed.value;
    res.locals.design = design.data;
    next();
  };
}

const DESIGN_TABS = [
  { path: 'text', schema: cncTextDesignSchema, build: vectorizeText, kind: 'text' as const },
  { path: 'draw', schema: cncDrawDesignSchema, build: vectorizeDrawing, kind: 'drawing' as const },
];

for (const tab of DESIGN_TABS) {
  const build = tab.build as (design: unknown, params: CncParams, options?: { preview?: boolean }) => VectorDrawing;
  router.post(`/${tab.path}/preview`, previewLimit, parseDesign(tab.schema), requireDigitalToolAccess('cnc-dxf', { meter: 1 }), async (_req: Request, res: Response) => {
    try {
      await sendPreview(res, build(res.locals.design, res.locals.cnc as CncParams, { preview: true }));
    } catch (err) {
      handleError(err, res);
    }
  });
  router.post(`/${tab.path}/generate`, generateLimit, parseDesign(tab.schema), requireDigitalToolAccess('cnc-dxf', { credits: 'cnc-dxf.vector' }), noFilesForTrial, async (_req: Request, res: Response) => {
    const params = res.locals.cnc as CncParams;
    try {
      res.json({ data: await filePayload(build(res.locals.design, params), params, tab.kind) });
    } catch (err) {
      handleError(err, res);
    }
  });
}

function parseSketch(req: Request, res: Response, next: NextFunction) {
  const prompt = cncSketchPromptSchema.safeParse(req.body ?? {});
  if (!prompt.success) return res.status(400).json({ code: 'VALIDATION', message: 'Describe the picture in 3-300 characters.' });
  const parsed = normalizeParams(req.body?.settings && typeof req.body.settings === 'object' ? req.body.settings : {});
  if (!parsed.ok) return res.status(400).json({ code: 'VALIDATION', message: parsed.message });
  res.locals.cnc = parsed.value;
  res.locals.prompt = prompt.data.prompt;
  next();
}

router.post('/sketch-ai', aiLimit, parseSketch, requireConsent, requireDigitalToolAccess('cnc-dxf', { credits: 'cnc-dxf.ai-sketch' }), noFilesForTrial, async (_req: Request, res: Response) => {
  const params = res.locals.cnc as CncParams;
  try {
    const stencil = await aiSketchImage(res.locals.prompt as string);
    const stencilPng = `data:image/png;base64,${stencil.toString('base64')}`;
    try {
      res.json({ data: { ...(await filePayload(await vectorizeImage(stencil, params, { kind: 'graphic' }), params, 'sketch')), ai: true, stencilPng } });
    } catch (err) {
      // Same as generate-ai: the drawing was made and paid for; hand it over for free re-tuning.
      if (err instanceof DrawingTooComplexError || err instanceof InvalidImageError) {
        res.json({ data: { ai: true, stencilPng, traceError: err instanceof DrawingTooComplexError ? 'TOO_COMPLEX' : 'INVALID_IMAGE' } });
        return;
      }
      throw err;
    }
  } catch (err) {
    handleError(err, res);
  }
});

export default router;
