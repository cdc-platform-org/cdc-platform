/**
 * Express router mounted at `/api/admin/projects` (see server.ts).
 * Endpoints:
 *   POST /ai-builder/parse
 *   GET /
 *   GET /:id
 *   POST /
 *   PUT /:id
 *   DELETE /:id
 */
import { partialUpdate } from '../../schemas/partialUpdate';
import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import crypto from 'crypto';
import path from 'path';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { authenticate, requireAdminRole } from '../../middleware/auth';
import { logAdminAction } from '../../services/account/auditLogService';
import { uploadImage } from '../../services/integrations/imageStorage';
import { sanitizeProjectHtml } from '../../services/content/sanitizeProjectHtml';
import { callTextModel, AiAgentError, isAiAgentConfigured } from '../../services/ai/aiAgentService';
import {
  AI_BUILDER_MAX_PHOTOS,
  AI_BUILDER_MAX_PHOTO_MB,
  AI_BUILDER_MAX_NOTES_CHARS,
  mapWithConcurrency,
  prepareModelImageParts,
} from '../../services/content/projectAiPhotos';

const router = Router();
router.use(authenticate, requireAdminRole('SUPER_ADMIN', 'MANAGER'));

const photosUpload = multer({
  storage: multer.memoryStorage(),
  fileFilter: (req: Request, file: Express.Multer.File, cb: multer.FileFilterCallback) => {
    if (file.mimetype.startsWith('image/')) cb(null, true);
    else cb(new Error('Only image uploads are allowed.'));
  },
  limits: { fileSize: AI_BUILDER_MAX_PHOTO_MB * 1024 * 1024, files: AI_BUILDER_MAX_PHOTOS, fields: 5, parts: AI_BUILDER_MAX_PHOTOS + 5, fieldSize: 64 * 1024 },
});

// Multer's own errors carry no .status, so without this the global error handler turned "too many photos" into a
// bare 500 "Server error" (prod, 2026-12-17: 18 photos against the old cap of 15).
function receivePhotos(req: Request, res: Response, next: NextFunction) {
  photosUpload.array('photos', AI_BUILDER_MAX_PHOTOS)(req, res, (err: unknown) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
        return res.status(400).json({ code: 'TOO_MANY_PHOTOS', message: `Upload at most ${AI_BUILDER_MAX_PHOTOS} photos at once.` });
      }
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({ code: 'PHOTO_TOO_LARGE', message: `Each photo must be under ${AI_BUILDER_MAX_PHOTO_MB} MB.` });
      }
    }
    return res.status(400).json({ message: err instanceof Error ? err.message : 'Upload images only.' });
  });
}

// ============================================================
// AI VISION BUILDER — admin uploads raw event photos + freeform notes; this
// extracts a structured draft (title/date/location/summary/full write-up)
// for the admin to review and edit before actually saving a Project (see
// POST / below — this endpoint never writes to the database itself).
//
// Photos are uploaded to storage FIRST, before the AI call — so the
// preview step always has real, usable URLs even if the AI call itself
// fails (returned alongside the error), and a slow AI response never risks
// losing an upload the admin already waited through.
// ============================================================
router.post('/ai-builder/parse', receivePhotos, async (req: Request, res: Response) => {
  if (!isAiAgentConfigured()) return res.status(501).json({ message: 'AI parsing is not configured (GEMINI_API_KEY/AZURE_OPENAI_* missing).' });

  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  if (files.length === 0) return res.status(400).json({ message: 'Upload at least one photo.' });
  const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, AI_BUILDER_MAX_NOTES_CHARS) : '';

  // A few uploads in parallel: 20-30 photos one by one could outlast the browser's request timeout.
  const imageUrls = await mapWithConcurrency(files, 4, (file) => {
    const filename = `project-${Date.now()}-${crypto.randomUUID()}${path.extname(file.originalname) || '.jpg'}`;
    return uploadImage({ buffer: file.buffer, mimetype: file.mimetype, folderName: 'projects', filename });
  });

  const imageParts = await prepareModelImageParts(files);
  // Nothing the model can read (e.g. only HEIC photos) and no notes: refuse instead of letting it invent an event.
  // The photos are stored already, so they come back for a hand-written draft.
  if (imageParts.length === 0 && !notes) {
    return res.status(422).json({
      code: 'PHOTOS_UNREADABLE',
      message: 'The photos could not be read (use JPG/PNG/WebP) — add notes about the event and try again.',
      data: { coverImage: imageUrls[0] ?? null, galleryImages: imageUrls.slice(1) },
    });
  }

  const prompt = `You are helping CDC (a Georgian digital-careers/education center) publish a past event/project to their public showcase, from a set of photos and the admin's own raw notes.

Admin's notes (may be messy, incomplete, or in Georgian/English — use them as the primary source of truth for facts you can't read directly from the photos):
"""
${notes || '(no notes provided — infer everything from the photos alone)'}
"""

Look at the attached photo(s) (a sample of the event's photos) and the notes together and produce:
1. title: a short, specific event/project title (write it in Georgian if the notes are in Georgian, otherwise English).
2. date: your best-guess date for this event in strict ISO 8601 format (YYYY-MM-DD). If no date is stated or visible anywhere, use today's date: ${new Date().toISOString().slice(0, 10)}.
3. location: where this took place, if stated or reasonably inferable — null if genuinely unknown, never fabricated.
4. shortDescription: a 1-2 sentence summary (under 200 characters) suitable for a showcase card preview.
5. fullContent: a well-structured 3-6 paragraph write-up of the event/project as clean HTML (<p> tags only, no <html>/<body> wrapper, no headings needed) — informative and specific, grounded in the notes and what the photos actually show, never generic filler.

Respond with strict JSON matching this shape:
{"title": string, "date": string, "location": string | null, "shortDescription": string, "fullContent": string}`;

  let raw: string;
  try {
    raw = await callTextModel(prompt, 0.5, imageParts);
  } catch (err) {
    const message = err instanceof AiAgentError ? err.message : 'AI parsing failed.';
    const status = err instanceof AiAgentError ? err.status : 502;
    // Photos are already uploaded — returned even on AI failure so the
    // admin can still fill the form in by hand instead of re-uploading.
    return res.status(status).json({ message, data: { coverImage: imageUrls[0] ?? null, galleryImages: imageUrls.slice(1) } });
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return res.status(502).json({ message: 'AI returned malformed data.', data: { coverImage: imageUrls[0] ?? null, galleryImages: imageUrls.slice(1) } });
  }

  const draftSchema = z.object({
    title: z.string().min(1),
    date: z.string().min(1),
    location: z.string().nullable(),
    shortDescription: z.string().min(1),
    fullContent: z.string().min(1),
  });
  const result = draftSchema.safeParse(parsed);
  if (!result.success) {
    return res.status(502).json({ message: 'AI returned an unexpected format.', data: { coverImage: imageUrls[0] ?? null, galleryImages: imageUrls.slice(1) } });
  }

  res.json({
    data: {
      ...result.data,
      fullContent: sanitizeProjectHtml(result.data.fullContent),
      coverImage: imageUrls[0],
      galleryImages: imageUrls.slice(1),
    },
  });
});

// ============================================================
// CRUD — the admin reviews/edits the AI Builder's draft (or writes one by
// hand) and this is what actually persists it. galleryImages/coverImage are
// plain uploaded-storage URLs, never re-validated against the AI step —
// the admin can freely reorder/remove photos before saving.
// ============================================================
const projectSchema = z.object({
  title: z.string().trim().min(1).max(200),
  date: z.string().min(1),
  location: z.string().trim().max(200).optional().nullable(),
  shortDescription: z.string().trim().min(1).max(500),
  fullContent: z.string().trim().min(1),
  coverImage: z.string().url(),
  galleryImages: z.array(z.string().url()).default([]),
  status: z.enum(['DRAFT', 'PUBLISHED']).default('DRAFT'),
});

router.get('/', async (_req: Request, res: Response) => {
  const projects = await prisma.project.findMany({ orderBy: { date: 'desc' } });
  res.json({ data: projects });
});

router.get('/:id', async (req: Request, res: Response) => {
  const project = await prisma.project.findUnique({ where: { id: req.params.id } });
  if (!project) return res.status(404).json({ message: 'Project not found.' });
  res.json({ data: project });
});

router.post('/', async (req: Request, res: Response) => {
  const result = projectSchema.safeParse(req.body);
  if (!result.success) return res.status(400).json({ errors: result.error.issues });
  const { date, ...rest } = result.data;
  const project = await prisma.project.create({
    data: { ...rest, fullContent: sanitizeProjectHtml(rest.fullContent), date: new Date(date), createdById: req.user!.id },
  });
  await logAdminAction({ action: 'project.create', targetType: 'Project', targetId: project.id, performedById: req.user!.id });
  res.status(201).json({ data: project });
});

router.put('/:id', async (req: Request, res: Response) => {
  const result = partialUpdate(projectSchema).safeParse(req.body);
  if (!result.success) return res.status(400).json({ errors: result.error.issues });
  const { date, ...rest } = result.data;
  const project = await prisma.project
    .update({
      where: { id: req.params.id },
      data: {
        ...rest,
        ...(rest.fullContent !== undefined ? { fullContent: sanitizeProjectHtml(rest.fullContent) } : {}),
        ...(date !== undefined ? { date: new Date(date) } : {}) },
    })
    .catch(() => null);
  if (!project) return res.status(404).json({ message: 'Project not found.' });
  await logAdminAction({ action: 'project.update', targetType: 'Project', targetId: project.id, performedById: req.user!.id });
  res.json({ data: project });
});

router.delete('/:id', async (req: Request, res: Response) => {
  const project = await prisma.project.delete({ where: { id: req.params.id } }).catch(() => null);
  if (!project) return res.status(404).json({ message: 'Project not found.' });
  await logAdminAction({ action: 'project.delete', targetType: 'Project', targetId: project.id, performedById: req.user!.id });
  res.status(204).send();
});

export default router;
