/**
 * Knowledge curator - the platform-wide daily budget of runs that fetch pages and call the model.
 * Exports: CURATOR_DAILY_RUN_CAP, CURATOR_RUN_ACTION, curatorRunsToday, bookCuratorRun.
 *
 * One budget for every such run (topic run, folder discovery, bulk import of pages, transcript distillation), counted in the audit
 * log. A run is booked BEFORE it starts (a crash or a timeout still counts) and the cap is checked AFTER booking, on the count that
 * includes this run: check-then-book would let several parallel requests all see "29 of 30 used" and all start.
 * Callers: routes/admin/adminKnowledgeLibrary.ts, routes/admin/adminKnowledgeIngestion.ts.
 */
import { prisma } from '../../lib/prisma';

export const CURATOR_DAILY_RUN_CAP = 30;
export const CURATOR_RUN_ACTION = 'knowledge-curator.run';

const startOfToday = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
};

export const curatorRunsToday = (): Promise<number> => prisma.auditLog.count({ where: { action: CURATOR_RUN_ACTION, createdAt: { gte: startOfToday() } } });

/** Books one run; false = the daily cap is used up (the booking still stands, as a refused attempt). */
export async function bookCuratorRun(performedById: string, targetType: string, targetId: string): Promise<boolean> {
  await prisma.auditLog.create({ data: { action: CURATOR_RUN_ACTION, targetType, targetId, performedById } });
  return (await curatorRunsToday()) <= CURATOR_DAILY_RUN_CAP;
}
