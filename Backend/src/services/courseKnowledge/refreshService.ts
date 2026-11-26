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

  const lockSince = new Date(Date.now() - LOCK_MINUTES * 60_000);
  const running = await prisma.courseKnowledgeUpdateRun.findFirst({ where: { courseId, status: 'RUNNING', startedAt: { gte: lockSince } } });
  if (running) return { status: 'SKIPPED', reason: 'Another refresh is already running.' };

  const run = await prisma.courseKnowledgeUpdateRun.create({ data: { courseId, trigger } });
  const now = new Date();
  try {
    const sources = await collectSources(courseId);
    const { rawItems, costUsd } = await structureKnowledge(config.topic, sources, now);
    if (costUsd > config.maxCostUsdPerRun) throw new Error(`Run cost $${costUsd.toFixed(2)} exceeds the cap of $${config.maxCostUsdPerRun}.`);

    const validation = validateItems(rawItems, { sourceTexts: sourceTextMap(sources), now, maxAgeMonths: MAX_AGE_MONTHS });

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
    if (enough && trigger === 'CRON' && config.autoPublish) {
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
    // The previous published version stays active; retry soon.
    await prisma.courseAgentConfig.update({
      where: { courseId },
      data: { nextKnowledgeUpdateAt: new Date(Date.now() + RETRY_AFTER_FAILURE_HOURS * 3_600_000) },
    });
    return { status: 'FAILED', reason: message };
  }
}

// Called by the scheduler: refreshes every course whose next-update time has come.
export async function runDueRefreshes(limit = 5): Promise<Array<{ courseId: string } & RefreshOutcome>> {
  const due = await prisma.courseAgentConfig.findMany({
    where: { autoUpdateEnabled: true, OR: [{ nextKnowledgeUpdateAt: null }, { nextKnowledgeUpdateAt: { lte: new Date() } }] },
    orderBy: { nextKnowledgeUpdateAt: 'asc' },
    take: limit,
    select: { courseId: true },
  });
  const results: Array<{ courseId: string } & RefreshOutcome> = [];
  for (const { courseId } of due) results.push({ courseId, ...(await refreshCourseKnowledge(courseId, 'CRON')) });
  return results;
}

export { estimateCostUsd };
