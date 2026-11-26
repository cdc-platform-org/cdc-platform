/**
 * Course knowledge — publish / reject / rollback of a version, and reading the active one.
 * Exports: KnowledgeError, publishVersion, rejectVersion, rollbackToVersion, getActiveKnowledge.
 *
 * Only CourseAgentConfig.activeKnowledgeVersionId decides what the agent uses.
 * Versions are never deleted or edited, so student sessions that reference an
 * older version stay valid and a bad publish can be rolled back.
 */
import { prisma } from '../../lib/prisma';

export class KnowledgeError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
    this.name = 'KnowledgeError';
  }
}

export async function publishVersion(versionId: string, adminId: string | null): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const v = await tx.courseKnowledgeVersion.findUnique({ where: { id: versionId } });
    if (!v) throw new KnowledgeError('Version not found.', 404);
    if (v.status !== 'DRAFT') throw new KnowledgeError(`Only a DRAFT version can be published (this one is ${v.status}).`);
    await tx.courseKnowledgeVersion.updateMany({ where: { courseId: v.courseId, status: 'PUBLISHED' }, data: { status: 'SUPERSEDED' } });
    await tx.courseKnowledgeVersion.update({ where: { id: v.id }, data: { status: 'PUBLISHED', publishedAt: new Date(), publishedById: adminId } });
    await tx.courseAgentConfig.update({ where: { courseId: v.courseId }, data: { activeKnowledgeVersionId: v.id } });
  });
}

export async function rejectVersion(versionId: string, reason: string): Promise<void> {
  const v = await prisma.courseKnowledgeVersion.findUnique({ where: { id: versionId } });
  if (!v) throw new KnowledgeError('Version not found.', 404);
  if (v.status !== 'DRAFT') throw new KnowledgeError('Only a DRAFT version can be rejected.');
  await prisma.courseKnowledgeVersion.update({ where: { id: v.id }, data: { status: 'REJECTED', rejectedReason: reason.slice(0, 500) } });
}

// Re-activates an older, previously published version (status SUPERSEDED).
export async function rollbackToVersion(versionId: string, adminId: string | null): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const target = await tx.courseKnowledgeVersion.findUnique({ where: { id: versionId } });
    if (!target) throw new KnowledgeError('Version not found.', 404);
    if (target.status !== 'SUPERSEDED' && target.status !== 'ROLLED_BACK') {
      throw new KnowledgeError('Only a previously published version can be restored.');
    }
    await tx.courseKnowledgeVersion.updateMany({ where: { courseId: target.courseId, status: 'PUBLISHED' }, data: { status: 'ROLLED_BACK' } });
    await tx.courseKnowledgeVersion.update({ where: { id: target.id }, data: { status: 'PUBLISHED', publishedAt: new Date(), publishedById: adminId } });
    await tx.courseAgentConfig.update({ where: { courseId: target.courseId }, data: { activeKnowledgeVersionId: target.id } });
  });
}

// Non-expired items of the active version, for prompts and the public status.
export async function getActiveKnowledge(courseId: string) {
  const config = await prisma.courseAgentConfig.findUnique({ where: { courseId } });
  if (!config?.activeKnowledgeVersionId) return null;
  const version = await prisma.courseKnowledgeVersion.findUnique({
    where: { id: config.activeKnowledgeVersionId },
    include: { items: true },
  });
  if (!version) return null;
  const now = Date.now();
  return { ...version, items: version.items.filter((i) => !i.expiresAt || i.expiresAt.getTime() > now) };
}
