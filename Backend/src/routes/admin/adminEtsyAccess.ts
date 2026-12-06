/**
 * Express router mounted at `/api/admin/etsy-access` (see server.ts) — admin
 * side of the hidden Etsy buyer pages (frontend: pages/admin/etsy-access.tsx).
 * Logic shared with the public side: services/marketplace/etsyAccessService.ts.
 * Endpoints:
 *   GET    /pages
 *   POST   /pages
 *   PUT    /pages/:id
 *   DELETE /pages/:id
 *   POST   /pages/:id/regenerate-link
 *   GET    /pages/:id/claims
 *   POST   /claims/:id/revoke
 *   GET    /orders
 *   POST   /orders/import
 *   POST   /orders/block
 */
import { partialUpdate } from '../../schemas/partialUpdate';
import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { authenticate, requireAdminRole } from '../../middleware/auth';
import { logAdminAction } from '../../services/account/auditLogService';
import { importOrders, newSlug, normalizeOrderNumber, parseExtraLinks } from '../../services/marketplace/etsyAccessService';

const router = Router();
// Store content, same audience as the Digital Store admin (adminProducts.ts).
router.use(authenticate, requireAdminRole('SUPER_ADMIN', 'MANAGER'));

const pageSchema = z.object({
  title: z.string().trim().min(1).max(200),
  intro: z.string().max(5000).default(''),
  productIds: z.array(z.string().uuid()).max(100).default([]),
  extraLinks: z
    .array(z.object({ label: z.string().trim().min(1).max(120), url: z.string().url().max(1000).regex(/^https:\/\//i) }))
    .max(30)
    .default([]),
  isActive: z.boolean().default(true),
  requireImportedOrder: z.boolean().default(false),
  maxDevicesPerOrder: z.number().int().min(1).max(20).default(3),
});

router.get('/pages', async (_req: Request, res: Response) => {
  const pages = await prisma.etsyAccessPage.findMany({
    orderBy: { createdAt: 'desc' },
    include: { _count: { select: { claims: true } } },
  });
  res.json({
    data: pages.map(({ _count, ...p }) => ({ ...p, extraLinks: parseExtraLinks(p.extraLinks), claimsCount: _count.claims })),
  });
});

router.post('/pages', async (req: Request, res: Response) => {
  const parsed = pageSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  const page = await prisma.etsyAccessPage.create({ data: { ...parsed.data, slug: newSlug() } });
  await logAdminAction({ action: 'etsyAccess.create', targetType: 'EtsyAccessPage', targetId: page.id, performedById: req.user!.id });
  res.status(201).json({ data: page });
});

router.put('/pages/:id', async (req: Request, res: Response) => {
  const parsed = partialUpdate(pageSchema).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  const page = await prisma.etsyAccessPage.update({ where: { id: req.params.id }, data: parsed.data }).catch(() => null);
  if (!page) return res.status(404).json({ message: 'Page not found.' });
  await logAdminAction({ action: 'etsyAccess.update', targetType: 'EtsyAccessPage', targetId: page.id, performedById: req.user!.id });
  res.json({ data: page });
});

router.delete('/pages/:id', async (req: Request, res: Response) => {
  const page = await prisma.etsyAccessPage.delete({ where: { id: req.params.id } }).catch(() => null);
  if (!page) return res.status(404).json({ message: 'Page not found.' });
  await logAdminAction({ action: 'etsyAccess.delete', targetType: 'EtsyAccessPage', targetId: page.id, performedById: req.user!.id });
  res.status(204).send();
});

// New secret link; the old one stops working. Already-unlocked devices keep access.
router.post('/pages/:id/regenerate-link', async (req: Request, res: Response) => {
  const page = await prisma.etsyAccessPage.update({ where: { id: req.params.id }, data: { slug: newSlug() } }).catch(() => null);
  if (!page) return res.status(404).json({ message: 'Page not found.' });
  await logAdminAction({ action: 'etsyAccess.regenerateLink', targetType: 'EtsyAccessPage', targetId: page.id, performedById: req.user!.id });
  res.json({ data: page });
});

router.get('/pages/:id/claims', async (req: Request, res: Response) => {
  const claims = await prisma.etsyAccessClaim.findMany({
    where: { pageId: req.params.id },
    orderBy: { createdAt: 'desc' },
    take: 500,
    select: { id: true, orderNumber: true, email: true, ip: true, userAgent: true, revoked: true, createdAt: true, lastSeenAt: true },
  });
  const orders = await prisma.etsyOrder.findMany({
    where: { orderNumber: { in: [...new Set(claims.map((c) => c.orderNumber))] } },
    select: { orderNumber: true, blocked: true },
  });
  const status = new Map(orders.map((o) => [o.orderNumber, o]));
  res.json({
    data: claims.map((c) => ({ ...c, imported: status.has(c.orderNumber), orderBlocked: status.get(c.orderNumber)?.blocked ?? false })),
  });
});

router.post('/claims/:id/revoke', async (req: Request, res: Response) => {
  const claim = await prisma.etsyAccessClaim.update({ where: { id: req.params.id }, data: { revoked: true } }).catch(() => null);
  if (!claim) return res.status(404).json({ message: 'Device not found.' });
  await logAdminAction({ action: 'etsyAccess.revokeDevice', targetType: 'EtsyAccessClaim', targetId: claim.id, performedById: req.user!.id });
  res.json({ data: { revoked: true } });
});

router.get('/orders', async (req: Request, res: Response) => {
  const q = typeof req.query.q === 'string' ? req.query.q.replace(/\D/g, '') : '';
  const orders = await prisma.etsyOrder.findMany({
    where: q ? { orderNumber: { contains: q } } : undefined,
    orderBy: { createdAt: 'desc' },
    take: 200,
  });
  const total = await prisma.etsyOrder.count();
  res.json({ data: { orders, total } });
});

router.post('/orders/import', async (req: Request, res: Response) => {
  const text = typeof req.body?.text === 'string' ? req.body.text : '';
  if (!text.trim() || text.length > 5_000_000) return res.status(400).json({ message: 'Paste the Etsy Orders CSV or a list of order numbers.' });
  const result = await importOrders(text);
  await logAdminAction({
    action: 'etsyAccess.importOrders',
    targetType: 'EtsyOrder',
    targetId: 'bulk',
    performedById: req.user!.id,
    metadata: result,
  });
  res.json({ data: result });
});

// Block (or unblock) an order number: it can't unlock pages, and every
// device it already unlocked loses access on its next visit.
router.post('/orders/block', async (req: Request, res: Response) => {
  const orderNumber = normalizeOrderNumber(req.body?.orderNumber);
  if (!orderNumber) return res.status(400).json({ message: 'Invalid order number.' });
  const blocked = req.body?.blocked !== false;
  const order = await prisma.etsyOrder.upsert({
    where: { orderNumber },
    update: { blocked },
    create: { orderNumber, blocked },
  });
  await logAdminAction({ action: blocked ? 'etsyAccess.blockOrder' : 'etsyAccess.unblockOrder', targetType: 'EtsyOrder', targetId: order.id, performedById: req.user!.id });
  res.json({ data: order });
});

export default router;
