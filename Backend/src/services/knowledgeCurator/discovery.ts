/**
 * Knowledge curator - "მოიძიე და შეავსე საქაღალდე": fill one library folder with distilled notes from its official sources.
 * Exports: DISCOVERY_MAX_PAGES, DiscoverySeed, DiscoveryDeps, DiscoveryResult, discoverySeeds, discoverForFolder.
 *
 * Strictly the Verified Source Registry (sourceRegistry.ts) - no search engine, no model-chosen link: the seeds of the registry entries
 * of the folder's subject (a subfolder uses its nearest standard ancestor), plain-text / Markdown sources (llms.txt, *.md) first,
 * install pages left out. Each page that is not in the library yet (same origin = same canonicalKey, in any status, trash included:
 * a note the admin threw away is not brought back) is fetched through curatorFetch.ts (https, allow-listed host on every hop,
 * SSRF-safe address, size / time limits), distilled into an original Georgian note (distill.ts) and written as a PENDING version
 * (knowledgeBase/versioning.ts; an identical text anywhere in the library is skipped). The origin is kept as the admin-only sourceUrl
 * with the fingerprint of the page (originContentHash) for the freshness check. At most DISCOVERY_MAX_PAGES pages per run.
 * Photos and videos are never collected: what a video teaches comes in through distill.ts distillTranscript.
 */
import { prisma } from '../../lib/prisma';
import { canonicalKeyFor, contentHashOf, isTextSourceUrl } from '../knowledgeBase/canonical';
import { KnowledgeLibraryError } from '../knowledgeBase/errors';
import { writeVersionedDocument } from '../knowledgeBase/versioning';
import { isAzureOpenAiConfigured } from '../ai/azureOpenAiService';
import { CuratorFetchError, FETCH_TIMEOUT_MS, FetchedPage, fetchPublicPage } from './curatorFetch';
import { DistillDeps, distillSource } from './distill';
import { hash8, loadFolderIndex } from './ingestTargets';
import { FolderSlug, RegistrySeed, SOURCE_REGISTRY } from './sourceRegistry';
import { domainOf, normalizeSourceUrl } from './urlGuard';

export const DISCOVERY_MAX_PAGES = 4;
const RUN_DEADLINE_MS = 100_000;
const MIN_TEXT_CHARS = 200;

export interface DiscoverySeed {
  url: string;
  type: RegistrySeed['type'];
  entryKey: string;
  name: string;
}

export interface DiscoveryDeps extends DistillDeps {
  fetchPage?: (url: string) => Promise<FetchedPage>;
  maxPages?: number;
  deadlineMs?: number;
  now?: () => Date;
}

export interface DiscoveryResult {
  folder: { id: string; slug: string; nameKa: string };
  created: Array<{ sourceFilename: string; title: string; source: string; stage: 'PENDING' }>;
  skipped: Array<{ source: string; reason: string }>;
  failed: Array<{ source: string; reason: string }>;
  pagesFetched: number;
  maxPages: number;
}

/** The official pages of a subject, text sources first, no install pages, each URL once (pure). */
export function discoverySeeds(subject: FolderSlug): DiscoverySeed[] {
  const seen = new Set<string>();
  const seeds: DiscoverySeed[] = [];
  for (const entry of SOURCE_REGISTRY) {
    if (entry.folderSlug !== subject) continue;
    for (const seed of entry.seeds) {
      const key = normalizeSourceUrl(seed.url);
      if (seed.type === 'OFFICIAL_INSTALL' || seen.has(key)) continue;
      seen.add(key);
      seeds.push({ url: seed.url, type: seed.type, entryKey: entry.key, name: entry.name });
    }
  }
  return seeds.map((seed, order) => ({ seed, order })).sort((a, b) => Number(isTextSourceUrl(b.seed.url)) - Number(isTextSourceUrl(a.seed.url)) || a.order - b.order).map(({ seed }) => seed);
}

const short = (text: string) => text.slice(0, 160);

export async function discoverForFolder(folderId: string, deps: DiscoveryDeps = {}): Promise<DiscoveryResult> {
  if (!(deps.aiConfigured ?? isAzureOpenAiConfigured)()) throw new KnowledgeLibraryError('AI_NOT_CONFIGURED', 'Azure OpenAI is not configured, so notes cannot be distilled.', 501);
  const folders = await loadFolderIndex();
  const folder = folders.resolve({ folderId });
  if (!folder) throw new KnowledgeLibraryError('FOLDER_NOT_FOUND', 'Choose a knowledge folder (not one of Aia\'s hub folders).', 404);

  const deadline = Date.now() + (deps.deadlineMs ?? RUN_DEADLINE_MS);
  const fetchPage = deps.fetchPage ?? ((url: string) => fetchPublicPage(url, { mode: 'text', timeoutMs: Math.max(1_000, Math.min(FETCH_TIMEOUT_MS, deadline - Date.now())) }));
  const now = deps.now ?? (() => new Date());
  const maxPages = Math.max(1, Math.min(deps.maxPages ?? DISCOVERY_MAX_PAGES, 8));
  const result: DiscoveryResult = { folder: { id: folder.id, slug: folder.slug, nameKa: folder.nameKa }, created: [], skipped: [], failed: [], pagesFetched: 0, maxPages };

  const seeds = folder.registrySlug ? discoverySeeds(folder.registrySlug) : [];
  if (seeds.length === 0) {
    result.skipped.push({ source: folder.nameKa, reason: 'This folder has no official sources in the registry; add material by bulk import or a pasted transcript.' });
    return result;
  }

  // What the library already holds, in ANY status: a page already turned into a note, or a note the admin trashed, is not fetched again.
  const known = await prisma.cdcKnowledgeDocument.findMany({ where: { OR: [{ canonicalKey: { startsWith: 'url:' } }, { sourceUrl: { not: null } }] }, select: { canonicalKey: true, sourceUrl: true }, distinct: ['sourceFilename'] });
  const knownKeys = new Set(known.flatMap((row) => [row.canonicalKey, row.sourceUrl ? canonicalKeyFor({ originUrl: row.sourceUrl }) : null]).filter((key): key is string => !!key));

  for (const seed of seeds) {
    const canonicalKey = canonicalKeyFor({ originUrl: seed.url });
    if (knownKeys.has(canonicalKey)) {
      result.skipped.push({ source: seed.url, reason: 'Already in the library.' });
      continue;
    }
    if (result.pagesFetched >= maxPages || Date.now() > deadline) {
      result.skipped.push({ source: seed.url, reason: 'Left for the next run (page or time limit of this run).' });
      continue;
    }
    result.pagesFetched++;
    let page: FetchedPage;
    try {
      page = await fetchPage(seed.url);
    } catch (err) {
      result.failed.push({ source: seed.url, reason: short(err instanceof CuratorFetchError ? `${err.code}: ${err.message}` : 'NETWORK: unexpected error') });
      continue;
    }
    const text = (page.text ?? '').trim();
    if (text.length < MIN_TEXT_CHARS) {
      result.skipped.push({ source: seed.url, reason: 'The page has too little readable text.' });
      continue;
    }
    const distilled = await distillSource({ name: seed.name, kind: 'docs', sourceText: text, folderSlugs: folders.slugs }, deps);
    if (!distilled.note) {
      result.skipped.push({ source: seed.url, reason: short(distilled.reason) });
      continue;
    }
    const at = now();
    const written = await writeVersionedDocument({
      sourceFilename: `distilled--${seed.entryKey}-${hash8(canonicalKey)}.md`,
      canonicalKey,
      chunks: [distilled.content],
      folderId: folder.id,
      status: 'DRAFT', // PENDING: a human reads every distilled note before Aia may use it
      visibility: 'PUBLIC',
      resourceType: seed.type === 'AI_TOOL' ? 'AI_TOOL' : seed.type === 'TUTORIAL' ? 'TUTORIAL' : 'OFFICIAL_DOCS',
      createdBy: 'CURATOR_AGENT',
      title: distilled.note.title,
      sourceUrl: seed.url,
      sourceDomain: domainOf(seed.url),
      verifiedAt: at, // the page answered 200 through the guarded fetch just now
      freshnessCheckedAt: at,
      originContentHash: contentHashOf([text]),
    });
    knownKeys.add(canonicalKey);
    if (written.outcome === 'DUPLICATE') result.skipped.push({ source: seed.url, reason: `The same text is already in the library (${written.sourceFilename}).` });
    else result.created.push({ sourceFilename: written.sourceFilename, title: distilled.note.title, source: seed.url, stage: 'PENDING' });
  }
  return result;
}
