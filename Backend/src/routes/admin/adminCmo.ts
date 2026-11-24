import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { authenticate, requireAdminRole } from '../../middleware/auth';
import { cmoEnabled, planProductCampaigns } from '../../services/cmo/campaigns';
import { performanceFeedback } from '../../services/cmo/analytics';
import { isMetaConfigured } from '../../services/social/meta';
import { pinterestBoard, PublishPayload } from '../../services/cmo/channels';
import { Market } from '../../services/cmo/schedule';

const router = Router();
router.use(authenticate, requireAdminRole('SUPER_ADMIN', 'MANAGER'));
router.get('/status', async (_req, res) => {
  res.json({ enabled: cmoEnabled(), replies: process.env.CMO_REPLIES_ENABLED === 'true',
    meta: isMetaConfigured(), pinterest: !!process.env.PINTEREST_ACCESS_TOKEN,
    webhook: !!(process.env.META_APP_SECRET && process.env.META_WEBHOOK_VERIFY_TOKEN),
    campaignStates: await prisma.cmoCampaign.groupBy({ by: ['status'], _count: true }),
    taskStates: await prisma.cmoTask.groupBy({ by: ['status'], _count: true }) });
});
router.get('/calendar', async (req, res) => {
  const q = z.object({ from: z.string().datetime(), to: z.string().datetime() }).safeParse(req.query);
  if (!q.success || Date.parse(q.data.to) <= Date.parse(q.data.from) || Date.parse(q.data.to) - Date.parse(q.data.from) > 31 * 86400000) return res.status(400).json({ message: 'Supply a valid date range of up to 31 days.' });
  return res.json({ tasks: await prisma.cmoTask.findMany({ where: { scheduledAt: { gte: new Date(q.data.from), lt: new Date(q.data.to) } },
    orderBy: { scheduledAt: 'asc' }, take: 500, include: { campaign: true } }) });
});
router.get('/campaigns', async (req, res) => {
  const q = z.object({ cursor: z.string().uuid().optional() }).safeParse(req.query);
  if (!q.success) return res.status(400).json({ message: 'Invalid cursor.' });
  return res.json({ campaigns: await prisma.cmoCampaign.findMany({ orderBy: { id: 'asc' }, take: 50,
    ...(q.data.cursor ? { cursor: { id: q.data.cursor }, skip: 1 } : {}), include: { tasks: true } }) });
});
router.post('/products/:id/plan', async (req, res) => {
  if (!cmoEnabled()) return res.status(409).json({ message: 'CMO_ENABLED is off.' });
  const product = await prisma.digitalProduct.findUnique({ where: { id: req.params.id } });
  if (!product || product.status !== 'APPROVED' || !product.createdByAgent) return res.status(409).json({ message: 'An approved Studio product is required.' });
  // Preparation runs in the durable claim; callers inspect campaigns for completion.
  void planProductCampaigns(product.id).catch(() => console.error('[cmo] campaign preparation failed'));
  return res.status(202).json({ productId: product.id });
});
router.post('/campaigns/:id/pause', async (req, res) => {
  const result = await prisma.cmoCampaign.updateMany({ where: { id: req.params.id }, data: { status: 'PAUSED' } });
  return res.status(result.count ? 200 : 404).json({ paused: !!result.count });
});
router.post('/campaigns/:id/resume', async (req, res) => {
  const result = await prisma.cmoCampaign.updateMany({ where: { id: req.params.id, status: 'PAUSED' }, data: { status: 'READY' } });
  return res.status(result.count ? 200 : 409).json({ resumed: !!result.count });
});
router.post('/tasks/:id/retry', async (req, res) => {
  const task = await prisma.cmoTask.findUnique({ where: { id: req.params.id }, include: { campaign: true } });
  if (!task || !['SKIPPED', 'BLOCKED', 'FAILED'].includes(task.status)) return res.status(409).json({ message: 'Only a delivery known not to have published can be retried.' });
  let payload = task.payload;
  if (task.channel === 'PINTEREST') {
    const product = await prisma.digitalProduct.findUnique({ where: { id: task.campaign.productId } });
    payload = { ...(task.payload as unknown as PublishPayload), boardId: product ? pinterestBoard(product.category, task.campaign.market as Market) || null : null } as unknown as Prisma.JsonValue;
  }
  const result = await prisma.cmoTask.updateMany({ where: { id: task.id, status: task.status }, data: { status: 'SCHEDULED', error: null,
    scheduledAt: new Date(), payload: payload as Prisma.InputJsonValue } });
  return res.status(result.count ? 200 : 409).json({ scheduled: !!result.count });
});
router.post('/tasks/:id/reconcile', async (req, res) => {
  const body = z.discriminatedUnion('outcome', [
    z.object({ outcome: z.literal('published'), externalId: z.string().regex(/^[\w]+$/).max(200) }),
    z.object({ outcome: z.literal('not_published'), verifiedWithProvider: z.literal(true) }),
  ]).safeParse(req.body);
  if (!body.success) return res.status(400).json({ message: 'A verified provider outcome is required.' });
  const result = await prisma.cmoTask.updateMany({ where: { id: req.params.id, status: 'UNKNOWN' }, data: body.data.outcome === 'published'
    ? { status: 'PUBLISHED', externalId: body.data.externalId, publishedAt: new Date(), error: null }
    : { status: 'FAILED', error: 'Operator verified that no remote post exists. May be retried.' } });
  return res.status(result.count ? 200 : 409).json({ reconciled: !!result.count });
});
router.get('/leads', async (req, res) => {
  const q = z.object({ cursor: z.string().uuid().optional() }).safeParse(req.query);
  if (!q.success) return res.status(400).json({ message: 'Invalid cursor.' });
  return res.json({ leads: await prisma.cmoLead.findMany({ take: 50, orderBy: { id: 'asc' },
    ...(q.data.cursor ? { cursor: { id: q.data.cursor }, skip: 1 } : {}) }) });
});
router.get('/events', async (_req, res) => res.json({ events: await prisma.cmoWebhookEvent.findMany({
  where: { status: { in: ['UNKNOWN', 'QUEUED'] } }, take: 100, orderBy: { createdAt: 'desc' } }) }));
router.get('/feedback', async (_req, res) => res.json({ feedback: await performanceFeedback() }));
export default router;
