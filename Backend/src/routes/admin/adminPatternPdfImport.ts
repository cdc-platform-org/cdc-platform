/**
 * Sub-router of adminProductStudio.ts, mounted there at `/patterns/pdf` (so `/api/admin/product-studio/patterns/pdf/...`);
 * authentication and the admin role (SUPER_ADMIN, MANAGER) come from the parent router.
 * The "PDF import" mode of the Pattern Studio: existing PDF sewing patterns → A4 home print at exact 1:1, plotter file,
 * assembly maps, optional print-shop adhesive guide, listing assets.
 * Endpoints:
 *   POST /patterns/pdf/inspect   multipart pdfs[] (+ margin, overlap) → detected sheets (page, size in mm, layout) and A4 totals
 *   POST /patterns/pdf/kit       multipart pdfs[] + fields → the .zip (A4, plotter, maps, adhesive guide if on, originals, listing)
 *   POST /patterns/pdf/publish   multipart pdfs[] + fields → PENDING CDC Digital Market product (an admin still approves it)
 * Fields: margin, overlap (mm), adhesiveZones (true/false), title, titleKa, brand, garment ('other' = none), sizeRange, notes,
 * attribution (JSON {studio, creator, organization}). Logic: services/sewingPattern/tileUploadedPdf.ts + pdfImportKit.ts.
 * Uploads stay in memory and are never stored, except as the files of a product the admin publishes.
 */
import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { logAdminAction } from '../../services/account/auditLogService';
import { publishDraft } from '../../services/productAgent/publish';
import { attributionSchema } from '../../services/sewingPattern/attribution';
import { buildPdfImportKit, pdfImportKitToDraft } from '../../services/sewingPattern/pdfImportKit';
import { PDF_IMPORT_LIMITS, PdfImportError, inspectUploadedPdfs, type UploadedPdf } from '../../services/sewingPattern/tileUploadedPdf';
import { GARMENT_TYPES } from '../../services/sewingPattern/types';

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  // Browsers send the file name as UTF-8; multer's default (latin1) turns Georgian names into mojibake.
  defParamCharset: 'utf8',
  // The claimed type is only a first filter; loadUploadedPdfs checks the %PDF- header and parses every file.
  fileFilter: (_req, file, cb) => (/^application\/(x-)?pdf$/.test(file.mimetype) || /\.pdf$/i.test(file.originalname) ? cb(null, true) : cb(new PdfImportError('Only PDF files can be uploaded.'))),
  limits: { fileSize: PDF_IMPORT_LIMITS.maxFileBytes, files: PDF_IMPORT_LIMITS.maxFiles, fields: 20, fieldSize: 8 * 1024 },
});

const MB = (n: number) => Math.round(n / 1024 / 1024);
function receivePdfs(req: Request, res: Response, next: NextFunction) {
  upload.array('pdfs', PDF_IMPORT_LIMITS.maxFiles)(req, res, (err: unknown) => {
    if (!err) return next();
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ message: `Each PDF may be at most ${MB(PDF_IMPORT_LIMITS.maxFileBytes)} MB.` });
    if (err instanceof multer.MulterError && (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE')) return res.status(400).json({ message: `Upload at most ${PDF_IMPORT_LIMITS.maxFiles} PDF files in the "pdfs" field.` });
    return res.status(400).json({ message: err instanceof PdfImportError ? err.message : 'The upload could not be read.' });
  });
}

const blank = (v: unknown) => v === undefined || v === null || v === '';
const num = (lo: number, hi: number) => z.preprocess((v) => (blank(v) ? undefined : Number(v)), z.number().min(lo).max(hi).optional());
const bool = z.preprocess((v) => (blank(v) ? undefined : v === true || v === 'true' || v === '1' || v === 'on'), z.boolean().optional());
const text = (max: number) => z.preprocess((v) => (blank(v) ? undefined : v), z.string().max(max).optional());
const json = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => {
    if (blank(v)) return undefined;
    if (typeof v !== 'string') return v;
    try {
      return JSON.parse(v);
    } catch {
      return v; // not JSON → the schema rejects it with a clear issue
    }
  }, schema.optional());

const fieldsSchema = z.object({
  margin: num(5, 25),
  overlap: num(0, 30),
  adhesiveZones: bool,
  title: text(120),
  titleKa: text(160),
  brand: text(40),
  garment: z.preprocess((v) => (blank(v) || v === 'other' ? undefined : v), z.enum(GARMENT_TYPES).optional()),
  sizeRange: text(60),
  notes: text(500),
  attribution: json(attributionSchema),
});

type Parsed = { files: UploadedPdf[]; fields: z.infer<typeof fieldsSchema> };
function parse(req: Request, res: Response): Parsed | null {
  const files = ((req.files as Express.Multer.File[] | undefined) ?? []).map((f) => ({ name: f.originalname, buffer: f.buffer }));
  if (!files.length) {
    res.status(400).json({ message: 'Upload at least one PDF file in the "pdfs" field.' });
    return null;
  }
  const fields = fieldsSchema.safeParse(req.body ?? {});
  if (!fields.success) {
    // `message` for the panel, `errors` for anything that wants the details.
    const what = fields.error.issues.map((i) => `${i.path.join('.') || 'field'}: ${i.message}`).join('; ');
    res.status(400).json({ message: `Invalid settings — ${what}`, errors: fields.error.issues });
    return null;
  }
  return { files, fields: fields.data };
}

const options = (f: Parsed['fields']) => ({ margin: f.margin, overlap: f.overlap, adhesiveZones: f.adhesiveZones ?? false });
const meta = (f: Parsed['fields']) => ({ title: f.title, titleKa: f.titleKa, brand: f.brand, garment: f.garment ?? null, sizeRange: f.sizeRange, notes: f.notes, attribution: f.attribution });

function fail(res: Response, err: unknown, what: string) {
  if (err instanceof PdfImportError) return res.status(400).json({ message: err.message });
  console.error(`[pattern-studio] pdf ${what} failed:`, err);
  return res.status(500).json({ message: `Could not ${what} the PDF pattern.` });
}

router.post('/inspect', receivePdfs, async (req: Request, res: Response) => {
  const input = parse(req, res);
  if (!input) return;
  try {
    const plan = await inspectUploadedPdfs(input.files, options(input.fields));
    res.json({
      data: {
        files: input.files.map((f, i) => ({ name: f.name, bytes: f.buffer.length, pages: plan.sheets.filter((s) => s.file === i + 1).length })),
        sheets: plan.sheets.map((s) => ({ file: s.file, fileName: s.fileName, page: s.page, wMm: s.wMm, hMm: s.hMm, rotation: s.rotation, mode: s.mode, cols: s.tiling?.cols ?? 0, rows: s.tiling?.rows ?? 0, tiles: s.tiling?.pages.length ?? 0, firstPage: s.firstPage })),
        margin: plan.margin,
        overlap: plan.overlap,
        tilePages: plan.tilePages,
        mapPages: plan.mapPages,
        totalPages: plan.totalPages,
      },
    });
  } catch (err) {
    fail(res, err, 'inspect');
  }
});

router.post('/kit', receivePdfs, async (req: Request, res: Response) => {
  const input = parse(req, res);
  if (!input) return;
  try {
    const kit = await buildPdfImportKit({ files: input.files, options: options(input.fields), meta: meta(input.fields) });
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${kit.fileBase}.zip"`);
    res.send(kit.zip);
  } catch (err) {
    fail(res, err, 'package');
  }
});

router.post('/publish', receivePdfs, async (req: Request, res: Response) => {
  const input = parse(req, res);
  if (!input) return;
  try {
    const kit = await buildPdfImportKit({ files: input.files, options: options(input.fields), meta: meta(input.fields) });
    const productId = await publishDraft(pdfImportKitToDraft(kit));
    // A run row keeps it in the ideation history, so the agent never re-suggests this pattern.
    await prisma.productAgentRun.create({ data: { category: 'SEWING_PATTERN', trigger: 'MANUAL', status: 'SUCCEEDED', theme: kit.listing.titleEn.slice(0, 190), productId, finishedAt: new Date() } });
    await logAdminAction({ action: 'PATTERN_STUDIO_PDF_PUBLISHED', targetType: 'DIGITAL_PRODUCT', targetId: productId, performedById: req.user!.id, metadata: { files: kit.facts.files, a4Pages: kit.facts.a4Pages } });
    res.status(201).json({ data: { productId, a4Pages: kit.facts.a4Pages, totalPages: kit.result.plan.totalPages } });
  } catch (err) {
    fail(res, err, 'publish');
  }
});

export default router;
