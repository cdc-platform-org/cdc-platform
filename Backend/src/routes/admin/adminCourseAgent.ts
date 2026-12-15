/**
 * Express router mounted at `/api/admin/course-agent` (see server.ts).
 * Endpoints:
 *   GET    /:courseId                      config, sources, versions, recent runs
 *   PUT    /:courseId/config               create/update the agent config
 *   POST   /:courseId/sources              add a curated source link
 *   DELETE /:courseId/sources/:sourceId
 *   POST   /:courseId/refresh              manual refresh (always creates a DRAFT, never auto-publishes)
 *   GET    /pending-updates                proposals waiting for a decision (all courses) + courses whose review is due
 *   GET    /versions/:versionId            version with its items
 *   GET    /versions/:versionId/review     Before / After of every change against the live version, sources, review dates
 *   PATCH  /versions/:versionId/items/:stableKey   edit the text of one item of a DRAFT proposal
 *   POST   /versions/:versionId/publish    confirm: this proposal becomes what the course uses (students keep progress and certificates)
 *   POST   /versions/:versionId/reject
 *   POST   /versions/:versionId/rollback   restore a previously published version
 */
import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { authenticate, requireNotBannedOrDeleted, requireAdminRole } from '../../middleware/auth';
import { logAdminAction } from '../../services/account/auditLogService';
import { findForbiddenCopy } from '../../config/courseCopyStandards';
import { refreshCourseKnowledge, rollbackToVersion, KnowledgeError, getReviewView, listPendingUpdates, editDraftItem, editSchema } from '../../services/courseKnowledge';
import { isOfficialUrl } from '../../services/knowledgeCurator/sourceRegistry';
// A ready-made course's update proposal also rewrites its outdated modules' lessons on publish, and drops its fresh sources on reject.
import { publishCourseVersion, rejectCourseVersion, ReadyCourseError } from '../../services/readyCourseAgent';
import { assertLinkableMentorCourse, MaterialLinkError } from '../../services/materialRights/library';

const router = Router();
router.use(authenticate, requireNotBannedOrDeleted, requireAdminRole('SUPER_ADMIN', 'MANAGER'));

const SUPPORTED = ['ka', 'en', 'de', 'es', 'fr', 'uk', 'tr', 'hy', 'az'] as const;

const configSchema = z.object({
  topic: z.string().min(10).max(4000),
  mentorCourseId: z.string().uuid().nullable().optional(),
  targetLanguage: z.enum(SUPPORTED).optional(),
  supportedLocales: z.array(z.enum(SUPPORTED)).min(1).optional(),
  persona: z.record(z.string(), z.unknown()).nullable().optional(),
  descriptionByLocale: z.partialRecord(z.enum(SUPPORTED), z.string().max(6000)).nullable().optional(),
  systemPromptExtra: z.string().max(4000).nullable().optional(),
  autoUpdateEnabled: z.boolean().optional(),
  autoPublish: z.boolean().optional(),
  updateIntervalDays: z.number().int().min(1).max(30).optional(),
  // Managed review profile: official allow-listed sources only, news of the last N days only, lesson pass bar (null = off).
  officialSourcesOnly: z.boolean().optional(),
  newsWindowDays: z.number().int().min(1).max(90).nullable().optional(),
  lessonPassScore: z.number().int().min(0).max(100).nullable().optional(),
  maxCostUsdPerRun: z.number().min(0.05).max(20).optional(),
  minValidRatio: z.number().min(0.1).max(1).optional(),
});

const sourceSchema = z.object({
  url: z.string().url().max(1000).refine((u) => /^https:\/\//i.test(u), 'Only https links are allowed.'),
  label: z.string().min(2).max(120),
  kind: z.enum(['RSS', 'PAGE']).default('PAGE'),
});

function handle(err: unknown, res: Response) {
  if (err instanceof KnowledgeError || err instanceof ReadyCourseError) return res.status(err.status).json({ message: err.message });
  if (err instanceof z.ZodError) return res.status(400).json({ message: 'Invalid input.', issues: err.issues });
  console.error('[admin/course-agent]', err);
  return res.status(500).json({ message: 'Unexpected error.' });
}

router.get('/pending-updates', async (_req: Request, res: Response) => {
  res.json({ data: await listPendingUpdates() });
});

router.get('/versions/:versionId/review', async (req: Request, res: Response) => {
  try {
    res.json({ data: await getReviewView(req.params.versionId) });
  } catch (err) {
    handle(err, res);
  }
});

router.patch('/versions/:versionId/items/:stableKey', async (req: Request, res: Response) => {
  try {
    const patch = editSchema.parse(req.body);
    const edited = await editDraftItem(req.params.versionId, req.params.stableKey, patch, req.user!.id);
    void logAdminAction({ action: 'COURSE_KNOWLEDGE_EDIT', targetType: 'CourseKnowledgeVersion', targetId: req.params.versionId, performedById: req.user!.id, metadata: { stableKey: req.params.stableKey, fields: Object.keys(patch) } });
    res.json({ data: edited });
  } catch (err) {
    handle(err, res);
  }
});

router.get('/versions/:versionId', async (req: Request, res: Response) => {
  const version = await prisma.courseKnowledgeVersion.findUnique({ where: { id: req.params.versionId }, include: { items: { orderBy: { stableKey: 'asc' } } } });
  if (!version) return res.status(404).json({ message: 'Version not found.' });
  res.json({ data: version });
});

router.post('/versions/:versionId/publish', async (req: Request, res: Response) => {
  try {
    await publishCourseVersion(req.params.versionId, req.user!.id);
    void logAdminAction({ action: 'COURSE_KNOWLEDGE_PUBLISH', targetType: 'CourseKnowledgeVersion', targetId: req.params.versionId, performedById: req.user!.id });
    res.json({ message: 'Published.' });
  } catch (err) {
    handle(err, res);
  }
});

router.post('/versions/:versionId/reject', async (req: Request, res: Response) => {
  try {
    const { reason } = z.object({ reason: z.string().min(3).max(500) }).parse(req.body);
    await rejectCourseVersion(req.params.versionId, reason, req.user!.id);
    void logAdminAction({ action: 'COURSE_KNOWLEDGE_REJECT', targetType: 'CourseKnowledgeVersion', targetId: req.params.versionId, performedById: req.user!.id, metadata: { reason } });
    res.json({ message: 'Rejected.' });
  } catch (err) {
    handle(err, res);
  }
});

router.post('/versions/:versionId/rollback', async (req: Request, res: Response) => {
  try {
    await rollbackToVersion(req.params.versionId, req.user!.id);
    void logAdminAction({ action: 'COURSE_KNOWLEDGE_ROLLBACK', targetType: 'CourseKnowledgeVersion', targetId: req.params.versionId, performedById: req.user!.id });
    res.json({ message: 'Restored.' });
  } catch (err) {
    handle(err, res);
  }
});

router.get('/:courseId', async (req: Request, res: Response) => {
  const courseId = req.params.courseId;
  const [config, sources, versions, runs] = await Promise.all([
    prisma.courseAgentConfig.findUnique({ where: { courseId } }),
    prisma.courseKnowledgeSource.findMany({ where: { courseId }, orderBy: { createdAt: 'asc' } }),
    prisma.courseKnowledgeVersion.findMany({
      where: { courseId },
      orderBy: { version: 'desc' },
      take: 20,
      select: { id: true, version: true, status: true, generatedBy: true, summary: true, diff: true, validationReport: true, costUsd: true, publishedAt: true, rejectedReason: true, createdAt: true, _count: { select: { items: true } } },
    }),
    prisma.courseKnowledgeUpdateRun.findMany({ where: { courseId }, orderBy: { startedAt: 'desc' }, take: 20 }),
  ]);
  res.json({ data: { config, sources, versions, runs } });
});

router.put('/:courseId/config', async (req: Request, res: Response) => {
  try {
    const courseId = req.params.courseId;
    const body = configSchema.parse(req.body);
    const course = await prisma.course.findUnique({ where: { id: courseId }, select: { id: true } });
    if (!course) return res.status(404).json({ message: 'Course not found.' });
    const { persona, descriptionByLocale, ...rest } = body;
    // Copy standard: "free lessons for N days", never a "free N-day trial".
    for (const [locale, text] of Object.entries(descriptionByLocale ?? {})) {
      const bad = findForbiddenCopy(text, locale);
      if (bad.length > 0) return res.status(400).json({ message: `Description (${locale}) uses a forbidden phrase: "${bad[0]}". Use "free lessons for N days".` });
    }
    const before = await prisma.courseAgentConfig.findUnique({ where: { courseId }, select: { officialSourcesOnly: true, autoPublish: true, lessonPassScore: true, newsWindowDays: true, ragBuildStatus: true, mentorCourseId: true } });
    // A course built by the ready-made course agent owns its AI-teacher structure (a rebuild or update rewrites it): pointing it at
    // another structure, e.g. a teacher's own class, would let a rebuild overwrite that class.
    if (before?.ragBuildStatus && rest.mentorCourseId !== undefined && rest.mentorCourseId !== before.mentorCourseId) {
      return res.status(409).json({ message: 'The AI-teacher structure of an agent-built course cannot be changed.' });
    }
    // A course that reads official sources only has a human in the loop for every change: a machine never publishes it.
    if ((rest.officialSourcesOnly ?? before?.officialSourcesOnly ?? false) && (rest.autoPublish ?? before?.autoPublish ?? false)) {
      return res.status(400).json({ message: 'A course with official sources only needs an admin decision for every update: turn auto-publish off.' });
    }
    // One AI-teacher structure belongs to ONE catalog course: sharing it would let access to a cheap course open another course's AI teacher.
    if (rest.mentorCourseId && (await prisma.courseAgentConfig.findFirst({ where: { mentorCourseId: rest.mentorCourseId, courseId: { not: courseId } }, select: { id: true } }))) {
      return res.status(409).json({ message: 'This AI-teacher structure already belongs to another course.' });
    }
    // Only a CHANGE of the link is checked, so existing configurations keep saving.
    if (rest.mentorCourseId && rest.mentorCourseId !== before?.mentorCourseId) {
      try {
        await assertLinkableMentorCourse(rest.mentorCourseId, courseId);
      } catch (err) {
        if (err instanceof MaterialLinkError) return res.status(err.status).json({ message: err.message });
        throw err;
      }
    }
    const data = {
      ...rest,
      persona: persona === null ? undefined : (persona as object | undefined),
      descriptionByLocale: descriptionByLocale === null ? undefined : (descriptionByLocale as object | undefined),
    };
    const saved = await prisma.courseAgentConfig.upsert({
      where: { courseId },
      create: { courseId, ...data, nextKnowledgeUpdateAt: new Date() },
      update: data,
    });
    // The settings that decide how much a human controls (and what counts as a pass) are logged with their old and new values.
    const changed: Record<string, { from: unknown; to: unknown }> = {};
    for (const key of ['officialSourcesOnly', 'autoPublish', 'lessonPassScore', 'newsWindowDays'] as const) {
      if (body[key] !== undefined && body[key] !== (before?.[key] ?? null)) changed[key] = { from: before?.[key] ?? null, to: body[key] };
    }
    void logAdminAction({ action: 'COURSE_AGENT_CONFIG_UPDATE', targetType: 'Course', targetId: courseId, performedById: req.user!.id, metadata: { fields: Object.keys(body), changed } });
    res.json({ data: saved });
  } catch (err) {
    handle(err, res);
  }
});

router.post('/:courseId/sources', async (req: Request, res: Response) => {
  try {
    const courseId = req.params.courseId;
    const body = sourceSchema.parse(req.body);
    const cfg = await prisma.courseAgentConfig.findUnique({ where: { courseId }, select: { officialSourcesOnly: true } });
    if (cfg?.officialSourcesOnly && !isOfficialUrl(body.url)) return res.status(400).json({ message: 'This course reads official sources only: the host of this link is not on the official allow-list (knowledgeCurator/sourceRegistry.ts).' });
    const created = await prisma.courseKnowledgeSource.upsert({
      where: { courseId_url: { courseId, url: body.url } },
      create: { courseId, ...body },
      update: { label: body.label, kind: body.kind, active: true },
    });
    void logAdminAction({ action: 'COURSE_KNOWLEDGE_SOURCE_ADD', targetType: 'Course', targetId: courseId, performedById: req.user!.id, metadata: { url: body.url } });
    res.status(201).json({ data: created });
  } catch (err) {
    handle(err, res);
  }
});

router.delete('/:courseId/sources/:sourceId', async (req: Request, res: Response) => {
  const result = await prisma.courseKnowledgeSource.deleteMany({ where: { id: req.params.sourceId, courseId: req.params.courseId } });
  if (result.count === 0) return res.status(404).json({ message: 'Source not found.' });
  void logAdminAction({ action: 'COURSE_KNOWLEDGE_SOURCE_REMOVE', targetType: 'Course', targetId: req.params.courseId, performedById: req.user!.id, metadata: { sourceId: req.params.sourceId } });
  res.json({ message: 'Removed.' });
});

// Manual refresh. Always a DRAFT for review - the admin publishes it afterwards.
router.post('/:courseId/refresh', async (req: Request, res: Response) => {
  const outcome = await refreshCourseKnowledge(req.params.courseId, 'ADMIN_MANUAL');
  void logAdminAction({ action: 'COURSE_KNOWLEDGE_REFRESH', targetType: 'Course', targetId: req.params.courseId, performedById: req.user!.id, metadata: { ...outcome } });
  res.status(outcome.status === 'FAILED' ? 502 : 200).json({ data: outcome });
});

export default router;
