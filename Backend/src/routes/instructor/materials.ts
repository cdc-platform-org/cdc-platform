/**
 * Express router mounted at `/api/instructor/courses/:courseId/materials` (see server.ts) - the trainer's private
 * course material. Logic lives in services/materialRights/ and services/courseMentorAgent/documentIngestion.ts.
 * Endpoints:
 *   GET    /                       documents + the wording to confirm (?locale=)
 *   POST   /                       multipart "file" + rightsAttested, share?, locale?
 *   POST   /links                  { url, rightsAttested, share?, locale? }
 *   POST   /texts                  { title, text, rightsAttested, share?, locale? }
 *   PUT    /:documentId/sharing    { share, locale? }   give or withdraw consent
 *   DELETE /:documentId
 */
import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { authenticate, requireApproved, requireCurrentRole } from '../../middleware/auth';
import { requireCourseTeacher } from '../../middleware/courseTeacher';
import { rateLimit } from '../../middleware/rateLimit';
import { ingestDocument, ingestText, ingestUrl, MAX_UPLOAD_BYTES, SUPPORTED_UPLOAD_EXTENSIONS } from '../../services/courseMentorAgent/documentIngestion';
import { expireStaleDocuments } from '../../services/courseMentorAgent/courseService';
import { findLibraryId, getOrCreateLibrary, MaterialLinkError } from '../../services/materialRights/library';
import { purgeDocument } from '../../services/materialRights/purge';
import { grantSharing, revokeSharing, sharedDocumentIds } from '../../services/materialRights/sharing';
import { consentLocale, MATERIAL_TERMS_VERSION, materialWording } from '../../services/materialRights/terms';

const router = Router({ mergeParams: true });
router.use(authenticate, requireCourseTeacher);
// Reading, withdrawing and deleting stay open to the owner even after losing the trainer role: it is their material.
const activeTrainer = [requireApproved, requireCurrentRole('Mentor')];

const MAX_DOCUMENTS = 20;
const uploadRateLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 30, message: 'Too many uploads. Please wait a few minutes.' });
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    // Browsers send non-ASCII filenames as latin1-decoded UTF-8 bytes.
    file.originalname = Buffer.from(file.originalname, 'latin1').toString('utf8');
    const ext = file.originalname.split('.').pop()?.toLowerCase() ?? '';
    if (SUPPORTED_UPLOAD_EXTENSIONS.includes(ext)) cb(null, true);
    else cb(new Error(`Supported files: ${SUPPORTED_UPLOAD_EXTENSIONS.join(', ')}.`));
  },
});

// Booleans arrive as strings from a multipart form.
const flag = z.preprocess((v) => v === true || v === 'true', z.boolean());
const consentFields = {
  rightsAttested: flag.refine((v) => v, 'Confirm that you have the right to use this material.'),
  share: flag.default(false),
  locale: z.string().max(5).optional(),
};
type ConsentFields = { share: boolean; locale?: string };

async function addDocument(req: Request, res: Response, fields: ConsentFields, ingest: (libraryId: string) => Promise<{ id: string }>) {
  if (res.locals.courseStatus === 'ARCHIVED') return res.status(409).json({ message: 'This course is archived.' });
  const { courseId } = req.params;
  const libraryId = await getOrCreateLibrary(courseId, req.user!.id);
  if ((await prisma.mentorSourceDocument.count({ where: { courseId: libraryId } })) >= MAX_DOCUMENTS) {
    return res.status(400).json({ message: `A course can have at most ${MAX_DOCUMENTS} documents.` });
  }
  const { id } = await ingest(libraryId);
  await prisma.mentorSourceDocument.updateMany({ where: { id }, data: { rightsAttestedAt: new Date(), rightsTermsVersion: MATERIAL_TERMS_VERSION } });
  if (fields.share) await grantSharing({ userId: req.user!.id, courseId, documentId: id, locale: consentLocale(fields.locale) });
  res.status(202).json({ document: { id } });
}

router.get('/', async (req: Request, res: Response) => {
  const libraryId = await findLibraryId(req.params.courseId);
  if (libraryId) await expireStaleDocuments(libraryId);
  const documents = libraryId
    ? await prisma.mentorSourceDocument.findMany({
        where: { courseId: libraryId, course: { teacherId: req.user!.id } },
        orderBy: { createdAt: 'asc' },
        select: { id: true, filename: true, status: true, error: true, note: true, sizeBytes: true, createdAt: true },
      })
    : [];
  const shared = await sharedDocumentIds(documents.map((d) => d.id));
  res.json({
    documents: documents.map((d) => ({ ...d, shared: shared.has(d.id) })),
    terms: materialWording(consentLocale(req.query.locale)),
    extensions: SUPPORTED_UPLOAD_EXTENSIONS,
  });
});

router.post('/', activeTrainer, uploadRateLimit, async (req: Request, res: Response, next: NextFunction) => {
  upload.single('file')(req, res, async (err?: unknown) => {
    try {
      if (err) return res.status(400).json({ message: err instanceof Error ? err.message : 'Upload failed.' });
      const parsed = z.object(consentFields).safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
      if (!req.file) return res.status(400).json({ message: 'Choose a file to upload.' });
      const file = req.file;
      await addDocument(req, res, parsed.data, (libraryId) => ingestDocument(libraryId, file));
    } catch (e) {
      next(e);
    }
  });
});

router.post('/links', activeTrainer, uploadRateLimit, async (req: Request, res: Response) => {
  const parsed = z.object({ url: z.string().trim().url().max(2000), ...consentFields }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  const { url, locale } = parsed.data;
  await addDocument(req, res, parsed.data, (libraryId) => ingestUrl(libraryId, url, consentLocale(locale)));
});

router.post('/texts', activeTrainer, uploadRateLimit, async (req: Request, res: Response) => {
  const parsed = z.object({ title: z.string().trim().min(1).max(250), text: z.string().trim().min(20).max(2_000_000), ...consentFields }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  const { title, text } = parsed.data;
  await addDocument(req, res, parsed.data, (libraryId) => ingestText(libraryId, title, text));
});

async function ownDocument(req: Request): Promise<{ libraryId: string; documentId: string } | null> {
  const libraryId = await findLibraryId(req.params.courseId);
  if (!libraryId) return null;
  const found = await prisma.mentorSourceDocument.findFirst({
    where: { id: req.params.documentId, courseId: libraryId, course: { teacherId: req.user!.id } },
    select: { id: true },
  });
  return found ? { libraryId, documentId: found.id } : null;
}

const activeTrainerToShare = (req: Request, res: Response, next: NextFunction) => {
  if (req.body?.share === false) return next();
  requireApproved(req, res, (err?: unknown) => (err ? next(err) : requireCurrentRole('Mentor')(req, res, next)));
};

router.put('/:documentId/sharing', activeTrainerToShare, async (req: Request, res: Response) => {
  const parsed = z.object({ share: z.boolean(), locale: z.string().max(5).optional() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  const own = await ownDocument(req);
  if (!own) return res.status(404).json({ message: 'Document not found.' });
  const userId = req.user!.id;
  if (parsed.data.share) await grantSharing({ userId, courseId: req.params.courseId, documentId: own.documentId, locale: consentLocale(parsed.data.locale) });
  else await revokeSharing(own.documentId, userId);
  res.json({ shared: parsed.data.share });
});

router.delete('/:documentId', async (req: Request, res: Response) => {
  const own = await ownDocument(req);
  if (!own) return res.status(404).json({ message: 'Document not found.' });
  await purgeDocument(own.libraryId, own.documentId, req.user!.id);
  res.json({ ok: true });
});

router.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (err instanceof MaterialLinkError) return res.status(err.status).json({ message: err.message });
  next(err);
});

export default router;
