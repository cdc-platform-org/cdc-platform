/**
 * Aia knowledge - the list of "resources to add" for the admin panel.
 * Exports: GapReport, GapView, recordKnowledgeGap, listKnowledgeGaps, setKnowledgeGapStatus.
 *
 * Every time a NEW course would be built on a topic the knowledge base does not cover, the topic is
 * recorded here (aia_knowledge_gaps, one row per topic: how often it was asked, which modules Aia
 * planned, when it was last asked). The admin sees the OPEN rows next to the upload form of the
 * knowledge base (routes/admin/adminKnowledge.ts -> GET /gaps), uploads the missing material and marks
 * the row "added"; the list also shows whether the base covers the topic NOW, so an admin can see that
 * an upload helped. A row marked "added" that is refused again opens itself again. No user is stored,
 * and e-mail addresses / phone numbers a guest may have typed into the goal are scrubbed before saving.
 * The list is capped (MAX_OPEN_GAPS open topics): past that, known topics keep counting but no new row
 * is created, so the table cannot be flooded with made-up topics.
 */
import { KnowledgeGapStatus } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { findTopicCoverage, scrubPersonalData, topicKey } from './topicSearch';
import { requireKnowledge } from './switch';

/** Open topics kept at most; more than an admin could ever work through. */
export const MAX_OPEN_GAPS = 500;

export interface GapReport {
  topic: string;
  language: string;
  moduleTitles: string[];
  /** The student was really refused (blocking is on), not only logged. */
  blocked: boolean;
  /** Matching passages the check found. */
  passages: number;
  /** A new request (true) or a follow-up on a course the student already has saved (false: seen again, not counted again). */
  countRequest: boolean;
}

export interface GapView {
  id: string;
  topic: string;
  language: string;
  moduleHints: string[];
  requestCount: number;
  blockedCount: number;
  matchedPassages: number;
  status: KnowledgeGapStatus;
  firstSeenAt: Date;
  lastSeenAt: Date;
  resolvedAt: Date | null;
  note: string | null;
  /** The base covers this topic right now (checked live; only for OPEN rows). */
  coveredNow: boolean;
  passagesNow: number;
}

const clip = (text: string, max: number) => text.replace(/\s+/g, ' ').trim().slice(0, max);

// A topic marked "added" is reopened by a new refusal only after this long: an admin uploads, marks it "added" within
// seconds, and another server instance may still hold the passages from before the upload for up to a minute.
const REOPEN_AFTER_MS = 60_000;

/** Records the topic; false when it could not be (no usable key, or the list is full and the topic is new). */
export async function recordKnowledgeGap(report: GapReport): Promise<boolean> {
  // What a guest typed ends up in the goal and the module titles: keep e-mail addresses and phone numbers out of the table.
  const topic = scrubPersonalData(report.topic, 160);
  const key = topicKey(topic);
  if (!key) return false;
  const moduleHints = report.moduleTitles.map((title) => scrubPersonalData(title, 90)).filter(Boolean).slice(0, 8);
  const blockedStep = report.blocked ? 1 : 0;
  const countStep = report.countRequest ? 1 : 0;

  const known = await prisma.aiaKnowledgeGap.findUnique({ where: { topicKey: key }, select: { id: true } });
  if (!known && (await prisma.aiaKnowledgeGap.count({ where: { status: 'OPEN' } })) >= MAX_OPEN_GAPS) {
    console.warn(`[aiaKnowledge] ${MAX_OPEN_GAPS} open topics already, not adding a new one`);
    return false;
  }
  await prisma.aiaKnowledgeGap.upsert({
    where: { topicKey: key },
    create: { topicKey: key, topic, language: report.language, moduleHints, blockedCount: blockedStep, matchedPassages: report.passages },
    update: {
      requestCount: { increment: countStep },
      blockedCount: { increment: blockedStep },
      lastSeenAt: new Date(),
      language: report.language,
      moduleHints,
      matchedPassages: report.passages,
    },
  });
  // A topic closed as "added" that is refused again was not covered after all: back on the list.
  await prisma.aiaKnowledgeGap.updateMany({
    where: { topicKey: key, status: 'ADDED', OR: [{ resolvedAt: null }, { resolvedAt: { lt: new Date(Date.now() - REOPEN_AFTER_MS) } }] },
    data: { status: 'OPEN', resolvedAt: null, resolvedById: null },
  });
  return true;
}

export async function listKnowledgeGaps(
  status: KnowledgeGapStatus | 'ALL',
  limit = 200
): Promise<{ items: GapView[]; openCount: number; blocking: boolean }> {
  const [rows, openCount] = await Promise.all([
    prisma.aiaKnowledgeGap.findMany({
      where: status === 'ALL' ? {} : { status },
      // The enum is declared OPEN, ADDED, DISMISSED, so "asc" puts the open ones first.
      orderBy: [{ status: 'asc' }, { requestCount: 'desc' }, { lastSeenAt: 'desc' }],
      take: limit,
    }),
    prisma.aiaKnowledgeGap.count({ where: { status: 'OPEN' } }),
  ]);
  const items = await Promise.all(
    rows.map(async (row): Promise<GapView> => {
      const live = row.status === 'OPEN' ? await findTopicCoverage(row.topic) : null;
      return {
        id: row.id,
        topic: row.topic,
        language: row.language,
        moduleHints: Array.isArray(row.moduleHints) ? row.moduleHints.filter((hint): hint is string => typeof hint === 'string') : [],
        requestCount: row.requestCount,
        blockedCount: row.blockedCount,
        matchedPassages: row.matchedPassages,
        status: row.status,
        firstSeenAt: row.firstSeenAt,
        lastSeenAt: row.lastSeenAt,
        resolvedAt: row.resolvedAt,
        note: row.note,
        coveredNow: live ? live.covered : false,
        passagesNow: live ? live.passages : 0,
      };
    })
  );
  return { items, openCount, blocking: requireKnowledge() };
}

/** Moves a row to another status; null when the row does not exist. */
export async function setKnowledgeGapStatus(id: string, status: KnowledgeGapStatus, adminId: string, note?: string): Promise<{ id: string; topic: string; status: KnowledgeGapStatus } | null> {
  const existing = await prisma.aiaKnowledgeGap.findUnique({ where: { id }, select: { id: true } });
  if (!existing) return null;
  const open = status === 'OPEN';
  return prisma.aiaKnowledgeGap.update({
    where: { id },
    data: { status, resolvedAt: open ? null : new Date(), resolvedById: open ? null : adminId, ...(note !== undefined ? { note: clip(note, 300) || null } : {}) },
    select: { id: true, topic: true, status: true },
  });
}
