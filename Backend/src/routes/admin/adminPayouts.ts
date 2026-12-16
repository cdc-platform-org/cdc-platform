/**
 * Express router mounted at `/api/admin/finance/payouts` (see server.ts).
 * Endpoints:
 *   GET /
 *   POST /:id/approve
 *   POST /:id/reject
 *   POST /:id/mark-paid
 */
import { Router, Request, Response } from 'express';
import { prisma } from '../../lib/prisma';
import { authenticate, requireAdminRole } from '../../middleware/auth';
import { reviewPayoutRequestSchema } from '../../schemas/payoutSchemas';
import { logAdminAction } from '../../services/account/auditLogService';

const router = Router();
// Payout approvals are SUPER_ADMIN only per the RBAC hierarchy.
router.use(authenticate, requireAdminRole('SUPER_ADMIN'));

// Thrown when the atomic claim below finds the request was already
// resolved (approved/rejected) by a concurrent request between our
// advisory read and the transaction — the safe, expected loser path for
// the race this route used to be vulnerable to, not a real server error.
class PayoutAlreadyResolvedError extends Error {}
class PayoutBalanceTooLowError extends Error {}

// riskTier/riskReasons/requestIp/autoApproved are plain PayoutRequest
// columns (see bogPayoutService.ts's own schema comments) — `include`
// below only adds relations, so they're already present on every row
// without needing an explicit select. What genuinely needs adding here is
// the account-level context an admin needs to judge requestIp against:
// payoutIbanUpdatedAt (the IBAN-change-cooldown rule's own input) and the
// account's most recent known-good login IP as a "usual IP" reference
// point (see sessionAnomalyService.ts — there's no single stored "usual
// IP," it's derived from login history, so the most recent LoginEvent is
// the lightest-weight useful proxy for an admin eyeballing the two side by
// side; not a claim that this is the ONLY IP the account has ever used).
const userSelect = {
  select: {
    id: true,
    name: true,
    email: true,
    earningsBalance: true,
    payoutIbanUpdatedAt: true,
    loginEvents: {
      orderBy: { createdAt: 'desc' as const },
      take: 1,
      select: { ip: true, userAgent: true, createdAt: true },
    },
  },
};

router.get('/', async (req: Request, res: Response) => {
  const status = typeof req.query.status === 'string' ? req.query.status : undefined;
  const requests = await prisma.payoutRequest.findMany({
    where: status ? { status: status as any } : undefined,
    include: { user: userSelect, reviewedBy: { select: { id: true, name: true } } },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ data: requests });
});

router.post('/:id/approve', async (req: Request, res: Response) => {
  const result = reviewPayoutRequestSchema.safeParse(req.body);
  if (!result.success) return res.status(400).json({ errors: result.error.issues });

  const request = await prisma.payoutRequest.findUnique({ where: { id: req.params.id } });
  if (!request) return res.status(404).json({ message: 'Payout request not found.' });
  if (request.status !== 'PENDING') return res.status(400).json({ message: 'This request has already been reviewed.' });

  const user = await prisma.user.findUnique({ where: { id: request.userId }, select: { earningsBalance: true } });
  if (!user || user.earningsBalance < request.amount) {
    return res.status(400).json({ message: "The student's balance no longer covers this request." });
  }

  let updatedRequest;
  try {
    updatedRequest = await prisma.$transaction(async (tx) => {
      // Atomically claim the request — if a concurrent approve/reject for
      // this same request already landed between our PENDING read above and
      // here, claim.count is 0 and we abort instead of double-debiting.
      const claim = await tx.payoutRequest.updateMany({
        where: { id: request.id, status: 'PENDING' },
        data: { status: 'APPROVED', adminNote: result.data.adminNote, reviewedById: req.user!.id, resolvedAt: new Date() },
      });
      if (claim.count === 0) {
        throw new PayoutAlreadyResolvedError();
      }
      // Atomic, guarded decrement. The balance read above is only advisory (it happens before this transaction), so
      // the check is repeated in the same statement that spends it: two requests of one student approved together can
      // no longer both pass and drive earningsBalance negative (QA block 2). Throwing rolls the claim back too.
      const debit = await tx.user.updateMany({
        where: { id: request.userId, earningsBalance: { gte: request.amount } },
        data: { earningsBalance: { decrement: request.amount } },
      });
      if (debit.count === 0) throw new PayoutBalanceTooLowError();
      const updatedUser = await tx.user.findUniqueOrThrow({ where: { id: request.userId }, select: { earningsBalance: true } });
      await tx.walletEntry.create({
        data: { userId: request.userId, type: 'PAYOUT_DEBIT', amount: -request.amount, balanceAfter: updatedUser.earningsBalance },
      });
      return tx.payoutRequest.findUniqueOrThrow({ where: { id: request.id } });
    });
  } catch (err) {
    if (err instanceof PayoutAlreadyResolvedError) {
      return res.status(400).json({ message: 'This request has already been reviewed.' });
    }
    if (err instanceof PayoutBalanceTooLowError) {
      return res.status(400).json({ message: "The student's balance no longer covers this request." });
    }
    throw err;
  }

  await logAdminAction({
    action: 'payout.approve',
    targetType: 'PayoutRequest',
    targetId: request.id,
    performedById: req.user!.id,
    metadata: { userId: request.userId, amount: request.amount, iban: request.iban },
  });
  res.json({
    data: updatedRequest,
    message: 'Approved. Wallet debited — now wire the actual bank transfer to the student\'s IBAN via BOG.',
  });
});

router.post('/:id/reject', async (req: Request, res: Response) => {
  const result = reviewPayoutRequestSchema.safeParse(req.body);
  if (!result.success) return res.status(400).json({ errors: result.error.issues });

  const existing = await prisma.payoutRequest.findUnique({ where: { id: req.params.id } });
  if (!existing) return res.status(404).json({ message: 'Payout request not found.' });

  // Atomically claim PENDING -> REJECTED, same idiom as /approve above —
  // without this, a plain unconditional .update() could force-reject a
  // request a concurrent /approve had already moved to APPROVED/PAID,
  // leaving the earningsBalance debit (and any wired bank transfer) in
  // place while the request itself displays as REJECTED.
  const claim = await prisma.payoutRequest.updateMany({
    where: { id: existing.id, status: 'PENDING' },
    data: { status: 'REJECTED', adminNote: result.data.adminNote, reviewedById: req.user!.id, resolvedAt: new Date() },
  });
  if (claim.count === 0) {
    return res.status(400).json({ message: 'This request has already been reviewed.' });
  }
  const request = await prisma.payoutRequest.findUniqueOrThrow({ where: { id: existing.id } });

  await logAdminAction({ action: 'payout.reject', targetType: 'PayoutRequest', targetId: request.id, performedById: req.user!.id });
  res.json({ data: request });
});

// Mark as actually wired, after the admin sends the bank transfer manually.
router.post('/:id/mark-paid', async (req: Request, res: Response) => {
  const request = await prisma.payoutRequest.findUnique({ where: { id: req.params.id } });
  if (!request) return res.status(404).json({ message: 'Payout request not found.' });
  if (request.status !== 'APPROVED') return res.status(400).json({ message: 'Only approved requests can be marked as paid.' });

  // Claimed APPROVED -> PAID in one statement so a double click cannot log two "paid" actions.
  const claim = await prisma.payoutRequest.updateMany({ where: { id: request.id, status: 'APPROVED' }, data: { status: 'PAID' } });
  if (claim.count === 0) return res.status(400).json({ message: 'Only approved requests can be marked as paid.' });
  const updated = await prisma.payoutRequest.findUniqueOrThrow({ where: { id: request.id } });
  await logAdminAction({ action: 'payout.mark-paid', targetType: 'PayoutRequest', targetId: request.id, performedById: req.user!.id });
  res.json({ data: updated });
});

export default router;
