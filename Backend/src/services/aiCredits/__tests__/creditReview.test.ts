// Fixes from the correctness review of the credit ledger: who is metered (this tool's own pass, never the team),
// a top-up completing while the user spends (no deadlock), the BOG callback for AI_CREDITS, and the refund claw-back.
import { randomUUID } from 'crypto';
import { prisma } from '../../../lib/prisma';
import { createUser } from '../../../test/factories';
import { AI_TOOL_PAYMENT_NOTE } from '../../../config/aiToolSubscriptions';
import { applyBogPaymentResult } from '../../../routes/payments';
import { refundBogPayment } from '../../payments/bogRefundService';
import { refundBogOrder } from '../../payments/bogPaymentService';
import { getCreditStatus, hasPaidPassFor, spendCredits, spendCreditsIfMetered } from '../creditService';
import { completeAiCreditTopup } from '../topupService';

jest.mock('../../payments/bogPaymentService', () => ({ ...jest.requireActual('../../payments/bogPaymentService'), refundBogOrder: jest.fn() }));

async function pass(userId: string, toolKey: string) {
  await prisma.accessGrant.create({ data: { userId, resourceType: 'DIGITAL_TOOL', resourceId: toolKey, startsAt: new Date(Date.now() - 1000), expiresAt: new Date(Date.now() + 30 * 86_400_000), note: `${AI_TOOL_PAYMENT_NOTE}${randomUUID()}`, createdById: userId } });
}
async function topup(userId: string, credits = 150, amountTetri = 1000, status = 'PENDING') {
  const row = await prisma.aiCreditTopup.create({ data: { userId, packId: 'credits-10', credits, amountTetri, status } });
  const payment = await prisma.bogPayment.create({ data: { bogOrderId: `order-${randomUUID()}`, userId, purpose: 'AI_CREDITS', paymentModel: 'DIRECT', referenceId: row.id, amount: amountTetri, currency: 'GEL', status: 'PENDING' } });
  return { row, payment };
}

afterAll(async () => { await prisma.$disconnect(); });

it('meters this tool\'s own pass only: another tool\'s pass does not make educator-hub metered', async () => {
  const user = await createUser();
  await pass(user.id, 'english-tutor');
  expect(await hasPaidPassFor(user.id, 'english-tutor')).toBe(true);
  expect(await hasPaidPassFor(user.id, 'educator-hub')).toBe(false);
});

it('never meters the team, even with a pass', async () => {
  const admin = await createUser({ role: 'Student', adminRole: 'SUPER_ADMIN' });
  await pass(admin.id, 'educator-hub');
  expect(await spendCreditsIfMetered(admin.id, 'mentor.message', 'course-mentor')).toBeNull();
  const learner = await createUser();
  await pass(learner.id, 'educator-hub');
  expect(await spendCreditsIfMetered(learner.id, 'mentor.message', 'course-mentor')).toMatchObject({ credits: 1 });
});

it('a top-up completing while the user spends does not deadlock and loses nothing', async () => {
  const user = await createUser();
  await pass(user.id, 'educator-hub');
  await prisma.aiCreditLedger.create({ data: { userId: user.id, kind: 'SPEND', credits: 64, fromAllowance: 64, periodKey: (await prisma.accessGrant.findFirstOrThrow({ where: { userId: user.id } })).id } }); // 16 of 80 left
  await prisma.aiCreditWallet.create({ data: { userId: user.id, topupBalance: 40 } });
  const { row } = await topup(user.id, 150);
  const now = new Date();
  const jobs = [
    ...Array.from({ length: 8 }, () => spendCredits(user.id, 'mentor.escalation', 'course-mentor', now)),
    completeAiCreditTopup(row.id),
    ...Array.from({ length: 8 }, () => spendCredits(user.id, 'mentor.escalation', 'course-mentor', now)),
  ];
  const results = await Promise.allSettled(jobs);
  expect(results.filter((r) => r.status === 'rejected')).toHaveLength(0);
  const status = await getCreditStatus(user.id, now);
  // 16 spends x 3 = 48 credits: 16 from the period, 32 from the wallet (40 + 150 - 32 = 158).
  expect(status).toMatchObject({ monthlyUsed: 80, topupBalance: 158 });
});

it('the BOG callback credits a completed top-up once and a rejected one never', async () => {
  const user = await createUser();
  const ok = await topup(user.id, 75, 500);
  await Promise.all([applyBogPaymentResult(ok.payment.id, 'completed', {}), applyBogPaymentResult(ok.payment.id, 'completed', {})]);
  expect((await getCreditStatus(user.id)).topupBalance).toBe(75);
  expect(await prisma.bogPayment.findUniqueOrThrow({ where: { id: ok.payment.id } })).toMatchObject({ status: 'COMPLETED' });

  const bad = await topup(user.id, 150, 1000);
  await applyBogPaymentResult(bad.payment.id, 'rejected', {});
  expect(await prisma.aiCreditTopup.findUniqueOrThrow({ where: { id: bad.row.id } })).toMatchObject({ status: 'FAILED' });
  expect((await getCreditStatus(user.id)).topupBalance).toBe(75);
});

it('an admin refund with access revocation takes back the unspent part of the top-up, once', async () => {
  jest.mocked(refundBogOrder).mockResolvedValue({ key: 'request_received', actionId: 'a-1', raw: {} } as never);
  const admin = await createUser({ role: 'Student', adminRole: 'SUPER_ADMIN' });
  const user = await createUser();
  const { payment } = await topup(user.id, 150, 1000);
  await applyBogPaymentResult(payment.id, 'completed', {});
  await spendCredits(user.id, 'educator.essay-grade', 'educator-hub'); // no pass: 6 from the wallet
  await prisma.aiCreditWallet.update({ where: { userId: user.id }, data: { topupBalance: 100 } }); // 50 of the top-up already spent (6 above + 44 more)

  const result = await refundBogPayment({ bogPaymentId: payment.id, revokeAccess: true, recordOnly: false, adminId: admin.id });
  expect(result.access.note).toContain('100 of 150');
  expect((await getCreditStatus(user.id)).topupBalance).toBe(0);
  expect(await prisma.aiCreditLedger.count({ where: { userId: user.id, kind: 'TOPUP_REVOKED' } })).toBe(1);
});
