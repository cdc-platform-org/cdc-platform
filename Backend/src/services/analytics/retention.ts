// Retention for self-hosted site analytics: raw AnalyticsEvent rows older than
// 180 days are deleted (scheduled daily from server.ts). Reports for longer
// periods are therefore capped at 180 days.
import { prisma } from '../../lib/prisma';

export const ANALYTICS_RETENTION_DAYS = 180;

export async function purgeOldAnalyticsEvents(now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - ANALYTICS_RETENTION_DAYS * 86400000);
  const { count } = await prisma.analyticsEvent.deleteMany({ where: { createdAt: { lt: cutoff } } });
  return count;
}
