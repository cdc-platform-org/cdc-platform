/**
 * Course knowledge - the HUMAN review of a proposed update ("Pending Course Updates").
 * Exports: ItemText, ChangeView, ReviewView, PendingUpdate, editSchema, getReviewView, listPendingUpdates, editDraftItem.
 *
 * A refresh only ever writes a DRAFT proposal (refreshService.ts); the course the students use stays on its PUBLISHED version until an
 * admin decides. This file is what the admin sees and may do before deciding:
 *  - the BEFORE / AFTER of every change against the version that is live now (added, updated, expired), with the source and its date;
 *  - editing the text of a DRAFT item (the agent's own wording is kept in `proposedPayload`, so the edit stays visible and undoable);
 *  - the list of proposals waiting across all courses, and the courses whose review date has passed.
 * Publishing / rejecting is publish.ts. Neither touches lessons, sessions, tasks, enrollments or certificates: students keep their progress.
 */
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { KnowledgeError } from './publish';

export interface ItemText {
  title: string;
  summary: string;
  details?: string;
  quote?: string;
}

export interface ChangeView {
  stableKey: string;
  kind: string;
  change: 'ADDED' | 'UPDATED' | 'EXPIRED';
  /** The live text (null for an added item) and the proposed text (null for an expired one). */
  before: ItemText | null;
  after: ItemText | null;
  /** The agent's own wording when an admin edited the item (null = not edited). */
  proposed: ItemText | null;
  sourceUrl: string | null;
  asOfDate: string | null;
  verified: boolean;
  edited: boolean;
}

export interface ReviewView {
  version: { id: string; version: number; status: string; createdAt: Date; generatedBy: string; summary: string | null };
  course: { id: string; title: string };
  /** The live version the changes are measured against (null = the course has no published knowledge yet). */
  baseline: { id: string; version: number } | null;
  changes: ChangeView[];
  unchanged: number;
  sources: string[];
  review: { lastReviewedAt: Date | null; nextReviewDueAt: Date | null; overdue: boolean };
}

export interface PendingUpdate {
  versionId: string;
  version: number;
  courseId: string;
  courseTitle: string;
  createdAt: Date;
  generatedBy: string;
  counts: { added: number; updated: number; expired: number };
  overdue: boolean;
}

const asText = (payload: unknown): ItemText => payload as ItemText;
const figuresIn = (text: string): string[] => text.match(/\d+(?:[.,]\d+)*/g) ?? [];
const dateOnly = (d: Date | null): string | null => (d ? d.toISOString().slice(0, 10) : null);
const sameContent = (a: { payload: unknown; sourceUrl: string | null; asOfDate: Date | null }, b: { payload: unknown; sourceUrl: string | null; asOfDate: Date | null }): boolean =>
  JSON.stringify([a.payload, a.sourceUrl, dateOnly(a.asOfDate)]) === JSON.stringify([b.payload, b.sourceUrl, dateOnly(b.asOfDate)]);

export async function getReviewView(versionId: string, now = new Date()): Promise<ReviewView> {
  const version = await prisma.courseKnowledgeVersion.findUnique({ where: { id: versionId }, include: { items: true, course: { select: { id: true, title: true } } } });
  if (!version) throw new KnowledgeError('Version not found.', 404);
  const config = await prisma.courseAgentConfig.findUnique({ where: { courseId: version.courseId } });
  const live = config?.activeKnowledgeVersionId && config.activeKnowledgeVersionId !== version.id
    ? await prisma.courseKnowledgeVersion.findUnique({ where: { id: config.activeKnowledgeVersionId }, include: { items: true } })
    : null;
  const baseByKey = new Map((live?.items ?? []).map((i) => [i.stableKey, i]));

  const changes: ChangeView[] = [];
  let unchanged = 0;
  for (const item of [...version.items].sort((a, b) => a.stableKey.localeCompare(b.stableKey))) {
    const base = baseByKey.get(item.stableKey);
    if (base && sameContent(base, item)) {
      unchanged += 1;
      continue;
    }
    changes.push({
      stableKey: item.stableKey,
      kind: item.kind,
      change: base ? 'UPDATED' : 'ADDED',
      before: base ? asText(base.payload) : null,
      after: asText(item.payload),
      proposed: item.proposedPayload ? asText(item.proposedPayload) : null,
      sourceUrl: item.sourceUrl,
      asOfDate: dateOnly(item.asOfDate),
      verified: item.verified,
      edited: item.editedAt !== null,
    });
  }
  const expired = Array.isArray((version.diff as { expired?: unknown } | null)?.expired) ? ((version.diff as { expired: string[] }).expired) : [];
  for (const key of expired) {
    const base = baseByKey.get(key);
    if (base) changes.push({ stableKey: key, kind: base.kind, change: 'EXPIRED', before: asText(base.payload), after: null, proposed: null, sourceUrl: base.sourceUrl, asOfDate: dateOnly(base.asOfDate), verified: base.verified, edited: false });
  }

  const report = version.validationReport as { sourcesFetched?: unknown } | null;
  return {
    version: { id: version.id, version: version.version, status: version.status, createdAt: version.createdAt, generatedBy: version.generatedBy, summary: version.summary },
    course: version.course,
    baseline: live ? { id: live.id, version: live.version } : null,
    changes,
    unchanged,
    sources: Array.isArray(report?.sourcesFetched) ? (report!.sourcesFetched as unknown[]).filter((s): s is string => typeof s === 'string') : [],
    review: { lastReviewedAt: config?.lastReviewedAt ?? null, nextReviewDueAt: config?.nextReviewDueAt ?? null, overdue: !!config?.nextReviewDueAt && config.nextReviewDueAt <= now },
  };
}

/** Proposals waiting for a decision (oldest first), and the courses whose review is due but have nothing waiting yet. */
export async function listPendingUpdates(now = new Date()): Promise<{ pending: PendingUpdate[]; due: Array<{ courseId: string; courseTitle: string; nextReviewDueAt: Date }> }> {
  const drafts = await prisma.courseKnowledgeVersion.findMany({
    where: { status: 'DRAFT' },
    orderBy: { createdAt: 'asc' },
    include: { course: { select: { id: true, title: true, agentConfig: { select: { nextReviewDueAt: true } } } } },
  });
  const pending = drafts.map((v) => {
    const diff = (v.diff ?? {}) as { added?: unknown[]; updated?: unknown[]; expired?: unknown[] };
    const dueAt = v.course.agentConfig?.nextReviewDueAt ?? null;
    return {
      versionId: v.id,
      version: v.version,
      courseId: v.course.id,
      courseTitle: v.course.title,
      createdAt: v.createdAt,
      generatedBy: v.generatedBy,
      counts: { added: diff.added?.length ?? 0, updated: diff.updated?.length ?? 0, expired: diff.expired?.length ?? 0 },
      overdue: !!dueAt && dueAt <= now,
    };
  });
  const waitingCourses = new Set(drafts.map((v) => v.courseId));
  const dueConfigs = await prisma.courseAgentConfig.findMany({
    where: { nextReviewDueAt: { lte: now }, autoUpdateEnabled: true },
    orderBy: { nextReviewDueAt: 'asc' },
    include: { course: { select: { title: true } } },
  });
  const due = dueConfigs.filter((c) => !waitingCourses.has(c.courseId)).map((c) => ({ courseId: c.courseId, courseTitle: c.course.title, nextReviewDueAt: c.nextReviewDueAt as Date }));
  return { pending, due };
}

export const editSchema = z
  .object({
    title: z.string().trim().min(2).max(200).optional(),
    summary: z.string().trim().min(10).max(1200).optional(),
    details: z.string().trim().max(2000).nullable().optional(),
  })
  .refine((p) => p.title !== undefined || p.summary !== undefined || p.details !== undefined, { message: 'Nothing to change.' });

/** Edits the text of ONE item of a DRAFT proposal. The agent's wording is kept the first time; the version row is locked so a publish cannot interleave. */
export async function editDraftItem(versionId: string, stableKey: string, patch: z.infer<typeof editSchema>, adminId: string): Promise<{ stableKey: string; payload: ItemText; proposed: ItemText }> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "course_knowledge_versions" WHERE "id" = ${versionId} FOR UPDATE`;
    const version = await tx.courseKnowledgeVersion.findUnique({ where: { id: versionId }, select: { status: true, courseId: true } });
    if (!version) throw new KnowledgeError('Version not found.', 404);
    if (version.status !== 'DRAFT') throw new KnowledgeError('Only a DRAFT proposal can be edited.', 409);
    const item = await tx.courseKnowledgeItem.findUnique({ where: { versionId_stableKey: { versionId, stableKey } } });
    if (!item) throw new KnowledgeError('Item not found.', 404);

    // Only an item that CHANGES the live course is reviewed (and shown in Before / After); an unchanged copy cannot be edited from here, otherwise the
    // edit would change the course without ever appearing in the review.
    const config = await tx.courseAgentConfig.findUnique({ where: { courseId: version.courseId }, select: { activeKnowledgeVersionId: true } });
    const base = config?.activeKnowledgeVersionId && config.activeKnowledgeVersionId !== versionId
      ? await tx.courseKnowledgeItem.findUnique({ where: { versionId_stableKey: { versionId: config.activeKnowledgeVersionId, stableKey } } })
      : null;
    if (base && sameContent(base, item)) throw new KnowledgeError('This item has no change to review.', 409);

    const current = asText(item.payload);
    const next: ItemText = { ...current };
    if (patch.title !== undefined) next.title = patch.title;
    if (patch.summary !== undefined) next.summary = patch.summary;
    if (patch.details !== undefined) {
      if (patch.details === null || patch.details === '') delete next.details;
      else next.details = patch.details;
    }
    const proposed = asText(item.proposedPayload ?? item.payload);
    // "Verified" means every figure was found in the source quote. A figure the admin typed that the agent's own text (and its quote) did not
    // contain is not verified by anything, so the item stops being marked as source-checked.
    const knownFigures = new Set(figuresIn(`${proposed.title} ${proposed.summary} ${proposed.details ?? ''} ${proposed.quote ?? ''}`));
    const newFigure = figuresIn(`${next.title} ${next.summary} ${next.details ?? ''}`).some((f) => !knownFigures.has(f));
    await tx.courseKnowledgeItem.update({
      where: { id: item.id },
      data: {
        payload: next as unknown as Prisma.InputJsonValue,
        proposedPayload: proposed as unknown as Prisma.InputJsonValue,
        editedAt: new Date(),
        editedById: adminId,
        ...(newFigure ? { verified: false, confidence: Math.min(item.confidence, 0.5) } : {}),
      },
    });
    return { stableKey, payload: next, proposed };
  });
}
