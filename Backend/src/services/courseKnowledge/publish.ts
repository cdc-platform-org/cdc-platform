/**
 * Course knowledge — publish / reject / rollback of a version, and reading the active one.
 * Exports: KnowledgeError, publishVersion, rejectVersion, rollbackToVersion, getActiveKnowledge.
 *
 * Only CourseAgentConfig.activeKnowledgeVersionId decides what the agent uses.
 * Versions are never deleted. Only a DRAFT's item text can be edited, by an admin, before the decision (review.ts); once published or rejected a
 * version never changes, so student sessions that reference an
 * older version stay valid and a bad publish can be rolled back.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';

export class KnowledgeError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
    this.name = 'KnowledgeError';
  }
}

// A HUMAN decision (an admin id) closes the review cycle: the course was reviewed now and the next review is due one interval later
// (the scheduler's own clock follows it). An automatic publish (no admin id) leaves the review fields alone.
async function recordReview(tx: Prisma.TransactionClient, courseId: string, adminId: string | null, at: Date): Promise<void> {
  if (!adminId) return;
  const config = await tx.courseAgentConfig.findUnique({ where: { courseId }, select: { updateIntervalDays: true } });
  if (!config) return;
  const due = new Date(at.getTime() + config.updateIntervalDays * 86_400_000);
  await tx.courseAgentConfig.update({ where: { courseId }, data: { lastReviewedAt: at, nextReviewDueAt: due, nextKnowledgeUpdateAt: due } });
}

// Serialises every decision about one version (publish / reject / edit): the second one waits for the first, then sees its real status.
async function lockVersion(tx: Prisma.TransactionClient, versionId: string): Promise<void> {
  await tx.$queryRaw`SELECT "id" FROM "course_knowledge_versions" WHERE "id" = ${versionId} FOR UPDATE`;
}

// Publish and rollback change WHICH version is live, so they also serialise per course (always version first, then the course's config row - never the
// other way round, so no two transactions can wait for each other). Without it two publishes of different DRAFTs could leave both PUBLISHED.
async function lockCourse(tx: Prisma.TransactionClient, courseId: string): Promise<void> {
  await tx.$queryRaw`SELECT "id" FROM "course_agent_configs" WHERE "courseId" = ${courseId} FOR UPDATE`;
}

// beforePublish runs INSIDE the same transaction, after both locks and the DRAFT check: work that must happen exactly when the
// version is published (readyCourseAgent's lesson rewrite) can never land for a version that a parallel reject closed.
export async function publishVersion(
  versionId: string,
  adminId: string | null,
  beforePublish?: (tx: Prisma.TransactionClient, version: { id: string; courseId: string; generatedBy: string; diff: Prisma.JsonValue }) => Promise<void>
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await lockVersion(tx, versionId);
    const v = await tx.courseKnowledgeVersion.findUnique({ where: { id: versionId } });
    if (!v) throw new KnowledgeError('Version not found.', 404);
    if (v.status !== 'DRAFT') throw new KnowledgeError(`Only a DRAFT version can be published (this one is ${v.status}).`);
    await lockCourse(tx, v.courseId);
    if (beforePublish) await beforePublish(tx, v);
    const at = new Date();
    await tx.courseKnowledgeVersion.updateMany({ where: { courseId: v.courseId, status: 'PUBLISHED' }, data: { status: 'SUPERSEDED' } });
    await tx.courseKnowledgeVersion.update({
      where: { id: v.id },
      data: { status: 'PUBLISHED', publishedAt: at, publishedById: adminId, ...(adminId ? { reviewedAt: at, reviewedById: adminId } : {}) },
    });
    await tx.courseAgentConfig.update({ where: { courseId: v.courseId }, data: { activeKnowledgeVersionId: v.id } });
    await recordReview(tx, v.courseId, adminId, at);
  }, { timeout: 60_000 });
}

export async function rejectVersion(versionId: string, reason: string, adminId: string | null): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await lockVersion(tx, versionId);
    const v = await tx.courseKnowledgeVersion.findUnique({ where: { id: versionId } });
    if (!v) throw new KnowledgeError('Version not found.', 404);
    if (v.status !== 'DRAFT') throw new KnowledgeError('Only a DRAFT version can be rejected.');
    await lockCourse(tx, v.courseId); // recordReview below updates the course's config row
    const at = new Date();
    await tx.courseKnowledgeVersion.update({
      where: { id: v.id },
      data: { status: 'REJECTED', rejectedReason: reason.slice(0, 500), ...(adminId ? { reviewedAt: at, reviewedById: adminId } : {}) },
    });
    await recordReview(tx, v.courseId, adminId, at);
  });
}

// Re-activates an older, previously published version (status SUPERSEDED).
export async function rollbackToVersion(versionId: string, adminId: string | null): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await lockVersion(tx, versionId);
    const target = await tx.courseKnowledgeVersion.findUnique({ where: { id: versionId } });
    if (!target) throw new KnowledgeError('Version not found.', 404);
    if (target.status !== 'SUPERSEDED' && target.status !== 'ROLLED_BACK') {
      throw new KnowledgeError('Only a previously published version can be restored.');
    }
    await lockCourse(tx, target.courseId);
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
