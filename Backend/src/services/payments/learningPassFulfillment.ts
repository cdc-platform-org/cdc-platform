/**
 * Fulfilment of a learning pass purchase (BogPayment purpose LEARNING_PASS): the paid order becomes a LearningPass row.
 * Exports: grantLearningPass, completeLearningPassPayment, revokeLearningPassPayment.
 * Checkout: routes/payments/learningPassCheckout.ts. Access: services/learning/learningAccessService.ts.
 *
 * Safe to run twice (a repeated bank callback): the order is claimed with one conditional UPDATE (PENDING -> COMPLETED) and the pass carries the
 * payment id in the unique `paymentRef`, so one payment can never create two passes. The amount may be lower than the list price only by
 * design of other flows; here anything above the list price, or in another currency, is refused. Buying while a pass of the same kind (and
 * course) is running appends the new period after the running one. A trial that led to the purchase is marked converted.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { LEARNING_PASS_CATALOG, parsePassReference } from '../../config/learningPassCatalog';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Creates the pass for a COMPLETED payment. Call inside the transaction that completed it. */
export async function grantLearningPass(tx: Prisma.TransactionClient, payment: { id: string; userId: string; referenceId: string }, now = new Date()): Promise<void> {
  const parsed = parsePassReference(payment.referenceId);
  if (!parsed) throw new Error('Invalid learning pass reference.');
  // Serialize renewals per buyer (two different paid orders arriving together).
  await tx.$queryRaw(Prisma.sql`SELECT id FROM users WHERE id = ${payment.userId} FOR UPDATE`);
  const running = await tx.learningPass.findFirst({
    where: { userId: payment.userId, kind: parsed.kind, courseId: parsed.courseId, endsAt: { gt: now } },
    orderBy: { endsAt: 'desc' },
    select: { endsAt: true },
  });
  const startsAt = running?.endsAt ?? now;
  await tx.learningPass.create({
    data: {
      userId: payment.userId,
      kind: parsed.kind,
      courseId: parsed.courseId,
      startsAt,
      endsAt: new Date(startsAt.getTime() + LEARNING_PASS_CATALOG[parsed.kind].days * DAY_MS),
      paymentRef: payment.id,
    },
  });
  await tx.learningTrial.updateMany({ where: { userId: payment.userId, convertedAt: null }, data: { convertedAt: now } });
}

/** Returns false when the payment is not a learning pass (so the callback tries the next purpose); true once handled. */
export async function completeLearningPassPayment(paymentId: string, rawCallback: unknown): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const payment = await tx.bogPayment.findUnique({ where: { id: paymentId } });
    if (!payment || payment.purpose !== 'LEARNING_PASS') return false;
    const parsed = parsePassReference(payment.referenceId);
    if (!parsed || payment.amount < 0 || payment.amount > LEARNING_PASS_CATALOG[parsed.kind].priceMinor || payment.currency !== 'GEL') throw new Error('Invalid learning pass payment.');
    const claimed = await tx.bogPayment.updateMany({
      where: { id: paymentId, status: 'PENDING' },
      data: { status: 'COMPLETED', completedAt: new Date(), rawCallback: rawCallback as Prisma.InputJsonValue },
    });
    if (!claimed.count) return true; // already completed: nothing more to do
    await grantLearningPass(tx, payment);
    return true;
  });
}

/** A refunded payment ends its pass now (the row stays for the record). */
export async function revokeLearningPassPayment(tx: Prisma.TransactionClient, paymentId: string) {
  const result = await tx.learningPass.updateMany({ where: { paymentRef: paymentId, endsAt: { gt: new Date() } }, data: { endsAt: new Date() } });
  return { revoked: result.count > 0, note: result.count > 0 ? 'The refunded learning pass was ended.' : 'No running learning pass found for this payment.' };
}
