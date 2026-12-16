/**
 * Ready-made course agent - one-click publish of a built course, the admin overview, the LIVE / AI split, and the
 * knowledge-version decisions that must also touch lessons (a RAG_UPDATE proposal).
 * Exports: publishReadyCourse, unpublishReadyCourse, listCoursesByKind, setDeliveryMode, updateReadyCourseSettings,
 *          publishCourseVersion, rejectCourseVersion, publishBlockers.
 *
 * Publishing is deterministic (no AI): the build finished, every AI lesson stands for a catalog lesson, the exam is
 * attached, the price is set. A MONTHLY course is refused until the platform sells 30-day course renewals: today a course
 * purchase is a lasting enrollment (services/learning/courseSaleService.ts), so selling it as "monthly" would be wrong.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { publishVersion, rejectVersion } from '../courseKnowledge';
import { notifyCoursePublished } from '../updateNotifications';
import { localizeCatalog } from './localize';
import { applyRagUpdateInTx, discardRagUpdate, prepareRagApply } from './update';
import { clearRetrievalCache } from '../courseMentorAgent/retrieval';
import { folderSubtreeIds } from './ragSources';
import { ReadyCourseError } from './types';

export type CourseKind = 'AI_READY_MADE' | 'LIVE';

/** Pure: why a course cannot be published yet (empty = it can). */
export function publishBlockers(c: {
  ragBuildStatus: string | null;
  originalPrice: number;
  billingType: 'ONE_TIME' | 'MONTHLY';
  catalogLessons: number;
  mentorLessons: number;
  linkedMentorLessons: number;
  hasExam: boolean;
}): string[] {
  const out: string[] = [];
  if (c.ragBuildStatus && c.ragBuildStatus !== 'READY') out.push('BUILD_NOT_READY');
  if (c.catalogLessons === 0) out.push('NO_LESSONS');
  if (c.mentorLessons > 0 && c.linkedMentorLessons < c.mentorLessons) out.push('LESSONS_NOT_LINKED');
  if (!c.hasExam) out.push('NO_EXAM');
  if (c.originalPrice <= 0) out.push('NO_PRICE');
  if (c.billingType === 'MONTHLY') out.push('MONTHLY_NOT_AVAILABLE');
  return out;
}

async function blockersOf(courseId: string): Promise<{ blockers: string[]; status: string }> {
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: { status: true, originalPrice: true, billingType: true, exam: { select: { id: true } }, agentConfig: { select: { ragBuildStatus: true, mentorCourseId: true } } },
  });
  if (!course) throw new ReadyCourseError(404, 'Course not found.');
  const catalogIds = (await prisma.lesson.findMany({ where: { section: { courseId } }, select: { id: true } })).map((l) => l.id);
  const mentorCourseId = course.agentConfig?.mentorCourseId;
  const [mentorLessons, linked] = mentorCourseId
    ? await Promise.all([
        prisma.mentorLesson.count({ where: { courseId: mentorCourseId } }),
        prisma.mentorLesson.count({ where: { courseId: mentorCourseId, catalogLessonId: { in: catalogIds } } }),
      ])
    : [0, 0];
  return {
    status: course.status,
    blockers: publishBlockers({
      ragBuildStatus: course.agentConfig?.ragBuildStatus ?? null, originalPrice: course.originalPrice, billingType: course.billingType,
      catalogLessons: catalogIds.length, mentorLessons, linkedMentorLessons: linked, hasExam: !!course.exam,
    }),
  };
}

export async function publishReadyCourse(courseId: string): Promise<void> {
  const { blockers, status } = await blockersOf(courseId);
  if (status === 'PUBLISHED') return;
  if (blockers.length) throw new ReadyCourseError(409, `The course cannot be published yet: ${blockers.join(', ')}.`, blockers[0]);
  // Conditional on the build state too: a rebuild claimed between the check above and this write keeps the course off sale.
  const updated = await prisma.course.updateMany({
    where: {
      id: courseId,
      status: { not: 'PUBLISHED' },
      OR: [{ agentConfig: { is: null } }, { agentConfig: { is: { ragBuildStatus: null } } }, { agentConfig: { is: { ragBuildStatus: 'READY' } } }],
    },
    data: { status: 'PUBLISHED' },
  });
  if (updated.count === 0) throw new ReadyCourseError(409, 'The course changed while publishing (a build started?): reload and try again.', 'BUILD_NOT_READY');
  // Same rule as routes/courses/catalog.ts: only the moment a course BECOMES published notifies, never a restore from ARCHIVED.
  if (status !== 'ARCHIVED') notifyCoursePublished(courseId);
}

export async function unpublishReadyCourse(courseId: string): Promise<void> {
  const updated = await prisma.course.updateMany({ where: { id: courseId, status: 'PUBLISHED' }, data: { status: 'DRAFT' } });
  if (updated.count === 0) throw new ReadyCourseError(409, 'Only a published course can be taken off sale.');
}

/** Admin overview: ready-made AI courses (AI_AGENT_COURSE) and live courses (LIVE_WORKSHOP) never mix. */
export async function listCoursesByKind(kind: CourseKind) {
  const courses = await prisma.course.findMany({
    where: { deliveryMode: kind === 'AI_READY_MADE' ? 'AI_AGENT_COURSE' : 'LIVE_WORKSHOP' },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true, title: true, category: true, status: true, originalPrice: true, billingType: true, deliveryMode: true, createdAt: true,
      _count: { select: { enrollments: true, sections: true } },
      agentConfig: { select: { ragBuildStatus: true, ragBuildError: true, ragSyncedAt: true, mentorCourseId: true, activeKnowledgeVersionId: true } },
    },
  });
  const mentorIds = courses.map((c) => c.agentConfig?.mentorCourseId).filter((id): id is string => !!id);
  const mentors = mentorIds.length ? await prisma.mentorCourse.findMany({ where: { id: { in: mentorIds } }, select: { id: true, status: true, planProgress: true } }) : [];
  const drafts = await prisma.courseKnowledgeVersion.findMany({ where: { courseId: { in: courses.map((c) => c.id) }, status: 'DRAFT', generatedBy: 'RAG_UPDATE' }, select: { id: true, courseId: true } });
  const versions = await prisma.courseKnowledgeVersion.findMany({ where: { id: { in: courses.map((c) => c.agentConfig?.activeKnowledgeVersionId).filter((id): id is string => !!id) } }, select: { id: true, version: true } });
  return courses.map(({ agentConfig, _count, ...c }) => {
    const mentor = mentors.find((m) => m.id === agentConfig?.mentorCourseId);
    return {
      ...c,
      enrolledCount: _count.enrollments,
      moduleCount: _count.sections,
      agentBuilt: !!agentConfig?.ragBuildStatus,
      hasAiTeacher: !!agentConfig?.mentorCourseId,
      buildStatus: agentConfig?.ragBuildStatus ?? null,
      buildError: agentConfig?.ragBuildError ?? null,
      buildProgress: agentConfig?.ragBuildStatus === 'BUILDING' ? (mentor?.planProgress ?? null) : null,
      syncedAt: agentConfig?.ragSyncedAt ?? null,
      knowledgeVersion: versions.find((v) => v.id === agentConfig?.activeKnowledgeVersionId)?.version ?? null,
      openUpdateVersionId: drafts.find((d) => d.courseId === c.id)?.id ?? null,
    };
  });
}

/** Moves a course between the two lists (a course that was filed under the wrong kind). Same seat rule as the course form. */
export async function setDeliveryMode(courseId: string, deliveryMode: 'LIVE_WORKSHOP' | 'AI_AGENT_COURSE'): Promise<void> {
  const updated = await prisma.course.updateMany({ where: { id: courseId }, data: { deliveryMode, ...(deliveryMode === 'AI_AGENT_COURSE' ? { maxCapacity: null } : {}) } });
  if (updated.count === 0) throw new ReadyCourseError(404, 'Course not found.');
}

export async function updateReadyCourseSettings(courseId: string, patch: { priceGel?: number; billingType?: 'ONE_TIME' | 'MONTHLY'; folderIds?: string[]; sourceKeys?: string[] }): Promise<void> {
  const course = await prisma.course.findUnique({ where: { id: courseId }, select: { status: true, agentConfig: { select: { ragBuildStatus: true } } } });
  if (!course) throw new ReadyCourseError(404, 'Course not found.');
  if (patch.billingType === 'MONTHLY' && course.status === 'PUBLISHED') throw new ReadyCourseError(409, 'A published course cannot switch to monthly payment yet.', 'MONTHLY_NOT_AVAILABLE');
  if ((patch.folderIds || patch.sourceKeys) && !course.agentConfig?.ragBuildStatus) throw new ReadyCourseError(400, 'Knowledge sources belong to agent-built courses only.');
  if (patch.folderIds?.length) {
    const folders = await prisma.knowledgeFolder.findMany({ select: { id: true, parentId: true } });
    if (folderSubtreeIds(patch.folderIds, folders).length === 0) throw new ReadyCourseError(400, 'Unknown knowledge folder.');
  }
  await prisma.$transaction(async (tx) => {
    const data: Prisma.CourseUpdateInput = {};
    if (patch.priceGel !== undefined) data.originalPrice = Math.round(patch.priceGel * 100);
    if (patch.billingType) data.billingType = patch.billingType;
    if (Object.keys(data).length) await tx.course.update({ where: { id: courseId }, data });
    if (patch.folderIds || patch.sourceKeys) {
      await tx.courseAgentConfig.update({ where: { courseId }, data: { ...(patch.folderIds ? { ragFolderIds: patch.folderIds } : {}), ...(patch.sourceKeys ? { ragSourceKeys: patch.sourceKeys } : {}) } });
    }
  });
}

/** Publishes any knowledge version; a ready-made course's update proposal first rewrites the outdated modules' lessons. */
export async function publishCourseVersion(versionId: string, adminId: string): Promise<void> {
  // Read-only preparation outside the transaction (studio tools, modules); the writes happen inside publishVersion's locked
  // transaction, so the lessons change exactly when - and only if - the version is published.
  const prepared = await prepareRagApply(versionId);
  await publishVersion(versionId, adminId, prepared ? (tx) => applyRagUpdateInTx(tx, prepared) : undefined);
  if (prepared) {
    clearRetrievalCache(prepared.mentorCourseId);
    // The update wrote the main language into both fields of the changed modules: translate those again (best effort).
    await localizeCatalog(prepared.courseId, { onlyUntranslated: true });
  }
}

export async function rejectCourseVersion(versionId: string, reason: string, adminId: string): Promise<void> {
  await rejectVersion(versionId, reason, adminId);
  await discardRagUpdate(versionId);
}
