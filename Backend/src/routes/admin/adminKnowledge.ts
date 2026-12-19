/**
 * Express router mounted at `/api/admin/knowledge` (see server.ts).
 * Endpoints:
 *   GET /                                       - PUBLIC (no auth): only documents with status PUBLISHED and visibility PUBLIC
 *   GET /sources
 *   POST /upload                                - optional form fields folderId and visibility (PUBLIC | INTERNAL); versioned:
 *                                                 same text = 200 DUPLICATE, new text = new version (old one to the trash)
 *   DELETE /sources/:filename                   - delete for good: only a document in the trash (ARCHIVED), else 409 NOT_IN_TRASH
 *   GET /gaps?status=OPEN|ADDED|DISMISSED|ALL   - "resources to add": topics Aia found no material for (+ whether the base covers them now)
 *   PATCH /gaps/:id                             - mark a topic added / dismissed / open again
 *   ...everything of routes/admin/adminKnowledgeLibrary.ts (folders, documents, reindex, curator), mounted after the admin guard
 *   ...everything of routes/admin/adminKnowledgeIngestion.ts (bulk import, folder discovery, transcript distillation), same guard
 *   /hub/...                                   - Aia's tools, links and media (routes/admin/adminAiaHub.ts), after the admin guard
 * The gaps come from services/aiaKnowledge (the check Aia runs before showing a new course);
 * uploading, deleting or publishing a document resets the knowledge index at once.
 */
import { Router, Request, Response } from 'express';
import multer from 'multer';
import { prisma } from '../../lib/prisma';
import { authenticate, requireAdminRole } from '../../middleware/auth';
import { parseDocumentToMarkdown, chunkMarkdown, DocumentParseError } from '../../services/ai/documentParserService';
import { logAdminAction } from '../../services/account/auditLogService';
import { listKnowledgeGaps, setKnowledgeGapStatus } from '../../services/aiaKnowledge';
import { DEFAULT_FOLDER_SLUG, EMBED_BATCH_LIMIT, KnowledgeLibraryError, embedPendingChunks, folderIdBySlug, indexDocument, purgeDocument, updateDocument, writeVersionedDocument } from '../../services/knowledgeBase';
import knowledgeIngestionRouter from './adminKnowledgeIngestion';
import { gapListQuerySchema, gapUpdateSchema } from '../../schemas/aiaKnowledgeGapSchemas';
import knowledgeLibraryRouter from './adminKnowledgeLibrary';
import aiaHubRouter from './adminAiaHub';

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  fileFilter: (req: Request, file: Express.Multer.File, cb: multer.FileFilterCallback) => {
    const allowedExt = /\.(pdf|docx|md|txt)$/i;
    if (allowedExt.test(file.originalname)) cb(null, true);
    else cb(new Error('Only PDF, DOCX, or Markdown (.md) files are allowed.'));
  },
  limits: { fileSize: 20 * 1024 * 1024 }, // 20MB — source documents, not images
});

// Public — Frontend's pages/api/chat.ts fetches this at request time to
// build the Gemini system prompt. No auth, so it serves ONLY what may be shown to any
// visitor: status PUBLISHED and visibility PUBLIC. A DRAFT (e.g. from the curator agent), an
// ARCHIVED or an INTERNAL document never leaves the admin panel, and only the fields the
// assistant needs are selected - never the new library columns (creator, gap, links, folder).
router.get('/', async (req: Request, res: Response) => {
  const documents = await prisma.cdcKnowledgeDocument.findMany({
    where: { status: 'PUBLISHED', visibility: 'PUBLIC' },
    select: { id: true, sourceFilename: true, chunkIndex: true, totalChunks: true, content: true, createdAt: true, updatedAt: true },
    orderBy: [{ sourceFilename: 'asc' }, { chunkIndex: 'asc' }],
  });
  res.json({ data: documents });
});

router.use(authenticate, requireAdminRole('SUPER_ADMIN', 'MANAGER'));
router.use(knowledgeLibraryRouter);
router.use(knowledgeIngestionRouter);
router.use('/hub', aiaHubRouter);

// Grouped by source file, one row per uploaded document — the admin UI's
// "list of active learned documents" view (not the raw per-chunk rows).
router.get('/sources', async (req: Request, res: Response) => {
  const documents = await prisma.cdcKnowledgeDocument.findMany({
    orderBy: [{ sourceFilename: 'asc' }, { chunkIndex: 'asc' }],
  });
  const bySource = new Map<string, { sourceFilename: string; totalChunks: number; totalChars: number; updatedAt: Date }>();
  for (const doc of documents) {
    const existing = bySource.get(doc.sourceFilename);
    if (existing) {
      existing.totalChars += doc.content.length;
      if (doc.updatedAt > existing.updatedAt) existing.updatedAt = doc.updatedAt;
    } else {
      bySource.set(doc.sourceFilename, {
        sourceFilename: doc.sourceFilename,
        totalChunks: doc.totalChunks,
        totalChars: doc.content.length,
        updatedAt: doc.updatedAt,
      });
    }
  }
  res.json({ data: Array.from(bySource.values()) });
});

// Upload (or re-sync, by uploading the same filename again) — parses the buffer to Markdown, chunks it and writes it as the next
// version of that file in one transaction: a re-sync never leaves stale + fresh chunks mixed together, and the replaced text stays
// restorable in the trash instead of being overwritten.
router.post(
  '/upload',
  (req: Request, res: Response, next) => {
    upload.single('file')(req, res, (err: any) => {
      if (!err) return next();
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({ message: 'File exceeds the 20MB limit.' });
      }
      return res.status(400).json({ message: err.message || 'Only PDF, DOCX, or Markdown (.md) files are allowed.' });
    });
  },
  async (req: Request, res: Response) => {
    if (!req.file) return res.status(400).json({ message: 'No file was selected.' });

    let markdown: string;
    try {
      markdown = await parseDocumentToMarkdown(req.file.buffer, req.file.mimetype, req.file.originalname);
    } catch (err) {
      const message = err instanceof DocumentParseError ? err.message : 'Failed to parse this document.';
      return res.status(400).json({ message });
    }

    const chunks = chunkMarkdown(markdown);
    const sourceFilename = req.file.originalname;

    // Optional form fields. A re-sync (same file name) keeps the folder / status / visibility the document already has
    // unless the admin sets them again: re-uploading an INTERNAL document must never turn it public by accident.
    const visibilityField = typeof req.body?.visibility === 'string' ? req.body.visibility : undefined;
    if (visibilityField !== undefined && visibilityField !== 'PUBLIC' && visibilityField !== 'INTERNAL') return res.status(400).json({ message: 'visibility must be PUBLIC or INTERNAL.' });
    const folderField = typeof req.body?.folderId === 'string' && req.body.folderId ? req.body.folderId : undefined;
    if (folderField && !(await prisma.knowledgeFolder.findUnique({ where: { id: folderField }, select: { id: true } }))) return res.status(400).json({ message: 'No such folder.' });
    const existing = await prisma.cdcKnowledgeDocument.findFirst({ where: { sourceFilename }, orderBy: { chunkIndex: 'asc' } });

    // Uploading again is an admin's explicit act: a file that sits in the trash comes back as VERIFIED (a new version).
    const status = existing && existing.status !== 'ARCHIVED' ? existing.status : 'PUBLISHED';
    const visibility = visibilityField ?? existing?.visibility ?? 'PUBLIC';
    // Versioned (services/knowledgeBase/versioning.ts): the same text again changes nothing and makes no second set of vectors; a
    // new text becomes the next version under the same name, and the previous one moves to the trash ("ჩანაცვლდა განახლებული ვერსიით").
    let written: Awaited<ReturnType<typeof writeVersionedDocument>>;
    try {
      written = await writeVersionedDocument(
        {
          sourceFilename,
          canonicalKey: existing?.canonicalKey ?? `file:${sourceFilename}`,
          chunks,
          folderId: folderField ?? existing?.folderId ?? (await folderIdBySlug(DEFAULT_FOLDER_SLUG)),
          status,
          visibility,
          resourceType: existing?.resourceType ?? 'MANUAL_UPLOAD',
          createdBy: existing?.createdBy ?? 'ADMIN',
          title: existing?.title ?? null,
          toolKey: existing?.toolKey ?? null,
          sourceUrl: existing?.sourceUrl ?? null,
          officialInstallUrl: existing?.officialInstallUrl ?? null,
          sourceDomain: existing?.sourceDomain ?? null,
          verifiedAt: existing?.verifiedAt ?? null,
          freshnessCheckedAt: existing?.freshnessCheckedAt ?? null,
          sourceGapId: existing?.sourceGapId ?? null,
        },
        { index: false } // chunked below without waiting for the embeddings
      );
    } catch (err) {
      if (err instanceof KnowledgeLibraryError) return res.status(err.status).json({ message: err.message, code: err.code });
      throw err;
    }
    if (written.outcome === 'DUPLICATE') {
      // Same text: no new version. A visibility or folder chosen for THIS file still applies (that was always part of a re-sync);
      // the answer reports what the document really is, never just what was asked.
      let actual = { status: written.status, visibility: written.visibility };
      const change = written.sourceFilename === sourceFilename ? { ...(visibilityField && visibilityField !== written.visibility ? { visibility: visibilityField } : {}), ...(folderField && folderField !== existing?.folderId ? { folderId: folderField } : {}) } : {};
      if (Object.keys(change).length > 0) {
        try {
          const updated = await updateDocument(sourceFilename, change);
          actual = { status: updated.status, visibility: updated.visibility };
        } catch (err) {
          if (err instanceof KnowledgeLibraryError) return res.status(err.status).json({ message: err.message, code: err.code });
          throw err;
        }
      }
      return res.status(200).json({ data: { sourceFilename: written.sourceFilename, totalChunks: chunks.length, ...actual, outcome: 'DUPLICATE', version: written.version } });
    }

    // A public document is searchable: cut it into chunks now; the embeddings are filled in right after the answer.
    if (status === 'PUBLISHED' && visibility === 'PUBLIC') {
      await indexDocument(sourceFilename, { embed: false });
      void embedPendingChunks(EMBED_BATCH_LIMIT, sourceFilename).catch((err) => console.warn('[knowledgeBase] background embedding failed:', err instanceof Error ? err.message : err));
    }

    await logAdminAction({
      action: 'cdc-knowledge.upload',
      targetType: 'CdcKnowledgeDocument',
      targetId: sourceFilename,
      performedById: req.user!.id,
      metadata: { status, visibility, version: written.version, trashed: written.trashed },
    });

    res.status(201).json({ data: { sourceFilename, totalChunks: chunks.length, status, visibility, outcome: written.outcome, version: written.version, trashed: written.trashed } });
  }
);

router.delete('/sources/:filename', async (req: Request, res: Response) => {
  const sourceFilename = decodeURIComponent(req.params.filename);
  // Hard delete is a human admin's act and only from the trash (services/knowledgeBase/lifecycle.ts); chunk rows go with it.
  try {
    await purgeDocument(sourceFilename);
  } catch (err) {
    if (err instanceof KnowledgeLibraryError) return res.status(err.status).json({ message: err.message, code: err.code });
    throw err;
  }

  await logAdminAction({
    action: 'cdc-knowledge.delete',
    targetType: 'CdcKnowledgeDocument',
    targetId: sourceFilename,
    performedById: req.user!.id,
  });

  res.status(204).send();
});

// The "resources to add" list: topics Aia was asked to build a course on while the base held no material.
// `blocking` says whether Aia currently refuses such topics (AIA_REQUIRE_KNOWLEDGE) or only records them.
router.get('/gaps', async (req: Request, res: Response) => {
  const parsed = gapListQuerySchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  res.json({ data: await listKnowledgeGaps(parsed.data.status) });
});

router.patch('/gaps/:id', async (req: Request, res: Response) => {
  const parsed = gapUpdateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  const updated = await setKnowledgeGapStatus(req.params.id, parsed.data.status, req.user!.id, parsed.data.note);
  if (!updated) return res.status(404).json({ message: 'No such topic.' });

  await logAdminAction({
    action: 'aia-knowledge-gap.update',
    targetType: 'AiaKnowledgeGap',
    targetId: updated.id,
    performedById: req.user!.id,
    metadata: { status: updated.status },
  });

  res.json({ data: updated });
});

export default router;
