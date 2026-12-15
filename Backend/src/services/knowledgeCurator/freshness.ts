/**
 * Knowledge curator - the freshness check ("check for updates" in the admin panel).
 * Exports: FRESHNESS_CYCLE_DAYS, MAX_CHECKS_PER_RUN, FRESHNESS_DEADLINE_MS, FreshnessResult, checkFreshness.
 *
 * Every document that carries a link (sourceUrl / officialInstallUrl) is re-verified through the same door as a new
 * link (linkValidator.ts: https, official host, SSRF-safe, 2xx). A cycle is FRESHNESS_CYCLE_DAYS (7): documents last
 * checked longer ago than that, or never, are due; `force` checks everything that has a link. At most MAX_CHECKS_PER_RUN
 * documents per call, one after another, so one click never turns into an unbounded crawl. A passed check sets
 * verifiedAt and freshnessCheckedAt to the same instant; a failed one moves only freshnessCheckedAt, which is exactly
 * what "broken" means (checked after the last success): the admin sees a red badge, Aia stops using an install link
 * that is broken (knowledgeIndex.ts), and a broken curator draft cannot be published until it is fixed. Nothing is
 * deleted automatically. Unless KNOWLEDGE_AGENT_AUTONOMY=false, an entry the AGENT made whose links fail a second check in a
 * row (it was already broken before this one) is moved to the trash (ARCHIVED, restorable); an admin's entries never are.
 */
import { prisma } from '../../lib/prisma';
import { clearKnowledgeIndex } from '../knowledgeBase/knowledgeIndex';
import { isAgentAutonomyOn } from '../knowledgeBase/lifecycle';
import { LinkValidator, validateOfficialLink } from './linkValidator';

export const FRESHNESS_CYCLE_DAYS = 7;
export const MAX_CHECKS_PER_RUN = 40;

export interface FreshnessResult {
  checked: number;
  ok: number;
  broken: Array<{ sourceFilename: string; url: string; reason: string }>;
  /** Agent entries moved to the trash by this run (two failed checks in a row; not with KNOWLEDGE_AGENT_AUTONOMY=false). */
  trashed: string[];
  /** Documents with a link that were not due and not forced. */
  notDue: number;
}

export const FRESHNESS_DEADLINE_MS = 100_000;

export async function checkFreshness(options: { force?: boolean; limit?: number } = {}, deps: { validateLink?: LinkValidator; now?: () => Date; deadlineMs?: number } = {}): Promise<FreshnessResult> {
  const deadline = Date.now() + (deps.deadlineMs ?? FRESHNESS_DEADLINE_MS);
  const validateLink = deps.validateLink ?? ((url: string) => validateOfficialLink(url));
  const now = deps.now ?? (() => new Date());
  const limit = Math.max(1, Math.min(options.limit ?? MAX_CHECKS_PER_RUN, MAX_CHECKS_PER_RUN));
  const dueBefore = new Date(now().getTime() - FRESHNESS_CYCLE_DAYS * 24 * 60 * 60 * 1000);

  const rows = await prisma.cdcKnowledgeDocument.findMany({
    where: { status: { not: 'ARCHIVED' }, OR: [{ sourceUrl: { not: null } }, { officialInstallUrl: { not: null } }] },
    select: { sourceFilename: true, sourceUrl: true, officialInstallUrl: true, freshnessCheckedAt: true, verifiedAt: true, createdBy: true },
    distinct: ['sourceFilename'],
    orderBy: [{ freshnessCheckedAt: { sort: 'asc', nulls: 'first' } }, { sourceFilename: 'asc' }],
  });
  const due = rows.filter((row) => options.force || !row.freshnessCheckedAt || row.freshnessCheckedAt < dueBefore);
  const result: FreshnessResult = { checked: 0, ok: 0, broken: [], trashed: [], notDue: rows.length - due.length };

  for (const row of due.slice(0, limit)) {
    if (Date.now() > deadline) break; // the browser gives up on a long request; what is left is checked by the next click (oldest first)
    const urls = [...new Set([row.sourceUrl, row.officialInstallUrl].filter((url): url is string => !!url))];
    let allOk = true;
    for (const url of urls) {
      const check = await validateLink(url);
      if (!check.ok) {
        allOk = false;
        result.broken.push({ sourceFilename: row.sourceFilename, url, reason: check.reason ?? 'unknown' });
      }
    }
    const at = now();
    const brokenBefore = !!row.freshnessCheckedAt && (!row.verifiedAt || row.freshnessCheckedAt > row.verifiedAt);
    const trash = !allOk && brokenBefore && row.createdBy === 'CURATOR_AGENT' && isAgentAutonomyOn();
    if (trash) result.trashed.push(row.sourceFilename);
    // Only if the links are still the ones that were checked: an admin may have replaced one while this (slow) run was on another URL.
    await prisma.cdcKnowledgeDocument.updateMany({
      where: { sourceFilename: row.sourceFilename, sourceUrl: row.sourceUrl, officialInstallUrl: row.officialInstallUrl },
      data: allOk ? { verifiedAt: at, freshnessCheckedAt: at } : { freshnessCheckedAt: at, ...(trash ? { status: 'ARCHIVED' as const } : {}) },
    });
    result.checked++;
    if (allOk) result.ok++;
  }
  if (result.checked > 0) clearKnowledgeIndex();
  return result;
}
