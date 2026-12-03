/**
 * Course knowledge — the refresh pipeline (collect -> structure -> validate -> merge -> store [-> publish]).
 * Exports: RefreshTrigger, RefreshOutcome, refreshCourseKnowledge, runDueRefreshes.
 *
 * Safety properties:
 *  - one run per course at a time (RUNNING row younger than LOCK_MINUTES = lock);
 *  - hard cost cap per run (CourseAgentConfig.maxCostUsdPerRun);
 *  - the new version is built from validated items merged with the previous
 *    published version, so a thin or failed run never shrinks the knowledge;
 *  - versions start as DRAFT; they auto-publish only when the config has
 *    autoPublish = true AND the run came from the scheduler AND validation
 *    passed the course's minValidRatio. Manual runs are always DRAFT.
 *    A course with a human review cycle (officialSourcesOnly) never auto-publishes: an admin decides every change.
 *  - one proposal at a time: a DRAFT waiting for review blocks the next run (and the scheduler skips such a course).
 *  - MentorLesson / MentorLessonSession / MentorTask rows are never touched.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { collectSources, sourceTextMap } from './collect';
import { structureKnowledge, estimateCostUsd } from './structure';
import { validateItems } from './validate';
import { mergeWithPrevious } from './diff';
import { publishVersion } from './publish';
import { StoredItem } from './types';

export type RefreshTrigger = 'CRON' | 'ADMIN_MANUAL';

export interface RefreshOutcome {
  status: 'CREATED' | 'SKIPPED' | 'FAILED';
  versionId?: string;
  versionStatus?: string;
  reason?: string;
}

const LOCK_MINUTES = 30;
const RETRY_AFTER_FAILURE_HOURS = 6;
const MAX_AGE_MONTHS = 12;
const MIN_FRESH_FOR_NON_EMPTY = 1;

function toStored(i: {
  kind: string;
  stableKey: string;
  payload: Prisma.JsonValue;
  asOfDate: Date | null;
  expiresAt: Date | null;
  sourceUrl: string | null;
  confidence: number;
  verified: boolean;
}): StoredItem {
  return { ...i, kind: i.kind as StoredItem['kind'], payload: i.payload as StoredItem['payload'] };
}

export async function refreshCourseKnowledge(courseId: string, trigger: RefreshTrigger): Promise<RefreshOutcome> {
  const config = await prisma.courseAgentConfig.findUnique({ where: { courseId } });
  if (!config) return { status: 'SKIPPED', reason: 'No agent config for this course.' };

  // Official-sources-only (human review) courses: one proposal at a time - a DRAFT that nobody has decided on yet blocks a new one (they would pile up
  // unread). The admin publishes or rejects first. Other courses keep their old behaviour (an auto-publishing course must never be blocked by a stray DRAFT).
  if (config.officialSourcesOnly) {
    const waiting = await prisma.courseKnowledgeVersion.findFirst({ where: { courseId, status: 'DRAFT' }, select: { version: true } });
    if (waiting) return { status: 'SKIPPED', reason: `Version ${waiting.version} is waiting for review: publish or reject it first.` };
  }

  const lockSince = new Date(Date.now() - LOCK_MINUTES * 60_000);
  const running = await prisma.courseKnowledgeUpdateRun.findFirst({ where: { courseId, status: 'RUNNING', startedAt: { gte: lockSince } } });
  if (running) return { status: 'SKIPPED', reason: 'Another refresh is already running.' };

  // A course with a human review cycle (official sources only) is NEVER published by a machine: every change waits for an admin.
  const humanReview = config.officialSourcesOnly;

  const run = await prisma.courseKnowledgeUpdateRun.create({ data: { courseId, trigger } });
  const now = new Date();
  try {
    const sources = await collectSources(courseId, { officialOnly: config.officialSourcesOnly });
    // Nothing could be read (every official host failed or was blocked): that is a failed check, never "nothing new". Fail before paying for the model;
    // the review date stays overdue and the run is retried soon.
    if (humanReview && sources.length === 0) throw new Error('No official source could be read this time, so nothing was checked.');
    const { rawItems, costUsd } = await structureKnowledge(config.topic, sources, now, config.newsWindowDays);
    if (costUsd > config.maxCostUsdPerRun) throw new Error(`Run cost $${costUsd.toFixed(2)} exceeds the cap of $${config.maxCostUsdPerRun}.`);

    const validation = validateItems(rawItems, { sourceTexts: sourceTextMap(sources), now, maxAgeMonths: MAX_AGE_MONTHS, newsWindowDays: config.newsWindowDays });

    // A course with a human review cycle: "nothing new in the window" is a correct answer, not a failed validation. No version is written
    // (nothing to decide on), the check counts as done, and the next review is planned. The published course is untouched.
    if (humanReview && rawItems.length === 0) {
      const next = new Date(now.getTime() + config.updateIntervalDays * 86_400_000);
      await prisma.courseAgentConfig.update({ where: { courseId }, data: { lastKnowledgeUpdateAt: now, nextKnowledgeUpdateAt: next, lastReviewedAt: now, nextReviewDueAt: next } });
      await prisma.courseKnowledgeUpdateRun.update({ where: { id: run.id }, data: { status: 'SUCCEEDED', costUsd, finishedAt: new Date() } });
      return { status: 'SKIPPED', reason: 'The check found nothing new in the review window; the published course stays as it is.' };
    }

    const active = config.activeKnowledgeVersionId
      ? await prisma.courseKnowledgeVersion.findUnique({ where: { id: config.activeKnowledgeVersionId }, include: { items: true } })
      : null;
    const previous = (active?.items ?? []).map(toStored);
    const { items: merged, diff } = mergeWithPrevious(previous, validation.items, now);

    const enough = validation.items.length >= MIN_FRESH_FOR_NON_EMPTY && validation.validRatio >= config.minValidRatio;
    const last = await prisma.courseKnowledgeVersion.findFirst({ where: { courseId }, orderBy: { version: 'desc' }, select: { version: true } });

    const version = await prisma.courseKnowledgeVersion.create({
      data: {
        courseId,
        version: (last?.version ?? 0) + 1,
        status: enough ? 'DRAFT' : 'REJECTED',
        generatedBy: trigger,
        costUsd,
        diff: diff as unknown as Prisma.InputJsonValue,
        validationReport: {
          total: validation.total,
          kept: validation.items.length,
          validRatio: validation.validRatio,
          dropped: validation.dropped,
          sourcesFetched: sources.map((s) => s.url),
        } as unknown as Prisma.InputJsonValue,
        rejectedReason: enough ? null : `Only ${validation.items.length}/${validation.total} items passed validation (need ratio >= ${config.minValidRatio}).`,
        summary: `+${diff.added.length} new, ${diff.updated.length} updated, ${diff.expired.length} expired, ${diff.unchanged} unchanged`,
        items: {
          create: merged.map((i) => ({
            kind: i.kind,
            stableKey: i.stableKey,
            payload: i.payload as unknown as Prisma.InputJsonValue,
            asOfDate: i.asOfDate,
            expiresAt: i.expiresAt,
            sourceUrl: i.sourceUrl,
            confidence: i.confidence,
            verified: i.verified,
          })),
        },
      },
    });

    let finalStatus: string = version.status;
    if (enough && trigger === 'CRON' && config.autoPublish && !humanReview) {
      await publishVersion(version.id, null);
      finalStatus = 'PUBLISHED';
    }

    await prisma.courseAgentConfig.update({
      where: { courseId },
      data: { lastKnowledgeUpdateAt: now, nextKnowledgeUpdateAt: new Date(now.getTime() + config.updateIntervalDays * 86_400_000) },
    });
    await prisma.courseKnowledgeUpdateRun.update({
      where: { id: run.id },
      data: { status: 'SUCCEEDED', versionId: version.id, costUsd, finishedAt: new Date() },
    });
    return { status: 'CREATED', versionId: version.id, versionStatus: finalStatus };
  } catch (err) {
    const message = (err as Error).message.slice(0, 1000);
    await prisma.courseKnowledgeUpdateRun.update({ where: { id: run.id }, data: { status: 'FAILED', error: message, finishedAt: new Date() } });
    // The previous published version stays active; retry soon. A unique-violation means another instance created this version first (two
    // schedulers at the same minute): that run's own result stands, so the clock it set is not overwritten.
    if ((err as { code?: string }).code !== 'P2002') {
      await prisma.courseAgentConfig.update({
        where: { courseId },
        data: { nextKnowledgeUpdateAt: new Date(Date.now() + RETRY_AFTER_FAILURE_HOURS * 3_600_000) },
      });
    }
    return { status: 'FAILED', reason: message };
  }
}

/** The courses the scheduler refreshes now: the machine's turn has come AND (for a course with a human review cycle) the review is due too. */
export async function findDueCourseIds(now = new Date(), limit = 5): Promise<string[]> {
  const due = await prisma.courseAgentConfig.findMany({
    where: {
      autoUpdateEnabled: true,
      AND: [
        // A managed (official-sources-only) course with a proposal nobody has decided on is blocked anyway; leaving it out keeps it from filling the limited batch every hour.
        { OR: [{ officialSourcesOnly: false }, { course: { knowledgeVersions: { none: { status: 'DRAFT' } } } }] },
        { OR: [{ nextKnowledgeUpdateAt: null }, { nextKnowledgeUpdateAt: { lte: now } }] }, { OR: [{ nextReviewDueAt: null }, { nextReviewDueAt: { lte: now } }] }],
    },
    orderBy: { nextKnowledgeUpdateAt: 'asc' },
    take: limit,
    select: { courseId: true },
  });
  return due.map((d) => d.courseId);
}

// Called by the scheduler: refreshes every course whose next-update time has come.
export async function runDueRefreshes(limit = 5): Promise<Array<{ courseId: string } & RefreshOutcome>> {
  const results: Array<{ courseId: string } & RefreshOutcome> = [];
  for (const courseId of await findDueCourseIds(new Date(), limit)) results.push({ courseId, ...(await refreshCourseKnowledge(courseId, 'CRON')) });
  return results;
}

export { estimateCostUsd };
