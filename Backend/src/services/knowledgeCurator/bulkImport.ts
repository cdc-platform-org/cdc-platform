/**
 * Knowledge curator - the admin's Bulk Import: a JSON array of curated sources, each mapped to a folder.
 * Exports: BULK_MAX_ITEMS, BULK_MAX_FETCHED, BulkItem, BulkItemResult, BulkImportResult, BulkImportDeps, bulkImport.
 *
 * Each item is one of two kinds:
 *  - with `content`: a note the admin already has. Written as is (VERIFIED unless the item says PENDING - an admin vouches for it;
 *    a text holding an address, an assistant directive, a phone number or a price waits as PENDING with the reason), PUBLIC, ADMIN. Its `originUrl` is optional and must be an allow-listed official https page: it is the admin-only
 *    origin (identity for versions and the freshness check), never served to learners.
 *  - with only `originUrl`: the official page is fetched through curatorFetch.ts (https, allow-listed host on every hop, SSRF-safe
 *    address, size / time limits) and distilled into a Georgian note (distill.ts), PENDING. At most BULK_MAX_FETCHED such items per
 *    import (each is a page and a model call); the rest are reported back to send again.
 * Every item is checked on its own: a bad one fails with a reason and the others go on. A third-party video address (mediaPolicy.ts)
 * is refused as an origin and inside a text. Every write is versioned and de-duplicated (knowledgeBase/versioning.ts): the same
 * text twice is one document; a new text for the same origin / topic is a new version and the old one goes to the trash.
 */
import { KnowledgeResourceType } from '@prisma/client';
import { isAzureOpenAiConfigured } from '../ai/azureOpenAiService';
import { canonicalKeyFor, contentHashOf, topicSlug } from '../knowledgeBase/canonical';
import { KnowledgeLibraryError } from '../knowledgeBase/errors';
import { isThirdPartyVideoUrl, mentionsVideoPlatform } from '../knowledgeBase/mediaPolicy';
import { writeVersionedDocument } from '../knowledgeBase/versioning';
import { textProblems } from './prompts';
import { CuratorFetchError, FETCH_TIMEOUT_MS, FetchedPage, fetchPublicPage } from './curatorFetch';
import { DistillDeps, distillSource } from './distill';
import { hash8, loadFolderIndex, packRows } from './ingestTargets';
import { ALLOWED_DOMAINS } from './sourceRegistry';
import { UrlGuardError, domainOf, parsePublicHttpsUrl } from './urlGuard';

export const BULK_MAX_ITEMS = 50;
export const BULK_MAX_FETCHED = 6;
const RUN_DEADLINE_MS = 100_000;

export interface BulkItem {
  title: string;
  folderId?: string;
  folderSlug?: string;
  content?: string;
  originUrl?: string;
  /** A curated note without a single origin is identified by folder + topic (default: the title). */
  topic?: string;
  resourceType?: KnowledgeResourceType;
  stage?: 'VERIFIED' | 'PENDING';
}

export interface BulkItemResult {
  index: number;
  title: string;
  outcome: 'CREATED' | 'NEW_VERSION' | 'DUPLICATE' | 'FAILED';
  sourceFilename?: string;
  version?: number;
  stage?: 'VERIFIED' | 'PENDING';
  reason?: string;
}

export interface BulkImportResult {
  results: BulkItemResult[];
  created: number;
  duplicates: number;
  failed: number;
}

export interface BulkImportDeps extends DistillDeps {
  fetchPage?: (url: string) => Promise<FetchedPage>;
  now?: () => Date;
  deadlineMs?: number;
}

class ItemError extends Error {}

/** The admin's word for a stored status (a DUPLICATE reports the stage the existing document really has). */
const stageOf = (status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED'): 'VERIFIED' | 'PENDING' => (status === 'PUBLISHED' ? 'VERIFIED' : 'PENDING');

/** The allow-listed https origin, or an ItemError with the guard's reason (no network is touched here). */
function checkedOrigin(raw: string | undefined): string | null {
  if (!raw?.trim()) return null;
  if (isThirdPartyVideoUrl(raw)) throw new ItemError('A third-party video is never an origin: paste its transcript into "distill" instead.');
  try {
    return parsePublicHttpsUrl(raw.trim(), ALLOWED_DOMAINS).href;
  } catch (err) {
    throw new ItemError(err instanceof UrlGuardError ? `${err.code}: ${err.message}` : 'INVALID_URL: Not a valid URL.');
  }
}

export async function bulkImport(items: readonly BulkItem[], deps: BulkImportDeps = {}): Promise<BulkImportResult> {
  const deadline = Date.now() + (deps.deadlineMs ?? RUN_DEADLINE_MS);
  const fetchPage = deps.fetchPage ?? ((url: string) => fetchPublicPage(url, { mode: 'text', timeoutMs: Math.max(1_000, Math.min(FETCH_TIMEOUT_MS, deadline - Date.now())) }));
  const now = deps.now ?? (() => new Date());
  const aiConfigured = deps.aiConfigured ?? isAzureOpenAiConfigured;
  const folders = await loadFolderIndex();
  const results: BulkItemResult[] = [];
  let fetched = 0;

  for (const [index, item] of items.slice(0, BULK_MAX_ITEMS).entries()) {
    const title = item.title.trim().slice(0, 160);
    try {
      const folder = folders.resolve({ folderId: item.folderId, folderSlug: item.folderSlug });
      if (!folder) throw new ItemError('No such knowledge folder (Aia\'s hub folders cannot take documents).');
      const originUrl = checkedOrigin(item.originUrl);
      const canonicalKey = canonicalKeyFor({ originUrl, folderSlug: folder.slug, topic: item.topic?.trim() || title });
      const base = { sourceFilename: `import--${topicSlug(title).slice(0, 48)}-${hash8(canonicalKey)}.md`, canonicalKey, folderId: folder.id, visibility: 'PUBLIC' as const, sourceUrl: originUrl, sourceDomain: originUrl ? domainOf(originUrl) : null };

      if (item.content?.trim()) {
        if (mentionsVideoPlatform(item.content)) throw new ItemError('The text links a third-party video; remove the address (what the video teaches belongs in the note itself).');
        // A pasted text gets the same checks as a model-written note (address, assistant directive, phone, price). It is not refused:
        // it waits as PENDING with the reason, so a human reads it before Aia and the public chat may use it.
        const problems = textProblems(item.content, '');
        const stage = problems.length > 0 ? 'PENDING' : item.stage ?? 'VERIFIED';
        const written = await writeVersionedDocument({ ...base, chunks: packRows(item.content), status: stage === 'VERIFIED' ? 'PUBLISHED' : 'DRAFT', resourceType: item.resourceType ?? 'TUTORIAL', createdBy: 'ADMIN', title });
        results.push({ index, title, outcome: written.outcome, sourceFilename: written.sourceFilename, version: written.version, stage: stageOf(written.status), ...(problems.length && written.outcome !== 'DUPLICATE' ? { reason: `Waits as PENDING: ${problems.join('; ')}.` } : {}) });
        continue;
      }

      if (!originUrl) throw new ItemError('Give the note text (content) or an official page to distill (originUrl).');
      if (!aiConfigured()) throw new ItemError('Azure OpenAI is not configured, so pages cannot be distilled; send the note text instead.');
      if (fetched >= BULK_MAX_FETCHED || Date.now() > deadline) throw new ItemError(`Only ${BULK_MAX_FETCHED} pages are distilled per import; send this item again in the next one.`);
      fetched++;
      let page: FetchedPage;
      try {
        page = await fetchPage(originUrl);
      } catch (err) {
        throw new ItemError(err instanceof CuratorFetchError ? `${err.code}: ${err.message}` : 'NETWORK: unexpected error');
      }
      const text = (page.text ?? '').trim();
      if (text.length < 200) throw new ItemError('The page has too little readable text.');
      const distilled = await distillSource({ name: title, kind: 'docs', sourceText: text, folderSlugs: folders.slugs }, deps);
      if (!distilled.note) throw new ItemError(distilled.reason);
      const at = now();
      const written = await writeVersionedDocument({
        ...base,
        chunks: [distilled.content],
        status: 'DRAFT', // a distilled note is always PENDING for a human
        resourceType: item.resourceType ?? 'OFFICIAL_DOCS',
        createdBy: 'CURATOR_AGENT',
        title: distilled.note.title,
        verifiedAt: at,
        freshnessCheckedAt: at,
        originContentHash: contentHashOf([text]),
      });
      results.push({ index, title: distilled.note.title, outcome: written.outcome, sourceFilename: written.sourceFilename, version: written.version, stage: stageOf(written.status) });
    } catch (err) {
      if (!(err instanceof ItemError) && !(err instanceof KnowledgeLibraryError)) throw err; // a real bug fails the request
      results.push({ index, title, outcome: 'FAILED', reason: err.message.slice(0, 300) });
    }
  }
  return {
    results,
    created: results.filter((r) => r.outcome === 'CREATED' || r.outcome === 'NEW_VERSION').length,
    duplicates: results.filter((r) => r.outcome === 'DUPLICATE').length,
    failed: results.filter((r) => r.outcome === 'FAILED').length,
  };
}
