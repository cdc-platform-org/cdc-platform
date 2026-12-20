/**
 * Express router mounted at `/api/admin/ready-courses` (see server.ts): the ready-made course agent (services/readyCourseAgent).
 * Endpoints (SUPER_ADMIN / MANAGER):
 *   GET   /?kind=AI_READY_MADE|LIVE         courses of ONE kind (ready-made AI courses and live courses never mix)
 *   GET   /sources                          knowledge folders + documents for the picker (only verified ones are pickable)
 *   POST  /                                 create a ready-made course from verified knowledge (DRAFT, built in the background)
 *   POST  /:courseId/build                  start a failed / stale build again
 *   POST  /:courseId/publish                one-click publish to the public catalog
 *   POST  /:courseId/localize-images        make the missing English card/hero images from the Georgian ones (paid image calls, one button)
 *   POST  /:courseId/unpublish              take it off sale (back to DRAFT)
 *   PATCH /:courseId/settings               price, payment type, knowledge folders / documents
 *   PATCH /:courseId/delivery-mode          move a course between the AI and LIVE lists
 *   GET   /:courseId/update-preview         what changed in the knowledge hub, which modules are outdated
 *   POST  /:courseId/update                 re-plan only the outdated modules as a DRAFT version (reviewed in /admin/course-agent/[courseId])
 *   POST  /:courseId/recompute-durations    lessons still at the old fixed 35:00 get a real length ({ dryRun } = preview, the default)
 */
import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { authenticate, requireNotBannedOrDeleted, requireAdminRole } from '../../middleware/auth';
import { rateLimit } from '../../middleware/rateLimit';
import { logAdminAction } from '../../services/account/auditLogService';
import { listFolders } from '../../services/knowledgeBase';
import {
  createReadyCourse, createRagUpdateDraft, isVerifiedStatus, listCoursesByKind, previewRagUpdate, publishReadyCourse, ReadyCourseError, setDeliveryMode,
  localizeCourseImages, recomputeLegacyDurations, startReadyCourseBuild, unpublishReadyCourse, updateReadyCourseSettings,
} from '../../services/readyCourseAgent';
import { createReadyCourseSchema, deliveryModeSchema, readyCourseSettingsSchema, recomputeDurationsSchema } from '../../schemas/readyCourseSchemas';

const router = Router();
router.use(authenticate, requireNotBannedOrDeleted, requireAdminRole('SUPER_ADMIN', 'MANAGER'));

function handle(err: unknown, res: Response) {
  if (err instanceof ReadyCourseError) return res.status(err.status).json({ message: err.message, code: err.code });
  if (err instanceof z.ZodError) return res.status(400).json({ message: 'Invalid input.', issues: err.issues });
  console.error('[admin/ready-courses]', err instanceof Error ? err.message : err);
  return res.status(500).json({ message: 'Unexpected error.' });
}

const audit = (req: Request, action: string, courseId: string, metadata?: Record<string, unknown>) =>
  void logAdminAction({ action, targetType: 'Course', targetId: courseId, performedById: req.user!.id, metadata });

router.get('/', async (req: Request, res: Response) => {
  try {
    const kind = z.enum(['AI_READY_MADE', 'LIVE']).default('AI_READY_MADE').parse(req.query.kind ?? undefined);
    res.json({ data: await listCoursesByKind(kind) });
  } catch (err) {
    handle(err, res);
  }
});

router.get('/sources', async (_req: Request, res: Response) => {
  try {
    const [folders, rows] = await Promise.all([
      listFolders(),
      prisma.cdcKnowledgeDocument.findMany({ where: { chunkIndex: 0 }, orderBy: { title: 'asc' }, select: { sourceFilename: true, title: true, folderId: true, status: true, visibility: true, updatedAt: true } }),
    ]);
    res.json({
      data: {
        // Usable = published AND public: the same rule as services/readyCourseAgent/ragSources.ts.
        folders: folders.map((f) => ({ id: f.id, nameKa: f.nameKa, nameEn: f.nameEn, parentId: f.parentId, verifiedCount: rows.filter((r) => r.folderId === f.id && isVerifiedStatus(r.status) && r.visibility === 'PUBLIC').length })),
        documents: rows.map((r) => ({ key: r.sourceFilename, title: r.title ?? r.sourceFilename, folderId: r.folderId, status: r.status, visibility: r.visibility, verified: isVerifiedStatus(r.status) && r.visibility === 'PUBLIC', updatedAt: r.updatedAt })),
      },
    });
  } catch (err) {
    handle(err, res);
  }
});

router.post('/', async (req: Request, res: Response) => {
  try {
    const input = createReadyCourseSchema.parse(req.body);
    const created = await createReadyCourse(input, req.user!.id);
    audit(req, 'READY_COURSE_CREATE', created.courseId, { priceGel: input.priceGel, billingType: input.billingType, folders: input.folderIds.length, documents: input.sourceKeys.length });
    res.status(202).json({ data: created });
  } catch (err) {
    handle(err, res);
  }
});

router.post('/:courseId/build', async (req: Request, res: Response) => {
  try {
    await startReadyCourseBuild(req.params.courseId);
    audit(req, 'READY_COURSE_REBUILD', req.params.courseId);
    res.status(202).json({ message: 'Build started.' });
  } catch (err) {
    handle(err, res);
  }
});

router.post('/:courseId/publish', async (req: Request, res: Response) => {
  try {
    await publishReadyCourse(req.params.courseId);
    audit(req, 'READY_COURSE_PUBLISH', req.params.courseId);
    res.json({ message: 'Published.' });
  } catch (err) {
    handle(err, res);
  }
});

router.post('/:courseId/localize-images', rateLimit({ windowMs: 60 * 60 * 1000, max: 20, message: 'Too many banner generations. Please try again later.' }), async (req: Request, res: Response) => {
  try {
    const data = await localizeCourseImages(req.params.courseId);
    audit(req, 'course.localize_images_en', req.params.courseId, { made: data.made });
    res.json({ data });
  } catch (err) {
    handle(err, res);
  }
});

router.post('/:courseId/unpublish', async (req: Request, res: Response) => {
  try {
    await unpublishReadyCourse(req.params.courseId);
    audit(req, 'READY_COURSE_UNPUBLISH', req.params.courseId);
    res.json({ message: 'Taken off sale.' });
  } catch (err) {
    handle(err, res);
  }
});

router.patch('/:courseId/settings', async (req: Request, res: Response) => {
  try {
    const patch = readyCourseSettingsSchema.parse(req.body);
    await updateReadyCourseSettings(req.params.courseId, patch);
    audit(req, 'READY_COURSE_SETTINGS', req.params.courseId, { fields: Object.keys(patch), priceGel: patch.priceGel, billingType: patch.billingType });
    res.json({ message: 'Saved.' });
  } catch (err) {
    handle(err, res);
  }
});

router.patch('/:courseId/delivery-mode', async (req: Request, res: Response) => {
  try {
    const { deliveryMode } = deliveryModeSchema.parse(req.body);
    await setDeliveryMode(req.params.courseId, deliveryMode);
    audit(req, 'COURSE_DELIVERY_MODE_SET', req.params.courseId, { deliveryMode });
    res.json({ message: 'Saved.' });
  } catch (err) {
    handle(err, res);
  }
});

router.get('/:courseId/update-preview', async (req: Request, res: Response) => {
  try {
    res.json({ data: await previewRagUpdate(req.params.courseId) });
  } catch (err) {
    handle(err, res);
  }
});

router.post('/:courseId/update', async (req: Request, res: Response) => {
  try {
    const result = await createRagUpdateDraft(req.params.courseId);
    audit(req, 'READY_COURSE_UPDATE_DRAFT', req.params.courseId, { versionId: result.versionId, modules: result.preview.outdatedModules.map((m) => m.position) });
    res.status(201).json({ data: result });
  } catch (err) {
    handle(err, res);
  }
});

router.post('/:courseId/recompute-durations', async (req: Request, res: Response) => {
  try {
    const { dryRun } = recomputeDurationsSchema.parse(req.body ?? {});
    const data = await recomputeLegacyDurations(req.params.courseId, { dryRun });
    if (!dryRun) audit(req, 'READY_COURSE_RECOMPUTE_DURATIONS', req.params.courseId, { changed: data.changes.length, skipped: data.skipped });
    res.json({ data });
  } catch (err) {
    handle(err, res);
  }
});

export default router;
