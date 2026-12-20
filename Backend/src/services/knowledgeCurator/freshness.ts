/**
 * Knowledge curator - the freshness check ("check for updates" in the admin panel, and once a day on its own).
 * Exports: FRESHNESS_CYCLE_DAYS, MAX_CHECKS_PER_RUN, MAX_REDISTILLS_PER_RUN, FRESHNESS_DEADLINE_MS,
 *          FreshnessResult, FreshnessOptions, FreshnessDeps, checkFreshness.
 *
 * 1. Links. Every document that carries a link (sourceUrl / officialInstallUrl) is re-verified through the same door as a new link
 *    (linkValidator.ts / curatorFetch.ts: https, allow-listed official host on every hop, SSRF-safe address, time and size limits). A
 *    cycle is FRESHNESS_CYCLE_DAYS (7): documents last checked longer ago than that, or never, are due; `force` checks everything that
 *    has a link. At most MAX_CHECKS_PER_RUN documents per call, one after another. A passed check sets verifiedAt and
 *    freshnessCheckedAt (= "lastCheckedAt") to the same instant; a failed one moves only freshnessCheckedAt ("broken"). A link outside
 *    the allow-list (e.g. the admin-only origin of a distilled video transcript) is never fetched and not checked.
 * 2. Dead links. Every result (passed or failed) goes to the RAG hygiene queue (hygiene.ts -> knowledge_issues): a 404 / 410 or a
 *    redirect dead end is queued at once, a server error or timeout at the second failure in a row. Nothing is trashed here any
 *    more (owner rule 2026-12-20: the agent only queues, an admin moves to the trash). lastCheckStatus still keeps the source page's
 *    last answer. Documents with no allow-listed link are not in this queue; hygiene.ts checks their other https links.
 * 3. Changed sources. For a derived document whose source is plain text / Markdown (llms.txt, *.md, *.txt) the page text itself is
 *    read and fingerprinted (a source too large or of an odd type for text mode is only checked for being alive). When it differs
 *    from originContentHash, the note is distilled again (`redistill`, at most MAX_REDISTILLS_PER_RUN per run, PENDING) and written
 *    as the newest version of its key (knowledgeBase/versioning.ts): the old version moves to the trash as "ჩანაცვლდა განახლებული
 *    ვერსიით" - at once if it was only PENDING, when the new one is verified if it was VERIFIED. A source text that already has a
 *    version (waiting, verified, or rejected into the trash by an admin) is not distilled again. A document with no fingerprint yet
 *    only records it (the first check is the baseline).
 * 4. Hygiene. Then hygiene.ts runs: non-official links, outdated material (180 days, or the folder's stalenessDays, or an old
 *    newest year in the text) and duplicates are QUEUED as "პრობლემური მასალები" for an admin; the summary is `issues`.
 * 5. Policy. Aia's hub entries that break the media rule (knowledgeBase/mediaPolicy.ts) go to the trash on every whole-library run.
 * Step 3 (new versions) is the agent's remaining autonomy: off with KNOWLEDGE_AGENT_AUTONOMY=false. Nothing is ever deleted here -
 * the trash is restorable, and only an admin empties it (knowledgeBase/lifecycle.ts).
 * Runs: the admin's "შეამოწმე განახლებები" (routes/admin/adminKnowledgeLibrary.ts), daily at 04:37 (server.ts) and
 * POST /api/cron/knowledge-freshness for an external scheduler.
 */
import { prisma } from '../../lib/prisma';
import { isAzureOpenAiConfigured } from '../ai/azureOpenAiService';
import { TRASH_REASON, contentHashOf, isTextSourceUrl } from '../knowledgeBase/canonical';
import { KnowledgeLibraryError } from '../knowledgeBase/errors';
import { trashDisallowedHubEntries } from '../knowledgeBase/hubEntries';
import { clearKnowledgeIndex } from '../knowledgeBase/knowledgeIndex';
import type { LinkCheckResult } from '../knowledgeBase/issues';
import { isAgentAutonomyOn } from '../knowledgeBase/lifecycle';
import { writeVersionedDocument } from '../knowledgeBase/versioning';
import { CuratorFetchError, FetchedPage, fetchPublicPage } from './curatorFetch';
import { distillSource } from './distill';
import { HygieneSummary, runHygiene } from './hygiene';
import { classifyLinkFailure } from './hygieneRules';
import { loadFolderIndex } from './ingestTargets';
import { LinkCheck, LinkValidator, validateOfficialLink } from './linkValidator';
import { isOfficialUrl } from './sourceRegistry';

export const FRESHNESS_CYCLE_DAYS = 7;
export const MAX_CHECKS_PER_RUN = 40;
export const MAX_REDISTILLS_PER_RUN = 3;
export const FRESHNESS_DEADLINE_MS = 100_000;
/** Text-mode refusals that do not mean the page is gone (the same page may pass a plain link check). */
const TEXT_MODE_ONLY = new Set(['TOO_LARGE', 'BAD_CONTENT_TYPE']);
const DAY_MS = 24 * 60 * 60 * 1000;

export interface FreshnessResult {
  checked: number;
  ok: number;
  broken: Array<{ sourceFilename: string; url: string; reason: string; status: number | null }>;
  /** Documents moved to the trash by this run, with the reason. */
  trashed: string[];
  trashedDetails: Array<{ sourceFilename: string; reason: string }>;
  /** New versions written because the source text changed. */
  updated: Array<{ sourceFilename: string; version: number; stage: 'VERIFIED' | 'PENDING' }>;
  /** Changed sources that were not distilled again in this run (limit reached, or no model). */
  changedNotUpdated: string[];
  /** Documents with a link that were not due and not forced. */
  notDue: number;
  /** The RAG hygiene queue after this run (hygiene.ts); null when the hygiene step failed (the link results above still count). */
  issues: HygieneSummary | null;
}

export interface FreshnessOptions {
  /** Check every document with a link now, not only the due ones. */
  force?: boolean;
  limit?: number;
  /** Only this folder's documents (links and staleness); default: the whole library. */
  folderId?: string;
}

export interface FreshnessDeps {
  validateLink?: LinkValidator;
  /** Reads a plain-text / Markdown source (default: curatorFetch in text mode). */
  fetchText?: (url: string) => Promise<FetchedPage>;
  /** Writes the note again from the new source text; null = it could not (the change is reported, the old version stays). */
  redistill?: (doc: { title: string; folderSlug: string | null; sourceUrl: string }, sourceText: string) => Promise<{ title: string; content: string } | null>;
  now?: () => Date;
  deadlineMs?: number;
  /** The hygiene step's checker of non-official links (hygiene.ts; default: a status-only public fetch). */
  checkExternalLink?: LinkValidator;
}

type Row = {
  sourceFilename: string;
  sourceUrl: string | null;
  officialInstallUrl: string | null;
  freshnessCheckedAt: Date | null;
  verifiedAt: Date | null;
  createdBy: 'ADMIN' | 'CURATOR_AGENT';
  canonicalKey: string | null;
  originContentHash: string | null;
  lastCheckStatus: number | null;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  title: string | null;
  folderId: string | null;
  visibility: 'PUBLIC' | 'INTERNAL' | 'AI_ONLY';
  resourceType: 'OFFICIAL_INSTALL' | 'OFFICIAL_DOCS' | 'TUTORIAL' | 'AI_TOOL' | 'MANUAL_UPLOAD';
  toolKey: string | null;
  sourceDomain: string | null;
  folder: { slug: string } | null;
};

const statusOf = (err: unknown): number | null => (err instanceof CuratorFetchError ? err.status : null);

/** The production re-distiller: the changed source becomes a new Georgian note (distill.ts, Azure OpenAI only). */
async function defaultRedistill(doc: { title: string }, sourceText: string): Promise<{ title: string; content: string } | null> {
  const folders = await loadFolderIndex();
  const out = await distillSource({ name: doc.title, kind: 'docs', sourceText, folderSlugs: folders.slugs });
  return out.note ? { title: out.note.title, content: out.content } : null;
}

let running = false;

/** 409 BUSY while a run is going on this instance: asked by the route BEFORE it books a run from the daily budget. */
export function assertFreshnessIdle(): void {
  if (running) throw new KnowledgeLibraryError('BUSY', 'An update check is already running.', 409);
}

/** One run at a time per instance (the admin button and the daily job); a second call gets 409 BUSY. */
export async function checkFreshness(options: FreshnessOptions = {}, deps: FreshnessDeps = {}): Promise<FreshnessResult> {
  assertFreshnessIdle();
  running = true;
  try {
    return await runFreshness(options, deps);
  } finally {
    running = false;
  }
}

async function runFreshness(options: FreshnessOptions, deps: FreshnessDeps): Promise<FreshnessResult> {
  const deadline = Date.now() + (deps.deadlineMs ?? FRESHNESS_DEADLINE_MS);
  const validateLink = deps.validateLink ?? ((url: string) => validateOfficialLink(url));
  const fetchText = deps.fetchText ?? ((url: string) => fetchPublicPage(url, { mode: 'text' }));
  const now = deps.now ?? (() => new Date());
  const redistill = 'redistill' in deps ? deps.redistill : isAzureOpenAiConfigured() ? defaultRedistill : undefined;
  const limit = Math.max(1, Math.min(options.limit ?? MAX_CHECKS_PER_RUN, MAX_CHECKS_PER_RUN));
  const dueBefore = new Date(now().getTime() - FRESHNESS_CYCLE_DAYS * DAY_MS);
  const autonomy = isAgentAutonomyOn();

  const rows: Row[] = await prisma.cdcKnowledgeDocument.findMany({
    where: { status: { not: 'ARCHIVED' }, ...(options.folderId ? { folderId: options.folderId } : {}), OR: [{ sourceUrl: { not: null } }, { officialInstallUrl: { not: null } }] },
    select: {
      sourceFilename: true, sourceUrl: true, officialInstallUrl: true, freshnessCheckedAt: true, verifiedAt: true, createdBy: true, canonicalKey: true,
      originContentHash: true, lastCheckStatus: true, status: true, title: true, folderId: true, visibility: true, resourceType: true, toolKey: true, sourceDomain: true,
      folder: { select: { slug: true } },
    },
    distinct: ['sourceFilename'],
    orderBy: [{ freshnessCheckedAt: { sort: 'asc', nulls: 'first' } }, { sourceFilename: 'asc' }],
  });
  // Only allow-listed official links are ever fetched. A document whose links are all elsewhere (a site path, the admin-only
  // address of a video a note was distilled from) is never queued: unstamped, it would sort first forever and starve the queue.
  const officialLinks = (row: Row) => [...new Set([row.sourceUrl, row.officialInstallUrl].filter((url): url is string => !!url && isOfficialUrl(url)))];
  const checkable = rows.filter((row) => officialLinks(row).length > 0);
  const due = checkable.filter((row) => options.force || !row.freshnessCheckedAt || row.freshnessCheckedAt < dueBefore);
  const result: FreshnessResult = { checked: 0, ok: 0, broken: [], trashed: [], trashedDetails: [], updated: [], changedNotUpdated: [], notDue: checkable.length - due.length, issues: null };
  const linkChecks: LinkCheckResult[] = []; // for the hygiene queue
  let redistills = 0;

  // The media policy is enforced on every whole-library run (it is not the agent's autonomy: a third-party video is never shown).
  if (!options.folderId) {
    for (const sourceFilename of await trashDisallowedHubEntries()) {
      result.trashed.push(sourceFilename);
      result.trashedDetails.push({ sourceFilename, reason: TRASH_REASON.THIRD_PARTY_MEDIA });
    }
  }

  for (const row of due.slice(0, limit)) {
    if (Date.now() > deadline) break; // the browser gives up on a long request; what is left is checked by the next run (oldest first)
    const urls = officialLinks(row);
    const derived = row.createdBy === 'CURATOR_AGENT' || !!row.canonicalKey?.startsWith('url:');
    let allOk = true;
    let sourceStatus: number | null = null; // the answer of the source page itself (sourceUrl), stored as lastCheckStatus
    let sourceText: string | null = null;
    const rowChecks: LinkCheckResult[] = [];
    for (const url of urls) {
      let check: LinkCheck;
      if (url === row.sourceUrl && derived && isTextSourceUrl(url)) {
        // A text source is read whole: the same request says "alive" and gives the text to fingerprint.
        const checkedAt = now();
        try {
          const page = await fetchText(url);
          sourceText = page.text ?? '';
          check = { ok: true, finalUrl: page.finalUrl, status: page.status, reason: null, checkedAt };
        } catch (err) {
          // Too large or not a text type for text mode says nothing about the page being gone: judge it alive or dead as any link.
          if (err instanceof CuratorFetchError && TEXT_MODE_ONLY.has(err.code)) check = await validateLink(url);
          else check = { ok: false, finalUrl: null, status: statusOf(err), reason: err instanceof CuratorFetchError ? `${err.code}: ${err.message}` : 'NETWORK: unexpected error', checkedAt };
        }
      } else {
        check = await validateLink(url);
      }
      if (url === row.sourceUrl) sourceStatus = check.ok ? (check.status ?? 200) : check.status;
      if (!check.ok) {
        allOk = false;
        result.broken.push({ sourceFilename: row.sourceFilename, url, reason: check.reason ?? 'unknown', status: check.status });
        const verdict = classifyLinkFailure(check.status, check.reason);
        rowChecks.push(verdict.severity === 'none' ? { sourceFilename: row.sourceFilename, url, ok: true } : { sourceFilename: row.sourceFilename, url, ok: false, reason: verdict.reason, status: check.status, definitive: verdict.severity === 'definitive' });
      } else {
        rowChecks.push({ sourceFilename: row.sourceFilename, url, ok: true });
      }
    }
    const at = now();
    // Only if the links are still the ones that were checked: an admin may have replaced one while this (slow) run was on another URL.
    const { count } = await prisma.cdcKnowledgeDocument.updateMany({
      where: { sourceFilename: row.sourceFilename, sourceUrl: row.sourceUrl, officialInstallUrl: row.officialInstallUrl, status: { not: 'ARCHIVED' } },
      data: { ...(allOk ? { verifiedAt: at, freshnessCheckedAt: at } : { freshnessCheckedAt: at }), lastCheckStatus: sourceStatus },
    });
    if (count === 0) continue; // changed or trashed by an admin while this run was on its link: this check no longer describes it
    result.checked++;
    linkChecks.push(...rowChecks); // only results that still describe the document's links
    if (allOk) result.ok++;
    else continue; // a broken source is queued for an admin (hygiene.ts), never trashed here
    if (allOk && sourceText !== null && row.sourceUrl && autonomy) {
      const hash = contentHashOf([sourceText]);
      if (!row.originContentHash) {
        await prisma.cdcKnowledgeDocument.updateMany({ where: { sourceFilename: row.sourceFilename }, data: { originContentHash: hash } });
      } else if (hash !== row.originContentHash) {
        await refresh(row, sourceText, hash);
      }
    }
  }

  // A changed source: a new version, unless one for exactly this source text is already waiting.
  async function refresh(row: Row, sourceText: string, hash: string) {
    // This source text already has a version - waiting, verified, or rejected by an admin into the trash: never distil it again.
    // A version that was only SUPERSEDED does not count: the source went back to an older text, and Aia must follow it.
    if (
      row.canonicalKey &&
      (await prisma.cdcKnowledgeDocument.findFirst({
        where: { canonicalKey: row.canonicalKey, originContentHash: hash, OR: [{ status: { not: 'ARCHIVED' } }, { trashedReason: null }, { trashedReason: { not: TRASH_REASON.SUPERSEDED } }] },
        select: { id: true },
      }))
    )
      return;
    if (!redistill || redistills >= MAX_REDISTILLS_PER_RUN || Date.now() > deadline) {
      result.changedNotUpdated.push(row.sourceFilename);
      return;
    }
    redistills++;
    const note = await redistill({ title: row.title ?? row.sourceFilename, folderSlug: row.folder?.slug ?? null, sourceUrl: row.sourceUrl! }, sourceText).catch((err) => {
      console.warn('[knowledgeCurator/freshness] distilling the changed source failed:', err instanceof Error ? err.message : err);
      return null;
    });
    if (!note) {
      result.changedNotUpdated.push(row.sourceFilename);
      return;
    }
    const at = now();
    // The stable name belongs to the newest version of the key (the row checked may be an older one that still serves).
    const newest = row.canonicalKey ? await prisma.cdcKnowledgeDocument.findFirst({ where: { canonicalKey: row.canonicalKey, chunkIndex: 0 }, orderBy: { version: 'desc' }, select: { sourceFilename: true } }) : null;
    const written = await writeVersionedDocument({
      sourceFilename: newest?.sourceFilename ?? row.sourceFilename,
      canonicalKey: row.canonicalKey ?? `file:${row.sourceFilename}`,
      chunks: [note.content],
      folderId: row.folderId,
      status: 'DRAFT', // a human verifies the new text; a VERIFIED old version keeps serving until then
      visibility: row.visibility,
      resourceType: row.resourceType,
      createdBy: 'CURATOR_AGENT',
      title: note.title,
      toolKey: row.toolKey,
      sourceUrl: row.sourceUrl,
      officialInstallUrl: row.officialInstallUrl,
      sourceDomain: row.sourceDomain,
      verifiedAt: at,
      freshnessCheckedAt: at,
      originContentHash: hash,
    });
    if (written.outcome === 'DUPLICATE') {
      // The source changed but the note says the same: remember the new source fingerprint, nothing else to do.
      await prisma.cdcKnowledgeDocument.updateMany({ where: { sourceFilename: row.sourceFilename }, data: { originContentHash: hash } });
      return;
    }
    result.updated.push({ sourceFilename: written.sourceFilename, version: written.version, stage: 'PENDING' });
    for (const name of written.trashed) result.trashedDetails.push({ sourceFilename: name, reason: TRASH_REASON.SUPERSEDED });
    result.trashed.push(...written.trashed);
  }

  // RAG hygiene: queue broken / outdated / duplicate material for an admin. Its failure must not lose the link results above.
  try {
    result.issues = await runHygiene({ folderId: options.folderId, force: options.force, officialChecks: linkChecks, deadline }, { checkLink: deps.checkExternalLink, now });
  } catch (err) {
    console.warn('[knowledgeCurator/freshness] the hygiene step failed:', err instanceof Error ? err.message : err);
  }

  if (result.checked > 0 || result.trashed.length > 0) clearKnowledgeIndex();
  return result;
}
