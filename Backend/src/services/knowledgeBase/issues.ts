/**
 * Knowledge base - the RAG hygiene queue ("პრობლემური მასალები" in /admin/aia/knowledge): problems found on documents, waiting
 * for an admin. Exports: ISSUE_TYPE_LABEL, LinkCheckResult, IssueFinding, recordLinkChecks, recordFinding, resolveExcept,
 * resolveOrphans, listIssues, trashIssues, ignoreIssue, IssueView.
 *
 * Who finds problems: knowledgeCurator/hygiene.ts (run by the freshness check: the admin button, the daily job, the cron route).
 * The agent only QUEUES (owner rule 2026-12-20); nothing here runs on its own except the bookkeeping. An admin then
 *   - moves the document to the trash (trashIssues -> lifecycle.trashDocument: status TRASH with the reason, its chunks and
 *     vectors deleted at once, the retrieval cache cleared), or
 *   - ignores the problem (ignoreIssue): it stays quiet until its fingerprint changes (another URL breaks, another duplicate).
 * Row model: prisma KnowledgeIssue, one per (sourceFilename, issueType). WATCH = a transient link failure seen once (hidden);
 * OPEN = shown; IGNORED; RESOLVED (the problem is gone, or the document was trashed).
 */
import type { KnowledgeIssue, KnowledgeIssueType, Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { KnowledgeLibraryError } from './errors';
import { trashDocument } from './lifecycle';

export const ISSUE_TYPE_LABEL: Record<KnowledgeIssueType, string> = { BROKEN_LINK: 'გატეხილი ბმული', OUTDATED: 'მოძველებული', DUPLICATE: 'დუბლიკატი' };

/** One link check of one document (official links by freshness.ts, other links by hygiene.ts). */
export interface LinkCheckResult {
  sourceFilename: string;
  url: string;
  ok: boolean;
  /** Georgian reason of a failure (hygieneRules.classifyLinkFailure). */
  reason?: string;
  status?: number | null;
  /** Queue it at once (404, redirect dead end) rather than at the second failure in a row. */
  definitive?: boolean;
}

interface StoredLink {
  url: string;
  reason: string;
  status: number | null;
  definitive: boolean;
  failures: number;
}

export interface IssueFinding {
  sourceFilename: string;
  issueType: Exclude<KnowledgeIssueType, 'BROKEN_LINK'>;
  reason: string;
  fingerprint: string;
  detail?: Prisma.InputJsonValue;
  title: string | null;
  folderId: string | null;
}

type Meta = { title: string | null; folderId: string | null };
const ACTIVE = ['WATCH', 'OPEN', 'IGNORED'] as const;
const storedLinks = (issue: KnowledgeIssue | null): StoredLink[] => {
  if (!issue || issue.status === 'RESOLVED') return [];
  const links = (issue.detail as { links?: unknown } | null)?.links;
  return Array.isArray(links) ? (links as StoredLink[]).filter((l) => l && typeof l.url === 'string') : [];
};

/**
 * Folds this run's link checks into each document's BROKEN_LINK issue: a passed URL leaves it, a failed one is added or counts one
 * more failure. The issue is OPEN when one of its links failed definitively or twice in a row, WATCH otherwise, RESOLVED when no
 * link is left; an IGNORED issue stays ignored while it is about the same URLs.
 */
export async function recordLinkChecks(checks: readonly LinkCheckResult[], meta: ReadonlyMap<string, Meta>, now: Date): Promise<void> {
  const byDoc = new Map<string, LinkCheckResult[]>();
  for (const check of checks) byDoc.set(check.sourceFilename, [...(byDoc.get(check.sourceFilename) ?? []), check]);
  for (const [sourceFilename, docChecks] of byDoc) {
    const key = { sourceFilename_issueType: { sourceFilename, issueType: 'BROKEN_LINK' as const } };
    const existing = await prisma.knowledgeIssue.findUnique({ where: key });
    const links = new Map(storedLinks(existing).map((link) => [link.url, link]));
    for (const check of docChecks) {
      if (check.ok) links.delete(check.url);
      else links.set(check.url, { url: check.url, reason: check.reason ?? 'ბმული ვერ შემოწმდა', status: check.status ?? null, definitive: !!check.definitive, failures: (links.get(check.url)?.failures ?? 0) + 1 });
    }
    const list = [...links.values()].sort((a, b) => a.url.localeCompare(b.url));
    if (list.length === 0) {
      if (existing && existing.status !== 'RESOLVED') await prisma.knowledgeIssue.update({ where: { id: existing.id }, data: { status: 'RESOLVED', resolvedAt: now, checkedAt: now } });
      continue;
    }
    const fingerprint = list.map((link) => link.url).join(' ');
    const visible = list.some((link) => link.definitive || link.failures >= 2);
    const keepIgnored = existing?.status === 'IGNORED' && existing.fingerprint === fingerprint;
    const live = !!existing && existing.status !== 'RESOLVED';
    const info = meta.get(sourceFilename) ?? { title: null, folderId: null };
    const data = {
      status: keepIgnored ? ('IGNORED' as const) : visible ? ('OPEN' as const) : ('WATCH' as const),
      reason: [...new Set(list.map((link) => link.reason))].join('; ').slice(0, 300),
      detail: { links: list } as unknown as Prisma.InputJsonValue,
      fingerprint,
      title: info.title,
      folderId: info.folderId,
      checkedAt: now,
    };
    if (!existing) await prisma.knowledgeIssue.create({ data: { sourceFilename, issueType: 'BROKEN_LINK', ...data, firstSeenAt: now } });
    else await prisma.knowledgeIssue.update({ where: { id: existing.id }, data: { ...data, occurrences: live ? existing.occurrences + 1 : 1, ...(live ? {} : { firstSeenAt: now, resolvedAt: null, resolvedById: null }) } });
  }
}

/** Queues (or refreshes) an OUTDATED / DUPLICATE finding; an ignored one with the same fingerprint stays ignored. */
export async function recordFinding(finding: IssueFinding, now: Date): Promise<void> {
  const key = { sourceFilename_issueType: { sourceFilename: finding.sourceFilename, issueType: finding.issueType } };
  const existing = await prisma.knowledgeIssue.findUnique({ where: key });
  const same = !!existing && existing.status !== 'RESOLVED' && existing.fingerprint === finding.fingerprint;
  const data = { reason: finding.reason.slice(0, 300), detail: finding.detail, fingerprint: finding.fingerprint, title: finding.title, folderId: finding.folderId, checkedAt: now };
  if (!existing) {
    await prisma.knowledgeIssue.create({ data: { sourceFilename: finding.sourceFilename, issueType: finding.issueType, status: 'OPEN', ...data, firstSeenAt: now } });
  } else if (same) {
    await prisma.knowledgeIssue.update({ where: { id: existing.id }, data: { ...data, occurrences: existing.occurrences + 1 } });
  } else {
    // new, or about something else now: open again, even if the old problem was ignored
    await prisma.knowledgeIssue.update({ where: { id: existing.id }, data: { ...data, status: 'OPEN', occurrences: 1, firstSeenAt: now, resolvedAt: null, resolvedById: null } });
  }
}

/** Resolves the issues of `issueType` on the documents in `scope` that this run did not find again. */
export async function resolveExcept(issueType: KnowledgeIssueType, scope: readonly string[], found: ReadonlySet<string>, now: Date): Promise<void> {
  const gone = scope.filter((name) => !found.has(name));
  for (let i = 0; i < gone.length; i += 1000) {
    await prisma.knowledgeIssue.updateMany({ where: { issueType, status: { in: [...ACTIVE] }, sourceFilename: { in: gone.slice(i, i + 1000) } }, data: { status: 'RESOLVED', resolvedAt: now } });
  }
}

/** Resolves the issues whose document is no longer in the library or already in the trash. */
export async function resolveOrphans(now: Date): Promise<number> {
  const open = await prisma.knowledgeIssue.findMany({ where: { status: { in: [...ACTIVE] } }, select: { sourceFilename: true }, distinct: ['sourceFilename'] });
  if (open.length === 0) return 0;
  const names = open.map((row) => row.sourceFilename);
  const live = new Set((await prisma.cdcKnowledgeDocument.findMany({ where: { sourceFilename: { in: names }, status: { not: 'ARCHIVED' } }, select: { sourceFilename: true }, distinct: ['sourceFilename'] })).map((row) => row.sourceFilename));
  const orphans = names.filter((name) => !live.has(name));
  if (orphans.length === 0) return 0;
  return (await prisma.knowledgeIssue.updateMany({ where: { sourceFilename: { in: orphans }, status: { in: [...ACTIVE] } }, data: { status: 'RESOLVED', resolvedAt: now } })).count;
}

export interface IssueView {
  id: string;
  sourceFilename: string;
  title: string;
  folderId: string | null;
  /** "Parent / Child" names of the document's folder (the reserved aia-tools / aia-links / aia-media included). */
  folderPath: string | null;
  issueType: KnowledgeIssueType;
  reason: string;
  /** The document's stage: VERIFIED = PUBLISHED, PENDING = DRAFT. */
  docStatus: 'PUBLISHED' | 'DRAFT';
  detail: unknown;
  checkedAt: Date;
  firstSeenAt: Date;
}

const MAX_LISTED = 500;

/** The OPEN problems of documents still in the library, broken links first, newest check first. */
export async function listIssues(): Promise<{ total: number; items: IssueView[] }> {
  const issues = await prisma.knowledgeIssue.findMany({ where: { status: 'OPEN' }, orderBy: [{ issueType: 'asc' }, { checkedAt: 'desc' }], take: MAX_LISTED });
  if (issues.length === 0) return { total: 0, items: [] };
  const docs = await prisma.cdcKnowledgeDocument.findMany({
    where: { sourceFilename: { in: [...new Set(issues.map((issue) => issue.sourceFilename))] }, chunkIndex: 0, status: { not: 'ARCHIVED' } },
    select: { sourceFilename: true, title: true, folderId: true, status: true },
  });
  const docOf = new Map(docs.map((doc) => [doc.sourceFilename, doc]));
  const folders = await prisma.knowledgeFolder.findMany({ select: { id: true, nameKa: true, parentId: true } });
  const folderOf = new Map(folders.map((folder) => [folder.id, folder]));
  const pathOf = (id: string | null): string | null => {
    const names: string[] = [];
    const seen = new Set<string>();
    for (let current = id ? folderOf.get(id) : undefined; current && !seen.has(current.id); current = current.parentId ? folderOf.get(current.parentId) : undefined) {
      seen.add(current.id); // a loop in the data never hangs the request
      names.unshift(current.nameKa);
    }
    return names.length ? names.join(' / ') : null;
  };
  const items: IssueView[] = [];
  for (const issue of issues) {
    const doc = docOf.get(issue.sourceFilename);
    if (!doc) continue; // trashed or deleted since: the next run resolves it
    items.push({
      id: issue.id,
      sourceFilename: issue.sourceFilename,
      title: doc.title?.trim() || issue.title?.trim() || issue.sourceFilename,
      folderId: doc.folderId,
      folderPath: pathOf(doc.folderId),
      issueType: issue.issueType,
      reason: issue.reason,
      docStatus: doc.status === 'PUBLISHED' ? 'PUBLISHED' : 'DRAFT',
      detail: issue.detail,
      checkedAt: issue.checkedAt,
      firstSeenAt: issue.firstSeenAt,
    });
  }
  return { total: items.length, items };
}

/**
 * Moves the documents of these OPEN issues to the trash (one admin action, several documents): each gets the issue's reason, loses
 * its chunks and vectors (lifecycle.trashDocument), and all its open issues are resolved. Returns what moved and what was skipped
 * (no such open issue, or the document is gone).
 */
export async function trashIssues(ids: readonly string[], adminId: string, now = new Date()): Promise<{ trashed: Array<{ sourceFilename: string; title: string | null }>; skipped: string[] }> {
  const issues = await prisma.knowledgeIssue.findMany({ where: { id: { in: [...ids] }, status: 'OPEN' } });
  const found = new Set(issues.map((issue) => issue.id));
  const skipped = ids.filter((id) => !found.has(id));
  const trashed: Array<{ sourceFilename: string; title: string | null }> = [];
  const done = new Set<string>();
  for (const issue of issues) {
    if (done.has(issue.sourceFilename)) continue; // two problems of one document: one move
    done.add(issue.sourceFilename);
    const reason = `პრობლემური მასალა (${ISSUE_TYPE_LABEL[issue.issueType]}): ${issue.reason}`;
    const moved = await trashDocument(issue.sourceFilename, reason, { now });
    if (moved > 0) trashed.push({ sourceFilename: issue.sourceFilename, title: issue.title });
    else skipped.push(issue.id);
    await prisma.knowledgeIssue.updateMany({ where: { sourceFilename: issue.sourceFilename, status: { in: [...ACTIVE] } }, data: { status: 'RESOLVED', resolvedAt: now, resolvedById: adminId } });
  }
  return { trashed, skipped };
}

/** The admin keeps the document: the problem is hidden until its fingerprint changes. 404 when there is no such open problem. */
export async function ignoreIssue(id: string, adminId: string, now = new Date()): Promise<void> {
  const { count } = await prisma.knowledgeIssue.updateMany({ where: { id, status: { in: ['OPEN', 'WATCH'] } }, data: { status: 'IGNORED', resolvedAt: now, resolvedById: adminId } });
  if (count === 0) throw new KnowledgeLibraryError('NOT_FOUND', 'No open problem with that id.', 404);
}
