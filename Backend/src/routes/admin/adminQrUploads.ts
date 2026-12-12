/**
 * Express router mounted at `/api/admin/qr-uploads` (see server.ts). SUPER_ADMIN / MANAGER only.
 *   GET    /          list uploads, newest first (?userId=, ?sha256=, ?includeDeleted=1, ?limit= up to 200)
 *   DELETE /:id       take a file down: removed from storage, record kept (soft delete) and the audit log written
 * Records are created by routes/qrUploads.ts; the service is services/qrUploads/qrUploadRecords.ts.
 */
import { Router, Request, Response } from 'express';
import { prisma } from '../../lib/prisma';
import { authenticate, requireAdminRole } from '../../middleware/auth';
import { logAdminAction } from '../../services/account/auditLogService';
import { takeDownQrUpload } from '../../services/qrUploads/qrUploadRecords';

const router = Router();
router.use(authenticate, requireAdminRole('SUPER_ADMIN', 'MANAGER'));

router.get('/', async (req: Request, res: Response) => {
  const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
  const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
  const rows = await prisma.qrUpload.findMany({
    where: { userId: str(req.query.userId), sha256: str(req.query.sha256), ...(req.query.includeDeleted === '1' ? {} : { deletedAt: null }) },
    orderBy: { createdAt: 'desc' },
    take: limit,
  });
  res.json({ data: rows });
});

router.delete('/:id', async (req: Request, res: Response) => {
  if (!(await takeDownQrUpload(req.params.id, req.user!.id))) return res.status(404).json({ message: 'Upload not found.' });
  await logAdminAction({ action: 'qrUpload.takedown', targetType: 'QrUpload', targetId: req.params.id, performedById: req.user!.id });
  return res.json({ data: { id: req.params.id, deleted: true } });
});

export default router;
