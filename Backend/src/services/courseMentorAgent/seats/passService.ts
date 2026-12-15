/**
 * Course Mentor student pass — the 30-day BASIC / MENTOR period a student buys for themselves (BogPayment purpose
 * MENTOR_STUDENT_PASS, referenceId = tier), stored as a time-bounded AccessGrant like the 29 GEL AI tool pass.
 * Exports: grantMentorPassPeriod, completeMentorPassPayment, revokeMentorPassPayment, activeMentorPasses, MentorPassPeriod.
 * Checkout: routes/payments/mentorPassCheckout.ts. Who may learn at which tier: seatAccess.ts. Prices: config/courseMentorPricing.ts.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../../lib/prisma';
import {
  MENTOR_PASS_DAYS,
  MENTOR_PASS_NOTE,
  MENTOR_PASS_TIERS,
  MentorPassTier,
  isMentorPassTier,
  mentorPassGrantKey,
} from '../../../config/courseMentorPricing';

const DAY_MS = 86_400_000;

/** Appends one 30-day period after any still-running period of the same tier. Call inside a transaction. */
export async function grantMentorPassPeriod(tx: Prisma.TransactionClient, userId: string, tier: MentorPassTier, paymentId: string): Promise<void> {
  // Serialise renewals per buyer: two paid orders arriving together must not both start "now".
  await tx.$queryRaw(Prisma.sql`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`);
  const now = new Date();
  const resourceId = mentorPassGrantKey(tier);
  const previous = await tx.accessGrant.findFirst({
    where: { userId, resourceType: 'DIGITAL_TOOL', resourceId, revokedAt: null, note: { startsWith: MENTOR_PASS_NOTE }, expiresAt: { gt: now } },
    orderBy: { expiresAt: 'desc' },
  });
  const startsAt = previous?.expiresAt ?? now;
  const expiresAt = new Date(startsAt.getTime() + MENTOR_PASS_DAYS * DAY_MS);
  await tx.accessGrant.create({
    data: { resourceType: 'DIGITAL_TOOL', resourceId, userId, startsAt, expiresAt, note: `${MENTOR_PASS_NOTE}${paymentId}`, createdById: userId },
  });
}

/**
 * Idempotent completion from verified gateway state (bogCallback / reconciliation). Returns false when the payment is not a mentor pass,
 * so the caller tries the next completion function. Status + grant happen in one transaction.
 */
export async function completeMentorPassPayment(paymentId: string, rawCallback: unknown): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const payment = await tx.bogPayment.findUnique({ where: { id: paymentId } });
    if (!payment || payment.purpose !== 'MENTOR_STUDENT_PASS') return false;
    // The row was priced by our own checkout (mentorPassCheckout.ts), so the stored amount is trusted; it is not compared with today's
    // price, which a later deploy may have lowered while this order was pending (the buyer would pay and never get the pass).
    const tier = payment.referenceId;
    if (!isMentorPassTier(tier) || payment.amount < 0 || payment.currency !== 'GEL') {
      throw new Error('Invalid mentor pass payment.');
    }
    const claimed = await tx.bogPayment.updateMany({
      where: { id: paymentId, status: 'PENDING' },
      data: { status: 'COMPLETED', completedAt: new Date(), rawCallback: rawCallback as Prisma.InputJsonValue },
    });
    if (!claimed.count) return true; // already completed: a repeated callback changes nothing
    await grantMentorPassPeriod(tx, payment.userId, tier, payment.id);
    return true;
  });
}

/**
 * Refund: the period bought by this payment stops at once, and every later period of the same tier that was queued behind it moves
 * earlier by the part of the refunded period that is now not used, so a paid renewal never waits behind a hole.
 */
export async function revokeMentorPassPayment(tx: Prisma.TransactionClient, paymentId: string) {
  const grant = await tx.accessGrant.findFirst({ where: { note: `${MENTOR_PASS_NOTE}${paymentId}`, revokedAt: null } });
  if (!grant) return { revoked: false, note: 'No active mentor pass period for this payment.' };
  const now = new Date();
  await tx.accessGrant.update({ where: { id: grant.id }, data: { revokedAt: now } });
  const end = grant.expiresAt ?? now;
  const start = grant.startsAt && grant.startsAt > now ? grant.startsAt : now;
  const unusedMs = Math.max(0, end.getTime() - start.getTime());
  if (unusedMs > 0 && grant.userId) {
    const later = await tx.accessGrant.findMany({
      where: { userId: grant.userId, resourceType: 'DIGITAL_TOOL', resourceId: grant.resourceId, revokedAt: null, note: { startsWith: MENTOR_PASS_NOTE }, startsAt: { gte: end } },
    });
    for (const g of later) {
      await tx.accessGrant.update({
        where: { id: g.id },
        data: { startsAt: new Date(g.startsAt!.getTime() - unusedMs), expiresAt: g.expiresAt ? new Date(g.expiresAt.getTime() - unusedMs) : null },
      });
    }
  }
  return { revoked: true, note: 'The refunded mentor pass period was revoked.' };
}

export interface MentorPassPeriod {
  tier: MentorPassTier;
  /** End of the last appended period of this tier (renewals bought early extend it). */
  expiresAt: Date;
  /** Id of the grant that ends last: the reminder sweep keys its "sent" rows on it. */
  lastGrantId: string;
}

/** The learner's running passes, at most one entry per tier (MENTOR first). */
export async function activeMentorPasses(userId: string, now = new Date()): Promise<MentorPassPeriod[]> {
  const grants = await prisma.accessGrant.findMany({
    where: {
      userId,
      resourceType: 'DIGITAL_TOOL',
      resourceId: { in: MENTOR_PASS_TIERS.map(mentorPassGrantKey) },
      revokedAt: null,
      note: { startsWith: MENTOR_PASS_NOTE },
      expiresAt: { gt: now },
    },
    orderBy: { expiresAt: 'desc' },
    select: { id: true, resourceId: true, startsAt: true, expiresAt: true },
  });
  const out: MentorPassPeriod[] = [];
  for (const tier of ['MENTOR', 'BASIC'] as const) {
    const ofTier = grants.filter((g) => g.resourceId === mentorPassGrantKey(tier));
    // A pass counts only once one of its periods has started (an early renewal starts after the running one).
    if (!ofTier.some((g) => !g.startsAt || g.startsAt <= now)) continue;
    const last = ofTier[0];
    out.push({ tier, expiresAt: last.expiresAt!, lastGrantId: last.id });
  }
  return out;
}
