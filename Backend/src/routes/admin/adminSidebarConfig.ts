/**
 * Express router mounted at `/api/admin/sidebar-config` (see server.ts).
 * Endpoints:
 *   GET /   any admin-team member: the entries removed from the admin menu
 *   PUT /   SUPER_ADMIN only: replace that list (one menu for the whole team)
 * Validation and the protected entries are in services/cms/adminSidebarConfig.ts.
 */
import { Router, Request, Response } from 'express';
import { prisma } from '../../lib/prisma';
import { authenticate, requireAdminRole } from '../../middleware/auth';
import { logAdminAction } from '../../services/account/auditLogService';
import { ADMIN_SIDEBAR_PAGE, adminSidebarSchema, readRemovedKeys } from '../../services/cms/adminSidebarConfig';

const router = Router();
router.use(authenticate);

router.get('/', requireAdminRole('SUPER_ADMIN', 'MANAGER', 'MODERATOR'), async (_req: Request, res: Response) => {
  const row = await prisma.siteContent.findUnique({ where: { page: ADMIN_SIDEBAR_PAGE } });
  res.json({ data: { removed: readRemovedKeys(row?.content) } });
});

router.put('/', requireAdminRole('SUPER_ADMIN'), async (req: Request, res: Response) => {
  const result = adminSidebarSchema.safeParse(req.body);
  if (!result.success) return res.status(400).json({ errors: result.error.issues });

  const content = { removed: result.data.removed };
  await prisma.siteContent.upsert({
    where: { page: ADMIN_SIDEBAR_PAGE },
    update: { content, updatedById: req.user!.id },
    create: { page: ADMIN_SIDEBAR_PAGE, content, updatedById: req.user!.id },
  });
  await logAdminAction({
    action: 'admin.sidebar.update',
    targetType: 'SiteContent',
    targetId: ADMIN_SIDEBAR_PAGE,
    performedById: req.user!.id,
    metadata: content,
  });
  res.json({ data: content });
});

export default router;
