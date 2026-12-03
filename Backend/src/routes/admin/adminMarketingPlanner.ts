/**
 * Express router mounted at `/api/admin/marketing-planner` (see server.ts).
 * The AI marketing planner's admin API — logic in services/marketingPlanner/.
 * Endpoints:
 *   GET    /overview?week=ISO           settings, status, the week's posts
 *   PUT    /settings
 *   POST   /plan            { week?, replaceDrafts? }   start planning (202)
 *   POST   /posts/generate  { week?, platform: facebook|instagram|both, mode?: append }
 *                           add 1 draft (or an FB+IG pair), nothing replaced (202)
 *   PATCH  /posts/:id       { caption?, hashtags?, scheduledAt? }
 *   POST   /posts/:id/rewrite   { feedback? }
 *   POST   /posts/:id/approve
 *   POST   /posts/:id/reject    { reason? }
 *   POST   /posts/:id/published
 *   POST   /posts/:id/unapprove
 *   POST   /posts/:id/publish-now          approved auto post -> next scheduler tick (<= 5 min)
 *   POST   /posts/:id/requeue              stuck PUBLISHED-without-Meta post -> back to the queue (audit-logged)
 *   POST   /posts/:id/regenerate-visuals   new brand-kit visuals (draft/rejected only, 202)
 *   DELETE /posts/:id
 *   GET    /social/status       which platforms auto-publish, missing env, calendar share email
 *   POST   /social/test         Meta "Test connection" (page name, IG username, token expiry)
 * Approving a post schedules it: with the Meta env set it is published at
 * its time by services/social/ (scheduler in server.ts) and mirrored in
 * Google Calendar; without it the old copy-and-mark-published flow stays.
 * Nothing is published that an admin did not approve. Posts mirrored from the
 * Autonomous CMO (source CMO) are approved here too; their CMO campaign can
 * also be approved as a whole via /api/admin/cmo/campaigns/:id/approve.
 */
import { Router, Request, Response } from 'express';
import { onPostApproved, onPostUnscheduled, socialStatus, testMetaConnection } from '../../services/social';
import { publishNow, PublishFlowError, requeuePost } from '../../services/social/publisher';
import { logAdminAction } from '../../services/account/auditLogService';
import { regenerateVisuals } from '../../services/social/formatDrafts';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { authenticate, requireAdminRole } from '../../middleware/auth';
import {
  composeCaption,
  getPlannerSettings,
  nextWeekStart,
  planWeekPosts,
  addPosts,
  firstOpenDay,
  plannerStatus,
  PlannerError,
  rewritePost,
  settingsUpdateSchema,
  updatePlannerSettings,
  weekStartTbilisi,
} from '../../services/marketingPlanner';

const router = Router();
router.use(authenticate, requireAdminRole('SUPER_ADMIN', 'MANAGER'));

type PostRow = Awaited<ReturnType<typeof prisma.marketingPost.findFirstOrThrow>>;
const view = (p: PostRow & { product?: { id: string; title: string } | null; cmoTask?: { campaignId: string } | null }) => ({
  ...p,
  campaignId: p.cmoTask?.campaignId ?? null,
  // CMO captions already carry their link and tags; stories carry no caption at all.
  fullText: p.source === 'CMO' || p.mediaType === 'STORY' ? p.caption : composeCaption(p.platform as 'FACEBOOK' | 'INSTAGRAM', p.caption, p.hashtags, p.productUrl),
});

function handle(res: Response, err: unknown) {
  if (err instanceof PlannerError || err instanceof PublishFlowError) return res.status(err.status).json({ message: err.message });
  throw err;
}

const weekQuery = z.object({ week: z.string().datetime().optional() });

router.get('/overview', async (req: Request, res: Response) => {
  const q = weekQuery.safeParse(req.query);
  if (!q.success) return res.status(400).json({ errors: q.error.errors });
  const week = q.data.week ? weekStartTbilisi(new Date(q.data.week)) : nextWeekStart();
  const posts = await prisma.marketingPost.findMany({
    where: { weekStart: week },
    include: { product: { select: { id: true, title: true } }, cmoTask: { select: { campaignId: true } } },
    orderBy: { scheduledAt: 'asc' },
  });
  res.json({
    data: { week: week.toISOString(), settings: await getPlannerSettings(), status: plannerStatus(), posts: posts.map(view) },
  });
});

router.put('/settings', async (req: Request, res: Response) => {
  const parsed = settingsUpdateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.errors });
  res.json({ data: await updatePlannerSettings(parsed.data) });
});

const planSchema = z.object({ week: z.string().datetime().optional(), replaceDrafts: z.boolean().optional().default(false) });

router.post('/plan', async (req: Request, res: Response) => {
  const parsed = planSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.errors });
  const week = parsed.data.week ? weekStartTbilisi(new Date(parsed.data.week)) : nextWeekStart();
  // Planning a week that is already over makes no sense; the running week is planned from tomorrow.
  if (firstOpenDay(week) > 6) return res.status(400).json({ message: 'No days left in this week.' });
  try {
    // Fire and forget; errors land in plannerStatus().lastError.
    void planWeekPosts(week, parsed.data.replaceDrafts);
    res.status(202).json({ data: { week: week.toISOString() } });
  } catch (err) {
    handle(res, err);
  }
});

const generateSchema = z.object({
  week: z.string().datetime().optional(),
  platform: z.enum(['facebook', 'instagram', 'both']),
  // Only append exists: these buttons never touch the week's other posts.
  mode: z.literal('append').optional().default('append'),
});

router.post('/posts/generate', async (req: Request, res: Response) => {
  const parsed = generateSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.errors });
  const week = parsed.data.week ? weekStartTbilisi(new Date(parsed.data.week)) : nextWeekStart();
  if (firstOpenDay(week) > 6) return res.status(400).json({ message: 'No days left in this week.' });
  try {
    void addPosts(week, parsed.data.platform);
    res.status(202).json({ data: { week: week.toISOString(), platform: parsed.data.platform } });
  } catch (err) {
    handle(res, err);
  }
});

const editSchema = z.object({
  caption: z.string().trim().min(1).max(2200).optional(),
  hashtags: z.array(z.string().trim().min(1).max(40)).max(15).optional(),
  scheduledAt: z.string().datetime().optional(),
});

async function loadPost(id: string) {
  const post = await prisma.marketingPost.findUnique({ where: { id } });
  if (!post) throw new PlannerError('Post not found.', 404);
  return post;
}

router.patch('/posts/:id', async (req: Request, res: Response) => {
  const parsed = editSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.errors });
  try {
    const post = await loadPost(req.params.id);
    if (post.status === 'PUBLISHED') throw new PlannerError('A published post can no longer be edited.');
    const { caption, hashtags, scheduledAt } = parsed.data;
    const updated = await prisma.marketingPost.update({
      where: { id: post.id },
      data: {
        ...(caption !== undefined && caption !== post.caption
          ? // Keep the agent's first version so it can learn from the edit.
            { caption, originalCaption: post.originalCaption ?? post.caption }
          : {}),
        ...(hashtags ? { hashtags: hashtags.map((h) => h.replace(/^#+/, '').replace(/\s+/g, '')) } : {}),
        ...(scheduledAt ? { scheduledAt: new Date(scheduledAt) } : {}),
      },
    });
    // An edited approved post is re-scheduled: calendar event and, for a native
    // FB schedule, the Meta post (deleted and recreated with the new text/time).
    if ((scheduledAt || caption !== undefined || hashtags) && updated.status === 'APPROVED') await onPostApproved(updated.id).catch(() => undefined);
    const fresh = await loadPost(updated.id);
    return res.json({ data: view(fresh) });
  } catch (err) {
    handle(res, err);
  }
});

const rewriteSchema = z.object({ feedback: z.string().trim().max(500).optional() });

router.post('/posts/:id/rewrite', async (req: Request, res: Response) => {
  const parsed = rewriteSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.errors });
  try {
    res.json({ data: view(await rewritePost(req.params.id, parsed.data.feedback || undefined)) });
  } catch (err) {
    handle(res, err);
  }
});

// Status moves allowed from each state; anything else is a 400.
const MOVES: Record<string, { from: string[]; to: string }> = {
  approve: { from: ['DRAFT', 'REJECTED'], to: 'APPROVED' },
  reject: { from: ['DRAFT', 'APPROVED'], to: 'REJECTED' },
  published: { from: ['APPROVED'], to: 'PUBLISHED' },
  unapprove: { from: ['APPROVED'], to: 'DRAFT' },
};
const rejectSchema = z.object({ reason: z.string().trim().max(500).optional() });

router.post('/posts/:id/:action(approve|reject|published|unapprove)', async (req: Request, res: Response) => {
  const move = MOVES[req.params.action];
  const body = rejectSchema.safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ errors: body.error.errors });
  try {
    const post = await loadPost(req.params.id);
    if (!move.from.includes(post.status)) throw new PlannerError(`Cannot ${req.params.action} a ${post.status} post.`);
    // "Mark published" is only for the manual copy flow. With auto-publishing the
    // post is (or will be) published by us or by Meta; marking it published by hand
    // would stop our scheduler and the post would never reach Meta.
    if (move.to === 'PUBLISHED' && ['SCHEDULED', 'PUBLISHING', 'META_SCHEDULED'].includes(post.publishStatus ?? '')) {
      throw new PlannerError('This post is published automatically; it cannot be marked as published by hand.', 409);
    }
    // An admin approves what they saw: never a post whose brand-kit visuals are missing or still rendering.
    if (move.to === 'APPROVED' && post.visualsStatus && post.visualsStatus !== 'READY') {
      throw new PlannerError(post.visualsStatus === 'PENDING' ? 'The visuals are still being generated.' : 'The visuals failed; regenerate them first.', 409);
    }
    const now = new Date();
    const updated = await prisma.marketingPost.update({
      where: { id: post.id },
      data: {
        status: move.to,
        ...(move.to === 'APPROVED' ? { approvedAt: now, approvedById: req.user!.id, rejectionReason: null } : {}),
        ...(move.to === 'DRAFT' ? { approvedAt: null, approvedById: null } : {}),
        ...(move.to === 'REJECTED' ? { rejectionReason: body.data.reason || null } : {}),
        ...(move.to === 'PUBLISHED' ? { publishedAt: now } : {}),
      },
    });
    let calendarWarning: string | null = null;
    if (move.to === 'APPROVED') calendarWarning = (await onPostApproved(updated.id)).calendarWarning;
    else if (move.to === 'DRAFT' || move.to === 'REJECTED') calendarWarning = (await onPostUnscheduled(updated.id)).metaError;
    const fresh = await loadPost(updated.id);
    res.json({ data: view(fresh), ...(calendarWarning ? { warning: calendarWarning } : {}) });
  } catch (err) {
    handle(res, err);
  }
});

router.post('/posts/:id/regenerate-visuals', async (req: Request, res: Response) => {
  try {
    const post = await loadPost(req.params.id);
    if (!['DRAFT', 'REJECTED'].includes(post.status)) throw new PlannerError('Only a draft or rejected post can get new visuals.');
    if (!['CAROUSEL', 'REEL', 'STORY'].includes(post.mediaType) || post.source === 'CMO') throw new PlannerError('This post has no brand-kit visuals to regenerate.');
    if (post.visualsStatus === 'PENDING') throw new PlannerError('The visuals are already being generated.', 409);
    // A reel takes ~30-60 s: render in the background, the page polls the overview.
    void regenerateVisuals(post.id).catch((err) => console.error('[social] regenerate visuals failed:', err instanceof Error ? err.message : err));
    res.status(202).json({ data: view({ ...post, visualsStatus: 'PENDING', visualsError: null }) });
  } catch (err) {
    handle(res, err);
  }
});

router.post('/posts/:id/publish-now', async (req: Request, res: Response) => {
  try {
    await loadPost(req.params.id);
    const post = await publishNow(req.params.id);
    res.json({ data: view(post) });
  } catch (err) {
    handle(res, err);
  }
});

router.post('/posts/:id/requeue', async (req: Request, res: Response) => {
  try {
    const before = await loadPost(req.params.id);
    const r = await requeuePost(req.params.id);
    await logAdminAction({
      action: 'MARKETING_POST_REQUEUED',
      targetType: 'MARKETING_POST',
      targetId: before.id,
      performedById: req.user!.id,
      metadata: { platform: before.platform, scheduledAt: before.scheduledAt.toISOString(), publishedAt: before.publishedAt?.toISOString() ?? null, newPublishStatus: r.post?.publishStatus ?? null },
    });
    res.json({ data: view(r.post!), ...(r.calendarWarning ? { warning: r.calendarWarning } : {}) });
  } catch (err) {
    handle(res, err);
  }
});

router.delete('/posts/:id', async (req: Request, res: Response) => {
  try {
    const post = await loadPost(req.params.id);
    if (post.status === 'PUBLISHED') throw new PlannerError('A published post is kept as history.');
    // Never drop our record of a Meta-scheduled post that Meta would still publish.
    const { metaError } = await onPostUnscheduled(post.id);
    if (metaError) throw new PlannerError(metaError, 502);
    await prisma.marketingPost.delete({ where: { id: post.id } });
    res.status(204).send();
  } catch (err) {
    handle(res, err);
  }
});

router.get('/social/status', (_req: Request, res: Response) => {
  res.json({ data: socialStatus() });
});

router.post('/social/test', async (_req: Request, res: Response) => {
  res.json({ data: await testMetaConnection() });
});

export default router;
