/**
 * "Approve whole campaign": an explicit admin action that approves every
 * still-DRAFT post mirrored from one CMO campaign's tasks, exactly as if each
 * post's Approve button was pressed (same status move, approvedById, and
 * social/publisher.ts onPostApproved, which releases the task to the queue).
 * Posts whose visuals are not READY are left as drafts and reported.
 * Exports: approveCampaign.
 */
import { prisma } from '../../lib/prisma';
import { onPostApproved } from '../social/publisher';

export async function approveCampaign(campaignId: string, userId: string): Promise<{ approved: number; skipped: string[] }> {
  const tasks = await prisma.cmoTask.findMany({
    where: { campaignId, status: 'PENDING_APPROVAL', marketingPostId: { not: null } },
    include: { marketingPost: true },
  });
  let approved = 0;
  const skipped: string[] = [];
  const now = new Date();
  for (const task of tasks) {
    const post = task.marketingPost;
    if (!post || post.status !== 'DRAFT') continue;
    if (post.visualsStatus && post.visualsStatus !== 'READY') {
      skipped.push(post.id);
      continue;
    }
    // Compare-and-swap: an admin acting on the same post meanwhile wins.
    const moved = await prisma.marketingPost.updateMany({
      where: { id: post.id, status: 'DRAFT' },
      data: { status: 'APPROVED', approvedAt: now, approvedById: userId, rejectionReason: null },
    });
    if (!moved.count) continue;
    await onPostApproved(post.id);
    approved += 1;
  }
  return { approved, skipped };
}
