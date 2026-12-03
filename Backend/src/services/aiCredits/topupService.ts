/**
 * AI-tool credits: fulfilling a paid top-up pack (BogPayment purpose AI_CREDITS).
 * Exports: completeAiCreditTopup, failAiCreditTopup.
 * Checkout: routes/payments/aiCreditsCheckout.ts; callback: routes/payments/bogCallback.ts.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { TOPUP_PERIOD_KEY } from './creditService';

// Idempotent: only the PENDING -> COMPLETED winner adds the credits (the unique
// (kind, refId) index on the ledger is the second lock). Pass `transaction` to run
// inside the BOG callback's transaction.
export async function completeAiCreditTopup(topupId: string, transaction?: Prisma.TransactionClient): Promise<boolean> {
  const fulfill = async (tx: Prisma.TransactionClient) => {
    const topup = await tx.aiCreditTopup.findUnique({ where: { id: topupId } });
    if (!topup) return false;
    // Same lock order as spendCredits (the user row first), so a spend and this completion cannot deadlock.
    await tx.$queryRaw(Prisma.sql`SELECT id FROM users WHERE id = ${topup.userId} FOR UPDATE`);
    const claimed = await tx.aiCreditTopup.updateMany({ where: { id: topupId, status: 'PENDING' }, data: { status: 'COMPLETED', completedAt: new Date() } });
    if (claimed.count !== 1) return false;
    await tx.aiCreditWallet.upsert({
      where: { userId: topup.userId },
      update: { topupBalance: { increment: topup.credits } },
      create: { userId: topup.userId, topupBalance: topup.credits },
    });
    await tx.aiCreditLedger.create({ data: { userId: topup.userId, kind: 'TOPUP', credits: topup.credits, periodKey: TOPUP_PERIOD_KEY, refId: topup.id } });
    return true;
  };
  return transaction ? fulfill(transaction) : prisma.$transaction(fulfill);
}

export async function failAiCreditTopup(topupId: string, client: Prisma.TransactionClient = prisma): Promise<void> {
  await client.aiCreditTopup.updateMany({ where: { id: topupId, status: 'PENDING' }, data: { status: 'FAILED' } });
}
