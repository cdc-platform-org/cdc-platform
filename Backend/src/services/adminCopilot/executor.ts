/**
 * Admin copilot - confirming / cancelling prepared actions, with the audit log.
 * Exports: confirmAction, cancelAction, listPendingActions.
 *
 * Confirm applies the arguments STORED with the action (what the admin saw in the preview), never anything
 * sent by the browser. The PENDING -> APPLYING flip is a single atomic update, so a double click or a retry
 * can never apply a change twice. Every applied or cancelled action is written to the audit log.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { logAdminAction } from '../account/auditLogService';
import { toolByName } from './registry';
import { CopilotError, Preview } from './types';

const dto = (row: { id: string; tool: string; preview: Prisma.JsonValue; expiresAt: Date }) => ({ id: row.id, tool: row.tool, preview: row.preview as unknown as Preview, expiresAt: row.expiresAt.toISOString() });

export async function listPendingActions(adminId: string) {
  const rows = await prisma.adminCopilotAction.findMany({ where: { adminId, status: 'PENDING', expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' }, take: 20 });
  return rows.map(dto);
}

async function explainNotClaimed(adminId: string, id: string): Promise<never> {
  const row = await prisma.adminCopilotAction.findUnique({ where: { id } });
  if (!row || row.adminId !== adminId) throw new CopilotError('Action not found.', 404);
  if (row.status === 'PENDING') {
    await prisma.adminCopilotAction.update({ where: { id }, data: { status: 'EXPIRED' } });
    throw new CopilotError('This action expired. Ask Iako to prepare it again.', 410);
  }
  throw new CopilotError(`This action is already ${row.status.toLowerCase()}.`, 409);
}

export async function confirmAction(adminId: string, id: string) {
  const claimed = await prisma.adminCopilotAction.updateMany({ where: { id, adminId, status: 'PENDING', expiresAt: { gt: new Date() } }, data: { status: 'APPLYING' } });
  if (claimed.count === 0) return explainNotClaimed(adminId, id);

  const row = await prisma.adminCopilotAction.findUniqueOrThrow({ where: { id } });
  const preview = row.preview as unknown as Preview;
  try {
    const tool = toolByName(row.tool);
    if (!tool || tool.kind !== 'write') throw new CopilotError('Unknown action type.');
    const args = tool.schema.parse(row.args);
    const result = await tool.apply(args as never, { adminId });
    await prisma.adminCopilotAction.update({ where: { id }, data: { status: 'APPLIED', appliedAt: new Date(), result: (result ?? {}) as Prisma.InputJsonValue } });
    await logAdminAction({
      action: `COPILOT_${row.tool.toUpperCase()}`,
      targetType: preview.target.type,
      targetId: preview.target.id,
      performedById: adminId,
      metadata: { actionId: id, summary: preview.summary, fields: preview.changes.map((c) => c.field) },
    });
    return { status: 'APPLIED' as const, summary: preview.summary, result: result ?? null };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed.';
    await prisma.adminCopilotAction.update({ where: { id }, data: { status: 'FAILED', error: message.slice(0, 1000) } });
    if (!(err instanceof CopilotError)) console.error('[adminCopilot] apply failed', row.tool, err);
    throw err instanceof CopilotError ? err : new CopilotError('The change could not be applied. Nothing was logged as done.', 500);
  }
}

export async function cancelAction(adminId: string, id: string) {
  const claimed = await prisma.adminCopilotAction.updateMany({ where: { id, adminId, status: 'PENDING' }, data: { status: 'CANCELLED' } });
  if (claimed.count === 0) return explainNotClaimed(adminId, id);
  const row = await prisma.adminCopilotAction.findUniqueOrThrow({ where: { id } });
  const preview = row.preview as unknown as Preview;
  await logAdminAction({ action: 'COPILOT_CANCELLED', targetType: preview.target.type, targetId: preview.target.id, performedById: adminId, metadata: { actionId: id, tool: row.tool } });
  return { status: 'CANCELLED' as const };
}
