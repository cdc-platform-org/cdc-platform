/**
 * Express router mounted at `/api/admin/product-studio` (see server.ts) — the unified Product & Etsy Studio's own endpoints.
 * Endpoints:
 *   POST /patterns/analyze        multipart photo (+ garment, sizeRange, brand, notes) → garment type + style notes + a starting spec
 *   POST /patterns/preview        { spec, content? } → graded SVG, parts, A4 page count and the editable content (names, size chart, sewing guide, listing)
 *   POST /patterns/kit            { spec, content? } → the complete .zip (A4 + A0 PDFs, SVG, cover sheet, Etsy listing + images)
 *   POST /patterns/publish        { spec, content? } → creates the PENDING CDC Digital Market product (an admin still approves it)
 *   GET  /patterns/saved[/:productId]   saved patterns (editable source) of earlier publishes
 *   POST /patterns/pdf/inspect|kit|publish   "PDF import" mode: uploaded PDF patterns → A4 1:1 tiles (adminPatternPdfImport.ts)
 *   GET  /etsy-package/:productId any store product → Etsy listing package .zip (title, 13 tags, description, images, files)
 * Ideation (niche / seed / surprise) is on /api/admin/product-agent/run; the agent products list stays there too.
 * Logic: services/sewingPattern/, services/productAgent/. Admin-only (SUPER_ADMIN, MANAGER); the photo is never stored.
 * `spec.attribution` ({studio, creator, organization}) is the credit printed on every PDF; blank fields use the defaults.
 */
import { Router, Request, Response } from 'express';
import multer from 'multer';
import JSZip from 'jszip';
import sharp from 'sharp';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import path from 'path';
import { authenticate, requireAdminRole } from '../../middleware/auth';
import { hideMoneyFromNonSuperAdmin } from '../../middleware/moneyVisibility';
import { AZURE_STORAGE_ACCOUNT_URL } from '../../utils/env';
import { logAdminAction } from '../../services/account/auditLogService';
import { RunCost } from '../../services/productAgent/ai';
import { publishDraft } from '../../services/productAgent/publish';
import { etsyTags, sanitizeEtsyTitle } from '../../services/etsy/listing';
import { resolveProductFileDeliveryUrl } from '../../services/marketplace/productFileDelivery';
import { analyzeGarmentPhoto } from '../../services/sewingPattern/analyze';
import { attributionSchema } from '../../services/sewingPattern/attribution';
import { buildSheetDrawing, cutLabel, drawingToSvg, primBBox } from '../../services/sewingPattern/drawing';
import { applyContentToPattern, buildContent, contentSchema, mergeContent } from '../../services/sewingPattern/content';
import { buildPatternKit, kitToDraft } from '../../services/sewingPattern/kit';
import { computeTiling } from '../../services/sewingPattern/tiling';
import { gradePattern, makeSpec } from '../../services/sewingPattern/spec';
import { SIZE_TABLES } from '../../services/sewingPattern/sizes';
import { GARMENT_TYPES } from '../../services/sewingPattern/types';
import patternPdfImportRoutes from './adminPatternPdfImport';

const router = Router();
router.use(authenticate, requireAdminRole('SUPER_ADMIN', 'MANAGER'), hideMoneyFromNonSuperAdmin);
// PDF import mode (multipart, own multer limits) — after the auth line above, so it is admin-only too.
router.use('/patterns/pdf', patternPdfImportRoutes);

const upload = multer({
  storage: multer.memoryStorage(),
  fileFilter: (_req, file, cb) => (/^image\/(jpeg|png|webp)$/.test(file.mimetype) ? cb(null, true) : cb(new Error('Upload a JPG, PNG or WebP photo.'))),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
});

const specSchema = z.object({
  garment: z.enum(GARMENT_TYPES).optional(),
  sizeRange: z.string().max(40).optional(),
  sizes: z.array(z.string().max(8)).max(15).optional(),
  brand: z.string().max(40).optional(),
  title: z.string().max(120).optional(),
  styleNotes: z.string().max(500).optional(),
  seamAllowanceMm: z.number().min(5).max(20).optional(),
  hemAllowanceMm: z.number().min(10).max(40).optional(),
  attribution: attributionSchema.optional(),
});
// `content` = the admin's edits of the draft (names, size chart, sewing guide, listing copy); every output is rendered from draft + edits.
const bodySchema = z.object({ spec: specSchema, content: contentSchema.optional() });

router.post(
  '/patterns/analyze',
  (req: Request, res: Response, next) =>
    upload.single('photo')(req, res, (err: unknown) => {
      if (!err) return next();
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ message: 'Photo exceeds the 10 MB limit.' });
      return res.status(400).json({ message: err instanceof Error ? err.message : 'Upload a JPG, PNG or WebP photo.' });
    }),
  async (req: Request, res: Response) => {
    const fields = specSchema.partial().safeParse({ ...req.body, sizes: undefined, seamAllowanceMm: undefined, hemAllowanceMm: undefined, attribution: undefined });
    if (!fields.success) return res.status(400).json({ errors: fields.error.issues });
    let garment = fields.data.garment;
    let styleNotes = fields.data.styleNotes ?? '';
    let titleHint = '';
    let fromPhoto = false;
    let sizeRange = fields.data.sizeRange; // 'auto' / empty = let the photo decide kids vs women vs men
    if (req.file) {
      try {
        const { format } = await sharp(req.file.buffer).metadata(); // the claimed mimetype is not trusted
        if (!format || !['jpeg', 'png', 'webp'].includes(format)) throw new Error('format');
      } catch {
        return res.status(400).json({ message: 'That file is not a readable JPG, PNG or WebP image.' });
      }
      const analysis = await analyzeGarmentPhoto(req.file.buffer, { garment, notes: styleNotes, sizeRange: fields.data.sizeRange }, new RunCost());
      sizeRange = analysis.sizeRange;
      garment = analysis.garment;
      styleNotes = analysis.styleNotes;
      titleHint = analysis.titleHint;
      fromPhoto = analysis.fromPhoto;
    }
    const spec = makeSpec({ ...fields.data, sizeRange, garment, styleNotes, title: fields.data.title || titleHint || undefined });
    res.json({ data: { spec, fromPhoto, sizeTables: Object.fromEntries(Object.entries(SIZE_TABLES).map(([k, v]) => [k, v.map((s) => s.label)])) } });
  }
);

router.post('/patterns/preview', (req: Request, res: Response) => {
  const parsed = bodySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  const base = gradePattern(makeSpec(parsed.data.spec));
  const defaults = buildContent(base);
  const content = mergeContent(defaults, parsed.data.content);
  const pattern = applyContentToPattern(base, content);
  const drawing = buildSheetDrawing(pattern, undefined, content.sizeChart);
  const tiling = computeTiling(drawing.w, drawing.h, buildSheetDrawing(pattern).prims.map(primBBox));
  res.json({
    data: {
      spec: pattern.spec,
      svg: drawingToSvg(drawing),
      sheetMm: { w: Math.round(drawing.w), h: Math.round(drawing.h) },
      a4: { pages: tiling.pages.length, cols: tiling.cols, rows: tiling.rows },
      pieces: pattern.pieces.map((p) => ({ id: p.id, nameEn: p.nameEn, nameKa: p.nameKa, cut: cutLabel(p.cut) })),
      content, // draft + edits: what the review panel shows and what every PDF will print
      defaults, // the untouched engine draft, for "reset to draft"
    },
  });
});

router.post('/patterns/kit', async (req: Request, res: Response) => {
  const parsed = bodySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  try {
    const kit = await buildPatternKit(makeSpec(parsed.data.spec), parsed.data.content);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${kit.fileBase}.zip"`);
    res.send(kit.zip);
  } catch (err) {
    console.error('[pattern-studio] kit failed:', err);
    res.status(500).json({ message: 'Could not build the pattern kit.' });
  }
});

router.post('/patterns/publish', async (req: Request, res: Response) => {
  const parsed = bodySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  try {
    const kit = await buildPatternKit(makeSpec(parsed.data.spec), parsed.data.content);
    const productId = await publishDraft(kitToDraft(kit));
    // Keep the editable source (spec + merged content) with the product, so it can be reopened and edited later.
    const row = await prisma.digitalProduct.findUnique({ where: { id: productId }, select: { etsyAssets: true } });
    const manifest = row?.etsyAssets && typeof row.etsyAssets === 'object' && !Array.isArray(row.etsyAssets) ? (row.etsyAssets as Record<string, unknown>) : {};
    await prisma.digitalProduct.update({ where: { id: productId }, data: { etsyAssets: { ...manifest, patternStudio: { spec: kit.pattern.spec, content: kit.content } } as unknown as Prisma.InputJsonValue } });
    // A run row keeps the idea in the ideation history, so the agent never re-suggests this pattern.
    await prisma.productAgentRun.create({ data: { category: 'SEWING_PATTERN', trigger: 'MANUAL', status: 'SUCCEEDED', theme: kit.pattern.spec.title, productId, finishedAt: new Date() } });
    await logAdminAction({ action: 'PATTERN_STUDIO_PUBLISHED', targetType: 'DIGITAL_PRODUCT', targetId: productId, performedById: req.user!.id });
    res.status(201).json({ data: { productId, a4Pages: kit.tiling.pages.length } });
  } catch (err) {
    console.error('[pattern-studio] publish failed:', err);
    res.status(500).json({ message: 'Could not publish the pattern.' });
  }
});

// Saved patterns: the studio keeps spec + merged content inside the product's etsyAssets JSON (no extra table), so any
// earlier pattern can be loaded back into the review panel, edited and published again as a new pending product.
const savedSchema = z.object({ spec: specSchema, content: contentSchema });
function savedSource(etsyAssets: unknown) {
  const src = etsyAssets && typeof etsyAssets === 'object' ? (etsyAssets as Record<string, unknown>).patternStudio : undefined;
  const parsed = savedSchema.safeParse(src);
  return parsed.success ? parsed.data : null;
}

router.get('/patterns/saved', async (_req: Request, res: Response) => {
  const runs = await prisma.productAgentRun.findMany({
    where: { category: 'SEWING_PATTERN', productId: { not: null } },
    orderBy: { startedAt: 'desc' },
    take: 40,
    select: { startedAt: true, product: { select: { id: true, titleEn: true, title: true, etsyAssets: true } } },
  });
  const items = runs.flatMap((r) => (r.product && savedSource(r.product.etsyAssets) ? [{ productId: r.product.id, title: r.product.titleEn || r.product.title, savedAt: r.startedAt }] : []));
  res.json({ data: items });
});

router.get('/patterns/saved/:productId', async (req: Request, res: Response) => {
  const product = await prisma.digitalProduct.findFirst({ where: { id: req.params.productId, createdByAgent: true }, select: { etsyAssets: true } });
  const src = product ? savedSource(product.etsyAssets) : null;
  if (!src) return res.status(404).json({ message: 'No editable pattern source is saved with this product.' });
  res.json({ data: src });
});

const ETSY_FILES_BUDGET = 60 * 1024 * 1024;
const ETSY_ITEM_CAP = 25 * 1024 * 1024;

// Server-side fetches only reach our own storage (private cdcblob:// markers or the platform's storage host): product URLs
// can be set by freelancers/managers, so anything else is never requested (SSRF guard). No redirects, a timeout and a byte cap.
function isOwnStorageUrl(url: string): boolean {
  if (url.startsWith('cdcblob://')) return true;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && u.host === new URL(AZURE_STORAGE_ACCOUNT_URL).host;
  } catch {
    return false;
  }
}

async function fetchOwnStorage(url: string, cap: number): Promise<Buffer | null> {
  if (!isOwnStorageUrl(url)) return null;
  try {
    const target = await resolveProductFileDeliveryUrl(url);
    if (!isOwnStorageUrl(target)) return null;
    const r = await fetch(target, { redirect: 'error', signal: AbortSignal.timeout(20_000) });
    const len = Number(r.headers.get('content-length') ?? 0);
    if (!r.ok || len > cap) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    return buf.length > cap ? null : buf;
  } catch {
    return null;
  }
}

router.get('/etsy-package/:productId', async (req: Request, res: Response) => {
  const p = await prisma.digitalProduct.findFirst({ where: { id: req.params.productId, createdByAgent: true } });
  if (!p) return res.status(404).json({ message: 'Product not found.' });
  const manifest = (p.etsyAssets ?? null) as { images?: string[]; files?: Array<{ url: string; name: string }>; texts?: string[] } | null;
  const zip = new JSZip();
  const title = sanitizeEtsyTitle(p.titleEn || p.title);
  const tags = etsyTags(p.title.split(/[\s,]+/).slice(0, 4), (p.titleEn || '').split(/\s+/).filter((w) => w.length > 3).slice(0, 12));
  zip.file('listing.txt', `TITLE\n${title}\n\nTAGS (13)\n${tags.join(', ')}\n\nDESCRIPTION (EN)\n${p.descriptionEn || p.description}\n\nDESCRIPTION (KA)\n${p.description}\n`);
  const notes: string[] = [];
  const images = manifest?.images?.length ? manifest.images : [p.imageUrl, ...(p.previewImages ?? [])];
  for (const [i, url] of images.slice(0, 10).entries()) {
    const buf = await fetchOwnStorage(url, ETSY_ITEM_CAP);
    if (buf) zip.file(`images/${String(i + 1).padStart(2, '0')}.jpg`, buf);
    else notes.push(`image ${i + 1} could not be fetched`);
  }
  let used = 0;
  const files = manifest?.files?.length ? manifest.files : [{ url: p.fileUrl, name: p.fileName ?? 'file' }, ...((p.additionalFiles ?? []) as Array<{ url: string; name: string }>)];
  for (const f of files) {
    const safeName = path.basename(f.name).replace(/[^\w.\- ]+/g, '_') || 'file';
    const buf = await fetchOwnStorage(f.url, Math.min(ETSY_ITEM_CAP, ETSY_FILES_BUDGET - used));
    if (!buf) notes.push(`file ${safeName} could not be fetched or is over the size limit`);
    else if (used + buf.length > ETSY_FILES_BUDGET) notes.push(`file ${safeName} skipped (package size limit) — download it from the product page`);
    else {
      used += buf.length;
      zip.file(`files/${used}-${safeName}`, buf);
    }
  }
  if (notes.length) zip.file('NOTES.txt', notes.join('\n'));
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="etsy-package-${p.id.slice(0, 8)}.zip"`);
  res.send(await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
});

export default router;
