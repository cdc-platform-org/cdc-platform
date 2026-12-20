/**
 * RAG hygiene agent - finds the problem materials of the knowledge base and QUEUES them; it never moves or deletes anything
 * (owner rule 2026-12-20). Exports: HYGIENE_LINK_CHECKS_PER_RUN, HYGIENE_CYCLE_DAYS, HygieneOptions, HygieneDeps, HygieneSummary,
 * runHygiene.
 *
 * Runs at the end of every freshness check (freshness.ts: the admin's "შეამოწმე განახლებები", the daily 04:37 job, POST
 * /api/cron/knowledge-freshness), over every non-trashed document, Aia's hub entries (aia-tools / aia-links / aia-media) included:
 *  1. Broken links. freshness.ts checks the links on the official allow-list; this file checks the other https links (an admin's
 *     link, a hub link) with a status-only request through the same SSRF-safe door (curatorFetch anyPublicHost: public address on
 *     every hop, nothing read), at most HYGIENE_LINK_CHECKS_PER_RUN documents per run, each every HYGIENE_CYCLE_DAYS days. Site
 *     paths and third-party video pages are not checked. 404/410 and redirect dead ends are queued at once, 5xx / timeouts at the
 *     second failure in a row (hygieneRules.classifyLinkFailure).
 *  2. Outdated. Not confirmed (reviewedAt, else createdAt) for OUTDATED_AFTER_DAYS (180) days - or for the folder's stalenessDays
 *     when it sets one - or the newest year the text mentions is OLD_YEAR_GAP years old (not for a text confirmed in the last
 *     RECENT_REVIEW_DAYS). Hub entries do not age.
 *  3. Duplicates. The same source URL, the same text (contentHash) or a very similar title, between documents that are not versions
 *     of one another (same canonicalKey). The weaker one is queued (PENDING before VERIFIED, then the newer one).
 * Results live in knowledge_issues (knowledgeBase/issues.ts); a problem that is gone is resolved. Pure rules: hygieneRules.ts.
 * Deterministic, no model call: costs nothing but the HTTP checks.
 */
import { prisma } from '../../lib/prisma';
import { LinkCheckResult, recordFinding, recordLinkChecks, resolveExcept, resolveOrphans } from '../knowledgeBase/issues';
import { isSitePath, isThirdPartyVideoUrl } from '../knowledgeBase/mediaPolicy';
import { CuratorFetchError, fetchPublicPage } from './curatorFetch';
import { DuplicateMatch, ISSUE_REASON, OLD_YEAR_GAP, OUTDATED_AFTER_DAYS, RECENT_REVIEW_DAYS, classifyLinkFailure, isSimilarTitle, newestYearIn, titleKey } from './hygieneRules';
import { LinkCheck } from './linkValidator';
import { isOfficialUrl } from './sourceRegistry';
import { normalizeSourceUrl } from './urlGuard';

export const HYGIENE_LINK_CHECKS_PER_RUN = 20;
export const HYGIENE_CYCLE_DAYS = 7;
const LINK_TIMEOUT_MS = 8_000;
const MAX_SCAN_DOCS = 5_000;
const CONTENT_BATCH = 200;
const MAX_TITLE_PAIRS_DOCS = 2_500;
const HUB_PREFIX = 'aia-hub/';
const DAY_MS = 24 * 60 * 60 * 1000;

export interface HygieneOptions {
  /** Only this folder's documents (tests on the shared database); default: the whole library. */
  folderId?: string;
  /** Check every non-official link now, not only the due ones (still at most HYGIENE_LINK_CHECKS_PER_RUN). */
  force?: boolean;
  /** The official-link checks freshness.ts just made (passed and failed). */
  officialChecks?: readonly LinkCheckResult[];
  /** Date.now() after which no more links are checked (the admin's request must finish). */
  deadline?: number;
}

export interface HygieneDeps {
  /** "Is this non-official link alive?" (default: a status-only, any-public-host fetch). */
  checkLink?: (url: string) => Promise<LinkCheck>;
  now?: () => Date;
}

export interface HygieneSummary {
  /** Problems waiting for an admin after this run. */
  open: number;
  externalChecked: number;
  brokenLinks: number;
  outdated: number;
  duplicates: number;
}

type Doc = {
  sourceFilename: string;
  title: string | null;
  folderId: string | null;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  createdAt: Date;
  reviewedAt: Date | null;
  sourceUrl: string | null;
  officialInstallUrl: string | null;
  canonicalKey: string | null;
  contentHash: string | null;
  linkHealthCheckedAt: Date | null;
  folder: { stalenessDays: number | null } | null;
};

/** The production checker: status only, any public host, a short timeout; never throws. */
async function defaultCheckLink(url: string): Promise<LinkCheck> {
  const checkedAt = new Date();
  try {
    const page = await fetchPublicPage(url, { mode: 'status', anyPublicHost: true, timeoutMs: LINK_TIMEOUT_MS });
    return { ok: true, finalUrl: page?.finalUrl ?? url, status: page?.status ?? 200, reason: null, checkedAt };
  } catch (err) {
    if (err instanceof CuratorFetchError) return { ok: false, finalUrl: null, status: err.status, reason: `${err.code}: ${err.message}`, checkedAt };
    return { ok: false, finalUrl: null, status: null, reason: 'NETWORK: unexpected error', checkedAt };
  }
}

/** The https links of a document that freshness.ts does not check: not official, not a site path, not a video platform. */
const externalLinks = (doc: Doc): string[] =>
  [...new Set([doc.sourceUrl, doc.officialInstallUrl].filter((url): url is string => !!url && /^https:\/\//i.test(url.trim()) && !isSitePath(url) && !isOfficialUrl(url) && !isThirdPartyVideoUrl(url)))];

// PUBLISHED before DRAFT, then the older one: the keeper of a duplicate pair is the one that ranks first.
const rank = (a: Doc, b: Doc) => (a.status === b.status ? a.createdAt.getTime() - b.createdAt.getTime() : a.status === 'PUBLISHED' ? -1 : 1);
const sameDocument = (a: Doc, b: Doc) => !!a.canonicalKey && a.canonicalKey === b.canonicalKey;
const titleOf = (doc: Doc) => doc.title?.trim() || doc.sourceFilename;

export async function runHygiene(options: HygieneOptions = {}, deps: HygieneDeps = {}): Promise<HygieneSummary> {
  const now = (deps.now ?? (() => new Date()))();
  const checkLink = deps.checkLink ?? defaultCheckLink;
  const docs: Doc[] = await prisma.cdcKnowledgeDocument.findMany({
    where: { chunkIndex: 0, status: { not: 'ARCHIVED' }, ...(options.folderId ? { folderId: options.folderId } : {}) },
    select: {
      sourceFilename: true, title: true, folderId: true, status: true, createdAt: true, reviewedAt: true, sourceUrl: true, officialInstallUrl: true,
      canonicalKey: true, contentHash: true, linkHealthCheckedAt: true, folder: { select: { stalenessDays: true } },
    },
    orderBy: { createdAt: 'asc' },
    take: MAX_SCAN_DOCS,
  });
  const meta = new Map(docs.map((doc) => [doc.sourceFilename, { title: doc.title, folderId: doc.folderId }]));
  const scope = docs.map((doc) => doc.sourceFilename);
  const summary: HygieneSummary = { open: 0, externalChecked: 0, brokenLinks: 0, outdated: 0, duplicates: 0 };

  // 1. Links: freshness's official checks + this run's non-official ones, folded into the BROKEN_LINK issues.
  const checks: LinkCheckResult[] = [...(options.officialChecks ?? [])];
  const dueBefore = now.getTime() - HYGIENE_CYCLE_DAYS * DAY_MS;
  const due = docs
    .filter((doc) => externalLinks(doc).length > 0 && (options.force || !doc.linkHealthCheckedAt || doc.linkHealthCheckedAt.getTime() < dueBefore))
    .sort((a, b) => (a.linkHealthCheckedAt?.getTime() ?? 0) - (b.linkHealthCheckedAt?.getTime() ?? 0))
    .slice(0, HYGIENE_LINK_CHECKS_PER_RUN);
  for (const doc of due) {
    if (options.deadline && Date.now() > options.deadline) break; // the rest waits for the next run, oldest first
    for (const url of externalLinks(doc)) {
      const check = await checkLink(url);
      const verdict = check.ok ? null : classifyLinkFailure(check.status, check.reason);
      // "alive but refuses robots" is not a broken link
      checks.push(!verdict || verdict.severity === 'none' ? { sourceFilename: doc.sourceFilename, url, ok: true } : { sourceFilename: doc.sourceFilename, url, ok: false, reason: verdict.reason, status: check.status, definitive: verdict.severity === 'definitive' });
    }
    await prisma.cdcKnowledgeDocument.updateMany({ where: { sourceFilename: doc.sourceFilename }, data: { linkHealthCheckedAt: now } });
    summary.externalChecked++;
  }
  await recordLinkChecks(checks, meta, now);

  // 2. Outdated: age (folder period or 180 days), and the newest year the text mentions.
  const currentYear = now.getUTCFullYear();
  const aged = docs.filter((doc) => !doc.sourceFilename.startsWith(HUB_PREFIX));
  const yearOf = new Map<string, number>();
  const recent = now.getTime() - RECENT_REVIEW_DAYS * DAY_MS;
  const yearCandidates = aged.filter((doc) => !doc.reviewedAt || doc.reviewedAt.getTime() < recent).map((doc) => doc.sourceFilename);
  for (let i = 0; i < yearCandidates.length; i += CONTENT_BATCH) {
    const rows = await prisma.cdcKnowledgeDocument.findMany({ where: { sourceFilename: { in: yearCandidates.slice(i, i + CONTENT_BATCH) }, status: { not: 'ARCHIVED' } }, select: { sourceFilename: true, content: true } });
    for (const row of rows) {
      const year = newestYearIn(row.content, currentYear);
      if (year !== null && year > (yearOf.get(row.sourceFilename) ?? 0)) yearOf.set(row.sourceFilename, year);
    }
  }
  const outdated = new Set<string>();
  for (const doc of aged) {
    const base = doc.reviewedAt ?? doc.createdAt;
    const limit = doc.folder?.stalenessDays && doc.folder.stalenessDays > 0 ? doc.folder.stalenessDays : OUTDATED_AFTER_DAYS;
    const days = Math.floor((now.getTime() - base.getTime()) / DAY_MS);
    const year = yearOf.get(doc.sourceFilename) ?? null;
    const reasons = [...(days > limit ? [ISSUE_REASON.outdatedAge(days, limit)] : []), ...(year !== null && year <= currentYear - OLD_YEAR_GAP ? [ISSUE_REASON.outdatedYear(year)] : [])];
    if (reasons.length === 0) continue;
    outdated.add(doc.sourceFilename);
    await recordFinding({ sourceFilename: doc.sourceFilename, issueType: 'OUTDATED', reason: reasons.join('; '), fingerprint: `${base.toISOString()}|${year ?? ''}`, detail: { days, limit, newestYear: year }, title: doc.title, folderId: doc.folderId }, now);
  }
  await resolveExcept('OUTDATED', scope, outdated, now);

  // 3. Duplicates: same URL, then same text, then a similar title. Each document is queued once, against the keeper of its group.
  const duplicateOf = new Map<string, { keeper: Doc; match: DuplicateMatch }>();
  const flag = (doc: Doc, keeper: Doc, match: DuplicateMatch) => {
    if (doc === keeper || sameDocument(doc, keeper) || duplicateOf.has(doc.sourceFilename) || duplicateOf.has(keeper.sourceFilename)) return;
    duplicateOf.set(doc.sourceFilename, { keeper, match });
  };
  const groupBy = (keyOf: (doc: Doc) => string | null, match: DuplicateMatch) => {
    const groups = new Map<string, Doc[]>();
    for (const doc of docs) {
      const key = keyOf(doc);
      if (key) groups.set(key, [...(groups.get(key) ?? []), doc]);
    }
    for (const members of groups.values()) {
      if (members.length < 2) continue;
      const [keeper, ...rest] = [...members].sort(rank);
      for (const doc of rest) flag(doc, keeper, match);
    }
  };
  groupBy((doc) => (doc.sourceUrl?.trim() ? normalizeSourceUrl(doc.sourceUrl.trim()) : null), 'url');
  groupBy((doc) => doc.contentHash, 'content');
  const titled = docs.filter((doc) => doc.title?.trim()).map((doc) => ({ doc, key: titleKey(doc.title!) }));
  const exactTitle = new Map(titled.map(({ doc, key }) => [doc.sourceFilename, key.norm.length >= 4 ? key.norm : null]));
  groupBy((doc) => exactTitle.get(doc.sourceFilename) ?? null, 'title');
  // Near-identical titles need every pair: bounded, so a very large library still finishes (exact titles are grouped above).
  if (titled.length <= MAX_TITLE_PAIRS_DOCS) {
    for (let i = 0; i < titled.length; i++) {
      for (let j = i + 1; j < titled.length; j++) {
        if (!isSimilarTitle(titled[i].key, titled[j].key)) continue;
        const [keeper, other] = [titled[i].doc, titled[j].doc].sort(rank);
        flag(other, keeper, 'title');
      }
    }
  }
  const byName = new Map(docs.map((doc) => [doc.sourceFilename, doc]));
  for (const [sourceFilename, { keeper, match }] of duplicateOf) {
    const doc = byName.get(sourceFilename)!;
    await recordFinding({ sourceFilename, issueType: 'DUPLICATE', reason: ISSUE_REASON.duplicate(titleOf(keeper), match), fingerprint: `${keeper.sourceFilename}|${match}`, detail: { duplicateOf: keeper.sourceFilename, duplicateTitle: titleOf(keeper), match }, title: doc.title, folderId: doc.folderId }, now);
  }
  await resolveExcept('DUPLICATE', scope, new Set(duplicateOf.keys()), now);

  if (!options.folderId) await resolveOrphans(now);

  const counts = await prisma.knowledgeIssue.groupBy({ by: ['issueType'], where: { status: 'OPEN' }, _count: { _all: true } });
  for (const row of counts) {
    if (row.issueType === 'BROKEN_LINK') summary.brokenLinks = row._count._all;
    if (row.issueType === 'OUTDATED') summary.outdated = row._count._all;
    if (row.issueType === 'DUPLICATE') summary.duplicates = row._count._all;
    summary.open += row._count._all;
  }
  return summary;
}
