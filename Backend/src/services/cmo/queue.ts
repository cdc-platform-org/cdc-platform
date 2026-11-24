import { prisma } from '../../lib/prisma';

/** DB compare-and-swap prevents duplicate jobs across instances. Only side-effect-free jobs may be reclaimed. */
export async function claimJob(key: string, retryFailed = false, allowDone = false): Promise<boolean> {
  try { await prisma.cmoJob.create({ data: { key } }); return true; }
  catch (err) { if ((err as { code?: string }).code !== 'P2002') throw err; }
  if (!retryFailed) return false;
  const result = await prisma.cmoJob.updateMany({ where: { key, OR: [
    ...(allowDone ? [{ status: 'DONE' }] : []),
    { status: 'FAILED' }, { status: 'RUNNING', updatedAt: { lt: new Date(Date.now() - 30 * 60_000) } },
  ] }, data: { status: 'RUNNING', error: null } });
  return result.count === 1;
}

export async function finishJob(key: string, error?: string): Promise<void> {
  await prisma.cmoJob.update({ where: { key }, data: { status: error ? 'FAILED' : 'DONE', error: error || null } });
}

/** An interrupted external write is never blindly retried: it may already have succeeded remotely. */
export async function quarantineInterrupted(now = new Date()): Promise<void> {
  const stale = new Date(now.getTime() - 20 * 60_000);
  await prisma.cmoTask.updateMany({ where: { status: 'PUBLISHING', updatedAt: { lt: stale } },
    data: { status: 'UNKNOWN', error: 'Interrupted delivery. Reconcile with provider before retrying.' } });
  await prisma.cmoWebhookEvent.updateMany({ where: { status: 'PROCESSING', updatedAt: { lt: stale } },
    data: { status: 'UNKNOWN', error: 'Interrupted reply. Reconcile before retrying.' } });
}
