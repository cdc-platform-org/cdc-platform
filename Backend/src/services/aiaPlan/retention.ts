/**
 * Aia plan conversations are personal data: they are kept for 12 months at most. A daily job (server.ts) deletes older
 * messages; plans, modules and progress stay. Everything of a user also goes when the account is anonymised
 * (services/account/accountCleanupService.ts) and with the plan itself (cascade).
 * Exports: CHAT_RETENTION_MONTHS, purgeOldChatMessages.
 */
import { prisma } from '../../lib/prisma';

export const CHAT_RETENTION_MONTHS = 12;

export async function purgeOldChatMessages(now: Date = new Date()): Promise<number> {
  const cutoff = new Date(now);
  cutoff.setMonth(cutoff.getMonth() - CHAT_RETENTION_MONTHS);
  const { count } = await prisma.aiaChatMessage.deleteMany({ where: { createdAt: { lt: cutoff } } });
  return count;
}
