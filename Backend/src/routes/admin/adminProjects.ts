/**
 * Express router mounted at `/api/admin/projects` (see server.ts).
 * Endpoints:
 *   POST /ai-builder/photos   (one batch of gallery photos → stored URLs)
 *   POST /ai-builder/parse
 *   GET /
 *   GET /:id
 *   POST /
 *   PUT /:id      (the project editor, Frontend pages/admin/projects/edit/[id].tsx: any subset of the fields)
 *   DELETE /:id
 * Videos: services/content/projectVideos.ts (player links or files stored by /api/admin/media/video).
 */
import { partialUpdate } from '../../schemas/partialUpdate';
import { Router, Request, Response, NextFunction } from 'express';
import type { Prisma, Project } from '@prisma/client';
import multer from 'multer';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { authenticate, requireAdminRole } from '../../middleware/auth';
import { logAdminAction } from '../../services/account/auditLogService';
import { sanitizeProjectHtml } from '../../services/content/sanitizeProjectHtml';
import { callTextModel, AiAgentError, isAiAgentConfigured } from '../../services/ai/aiAgentService';
import {
  AI_BUILDER_BATCH_PHOTOS,
  AI_BUILDER_MAX_GALLERY,
  AI_BUILDER_MAX_PHOTOS,
  AI_BUILDER_MAX_PHOTO_MB,
  AI_BUILDER_MAX_NOTES_CHARS,
  PROJECT_PHOTO_MIME_TYPES,
  isStoredProjectPhotoUrl,
  mapWithConcurrency,
  prepareModelImageParts,
  storeProjectPhoto,
} from '../../services/content/projectAiPhotos';
import { projectVideosSchema, readProjectVideos, type ProjectVideo } from '../../services/content/projectVideos';

const router = Router();
router.use(authenticate, requireAdminRole('SUPER_ADMIN', 'MANAGER'));

const photosUpload = multer({
  storage: multer.memoryStorage(),
  fileFilter: (req: Request, file: Express.Multer.File, cb: multer.FileFilterCallback) => {
    // Raster photos only: an SVG or a made-up image/* type would be stored as-is and could carry script.
    if (PROJECT_PHOTO_MIME_TYPES.has(file.mimetype.toLowerCase())) cb(null, true);
    else cb(new Error('Upload JPG, PNG, WebP or HEIC photos.'));
  },
  limits: { fileSize: AI_BUILDER_MAX_PHOTO_MB * 1024 * 1024, files: AI_BUILDER_MAX_PHOTOS, fields: 5, parts: AI_BUILDER_MAX_PHOTOS + 5, fieldSize: 64 * 1024 },
});

// Multer's own errors carry no .status, so without this the global error handler turned "too many photos" into a
// bare 500 "Server error" (prod, 2026-12-17: 18 photos against the old cap of 15).
const receivePhotos = (maxFiles: number) => (req: Request, res: Response, next: NextFunction) => {
  photosUpload.array('photos', maxFiles)(req, res, (err: unknown) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
        return res.status(400).json({ code: 'TOO_MANY_PHOTOS', message: `Upload at most ${maxFiles} photos per request.` });
      }
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({ code: 'PHOTO_TOO_LARGE', message: `Each photo must be under ${AI_BUILDER_MAX_PHOTO_MB} MB.` });
      }
    }
    return res.status(400).json({ message: err instanceof Error ? err.message : 'Upload images only.' });
  });
};

// ============================================================
// GALLERY BATCH — the browser sends a big event (up to AI_BUILDER_MAX_GALLERY
// photos, already downscaled) in batches of AI_BUILDER_BATCH_PHOTOS; each
// photo is stored with a small preview copy and the URLs come back in order.
// Writes nothing to the database: the URLs go into /ai-builder/parse next.
// ============================================================
router.post('/ai-builder/photos', receivePhotos(AI_BUILDER_BATCH_PHOTOS), async (req: Request, res: Response) => {
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  if (files.length === 0) return res.status(400).json({ message: 'Upload at least one photo.' });
  const urls = await mapWithConcurrency(files, 3, (file) => storeProjectPhoto(file));
  res.status(201).json({ data: { urls } });
});

// `imageUrls` (JSON array) = the gallery stored by /ai-builder/photos; only URLs this server stored are accepted.
const storedUrlsSchema = z
  .array(z.string().max(500).refine(isStoredProjectPhotoUrl, 'Not a stored project photo.'))
  .min(1)
  .max(AI_BUILDER_MAX_GALLERY, `At most ${AI_BUILDER_MAX_GALLERY} photos per project.`);

function readStoredUrls(raw: unknown): { ok: true; urls: string[] | null } | { ok: false; message: string } {
  if (raw === undefined) return { ok: true, urls: null };
  let value: unknown;
  try {
    value = JSON.parse(String(raw));
  } catch {
    return { ok: false, message: 'imageUrls must be a JSON array.' };
  }
  const result = storedUrlsSchema.safeParse(value);
  return result.success ? { ok: true, urls: result.data } : { ok: false, message: result.error.issues[0]?.message ?? 'Invalid imageUrls.' };
}

// ============================================================
// AI VISION BUILDER — admin uploads raw event photos + freeform notes; this
// extracts a structured draft (title/date/location/summary/full write-up)
// for the admin to review and edit before actually saving a Project (see
// POST / below — this endpoint never writes to the database itself).
//
// Photos are in storage BEFORE the AI call — so the preview step always has
// real, usable URLs even if the AI call itself fails (returned alongside the
// error), and a slow AI response never risks losing an upload the admin
// already waited through. Two shapes:
//   - imageUrls given (current page): the gallery is already stored via
//     /ai-builder/photos; `photos` are only the few the model looks at.
//   - no imageUrls (older cached page): up to AI_BUILDER_MAX_PHOTOS photos,
//     stored here.
// ============================================================
router.post('/ai-builder/parse', receivePhotos(AI_BUILDER_MAX_PHOTOS), async (req: Request, res: Response) => {
  if (!isAiAgentConfigured()) return res.status(501).json({ message: 'AI parsing is not configured (GEMINI_API_KEY/AZURE_OPENAI_* missing).' });

  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  const stored = readStoredUrls(req.body?.imageUrls);
  if (!stored.ok) return res.status(400).json({ code: 'INVALID_IMAGE_URLS', message: stored.message });
  if (!stored.urls && files.length === 0) return res.status(400).json({ message: 'Upload at least one photo.' });
  const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, AI_BUILDER_MAX_NOTES_CHARS) : '';

  // A few uploads in parallel: 20-30 photos one by one could outlast the browser's request timeout.
  const imageUrls = stored.urls ?? (await mapWithConcurrency(files, 4, (file) => storeProjectPhoto(file)));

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
// uploaded-storage URLs, never re-validated against the AI step — the admin
// can freely reorder/remove photos before saving. A photo must be one this
// server stored (or one the project already shows, for older rows), so the
// public page never loads an outside image (hotlink / tracking pixel).
// ============================================================
/** Longest write-up kept: the public list sanitizes every published one on each request. */
const PROJECT_CONTENT_MAX = 100_000;
const photoUrl = z.string().url().max(500);
const projectSchema = z.object({
  title: z.string().trim().min(1).max(200),
  // An unreadable date used to reach Prisma as Invalid Date and come back as a misleading 404.
  date: z.string().min(1).max(40).refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid date.'),
  location: z.string().trim().max(200).optional().nullable(),
  shortDescription: z.string().trim().min(1).max(500),
  fullContent: z.string().trim().min(1).max(PROJECT_CONTENT_MAX, 'The text is too long.'),
  coverImage: photoUrl,
  galleryImages: z.array(photoUrl).max(AI_BUILDER_MAX_GALLERY).default([]),
  videos: projectVideosSchema.default([]),
  status: z.enum(['DRAFT', 'PUBLISHED']).default('DRAFT'),
});

/** JSON for the videos column: no `title: undefined` keys. */
const videosJson = (videos: ProjectVideo[]) => videos.map((v) => (v.title ? { url: v.url, title: v.title } : { url: v.url })) as Prisma.InputJsonValue;
/** The first photo that is neither stored by this server nor already on the project, or null when all are fine. */
function foreignPhoto(urls: (string | undefined)[], onProject: Set<string>): string | null {
  return urls.find((u): u is string => !!u && !isStoredProjectPhotoUrl(u) && !onProject.has(u)) ?? null;
}
const FOREIGN_PHOTO = { code: 'FOREIGN_PHOTO', message: 'Upload the photo here: links to outside images are not accepted.' };

/** The admin sees the stored list as it is (unsigned links: the editor saves it back). */
const forAdmin = (project: Project) => ({ ...project, videos: readProjectVideos(project.videos) });

router.get('/', async (_req: Request, res: Response) => {
  const projects = await prisma.project.findMany({ orderBy: { date: 'desc' } });
  res.json({ data: projects.map(forAdmin) });
});

router.get('/:id', async (req: Request, res: Response) => {
  const project = await prisma.project.findUnique({ where: { id: req.params.id } });
  if (!project) return res.status(404).json({ message: 'Project not found.' });
  res.json({ data: forAdmin(project) });
});

router.post('/', async (req: Request, res: Response) => {
  const result = projectSchema.safeParse(req.body);
  if (!result.success) return res.status(400).json({ errors: result.error.issues });
  const { date, videos, ...rest } = result.data;
  if (foreignPhoto([rest.coverImage, ...rest.galleryImages], new Set())) return res.status(400).json(FOREIGN_PHOTO);
  const project = await prisma.project.create({
    data: { ...rest, videos: videosJson(videos), fullContent: sanitizeProjectHtml(rest.fullContent), date: new Date(date), createdById: req.user!.id },
  });
  await logAdminAction({ action: 'project.create', targetType: 'Project', targetId: project.id, performedById: req.user!.id });
  res.status(201).json({ data: forAdmin(project) });
});

router.put('/:id', async (req: Request, res: Response) => {
  const result = partialUpdate(projectSchema).safeParse(req.body);
  if (!result.success) return res.status(400).json({ errors: result.error.issues });
  const { date, videos, ...rest } = result.data;
  if (rest.coverImage !== undefined || rest.galleryImages !== undefined) {
    const current = await prisma.project.findUnique({ where: { id: req.params.id }, select: { coverImage: true, galleryImages: true } });
    if (!current) return res.status(404).json({ message: 'Project not found.' });
    if (foreignPhoto([rest.coverImage, ...(rest.galleryImages ?? [])], new Set([current.coverImage, ...current.galleryImages]))) {
      return res.status(400).json(FOREIGN_PHOTO);
    }
  }
  const project = await prisma.project
    .update({
      where: { id: req.params.id },
      data: {
        ...rest,
        ...(rest.fullContent !== undefined ? { fullContent: sanitizeProjectHtml(rest.fullContent) } : {}),
        ...(videos !== undefined ? { videos: videosJson(videos) } : {}),
        ...(date !== undefined ? { date: new Date(date) } : {}) },
    })
    .catch(() => null);
  if (!project) return res.status(404).json({ message: 'Project not found.' });
  await logAdminAction({ action: 'project.update', targetType: 'Project', targetId: project.id, performedById: req.user!.id });
  res.json({ data: forAdmin(project) });
});

router.delete('/:id', async (req: Request, res: Response) => {
  const project = await prisma.project.delete({ where: { id: req.params.id } }).catch(() => null);
  if (!project) return res.status(404).json({ message: 'Project not found.' });
  await logAdminAction({ action: 'project.delete', targetType: 'Project', targetId: project.id, performedById: req.user!.id });
  res.status(204).send();
});

export default router;
