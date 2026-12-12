/**
 * The 1 GEL LEGO QR code (paid from 2027-04-01, Tbilisi time). One COMPLETED BogPayment with purpose QR_CODE and
 * referenceId QR_CREDIT_UNUSED is one credit; spending it rewrites referenceId. A payment grants nothing else
 * (bogCallback only marks it COMPLETED), and a refunded one stops counting because its status changes.
 * HTTP: routes/payments/qrCodeCheckout.ts.
 */
import { prisma } from '../../lib/prisma';

export const QR_PAID_STARTS_AT = new Date('2027-04-01T00:00:00+04:00');
export const QR_PRICE_TETRI = 100;
export const QR_CREDIT_UNUSED = 'qr-single-code';
export const QR_CREDIT_USED = 'qr-single-code:used';

const unusedCreditWhere = (userId: string) =>
  ({ userId, purpose: 'QR_CODE', referenceId: QR_CREDIT_UNUSED, status: 'COMPLETED' }) as const;

/** Free for everyone before the start date, and always for platform admins (role read from the DB). */
export async function isQrFreeFor(userId: string): Promise<boolean> {
  if (Date.now() < QR_PAID_STARTS_AT.getTime()) return true;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true, adminRole: true } });
  return user?.role === 'SuperAdmin' || Boolean(user?.adminRole);
}

export function countQrCredits(userId: string): Promise<number> {
  return prisma.bogPayment.count({ where: unusedCreditWhere(userId) });
}

/**
 * Spends the oldest unused credit. False when the user has none. The claim repeats the "still unused" condition
 * inside the UPDATE, so of two parallel requests that picked the same row only one changes it; the other takes
 * the next row.
 */
export async function consumeQrCredit(userId: string): Promise<boolean> {
  for (;;) {
    const candidate = await prisma.bogPayment.findFirst({ where: unusedCreditWhere(userId), orderBy: { createdAt: 'asc' }, select: { id: true } });
    if (!candidate) return false;
    const claimed = await prisma.bogPayment.updateMany({
      where: { id: candidate.id, ...unusedCreditWhere(userId) },
      data: { referenceId: QR_CREDIT_USED },
    });
    if (claimed.count === 1) return true;
  }
}
