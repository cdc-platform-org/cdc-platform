/**
 * Knowledge curator - the agent that drafts library entries for a topic from OFFICIAL public sources.
 * Exports: CuratorRunInput, CuratorRunResult, CuratorDeps, DEFAULT_MAX_PAGES, HARD_MAX_PAGES, RUN_DEADLINE_MS, curateTopic.
 *
 * One run, for one topic (usually an open "resource to add" of Aia, services/aiaKnowledge):
 *  1. candidates: the Verified Source Registry entries that fit the topic (sourceRegistry.ts, no key needed) and, when
 *     KNOWLEDGE_SEARCH_PROVIDER is set, links found by the search layer on the allow-listed domains only;
 *  2. every page is downloaded through curatorFetch.ts (https, official host on every hop, SSRF guard, size / time
 *     limits); a page that needs a login, answers an error or is not text is reported and never used;
 *  3. Azure OpenAI (azureOnly) writes a SHORT note in its own words from the text that was really downloaded; the note
 *     is refused if it holds a web address, a price or a stretch copied from the source (prompts.noteProblems);
 *  4. the document is written as a DRAFT, visibility PUBLIC, createdBy CURATOR_AGENT - the status is fixed in this file
 *     and is not an input: an admin publishes it (documents.updateDocument). Only a caller that passes autoVerify can get an entry
 *     VERIFIED (lifecycle.isAgentAutonomyOn on), and only when every page came from sourceRegistry.AUTO_VERIFY_HOSTS.
 *  The links on it (sourceUrl, officialInstallUrl) are the pages THIS run fetched; the model never writes a link. Its identity across
 *     versions is that docs page (canonicalKey "url:...", knowledgeBase/canonical.ts).
 *  Photo / video runs (input.materialType) write nothing: third-party media are never collected (mediaDrafts.ts explains why and
 *     points to the transcript -> note flow, distill.ts).
 * Limits: DEFAULT_MAX_PAGES pages per run (never more than HARD_MAX_PAGES), RUN_DEADLINE_MS in total, at most one model
 * call (two with a correction) per source group, no duplicates (same file name or already-known source URL).
 * Everything with a side effect or a network door is injectable (CuratorDeps), so the tests run without network or model.
 */
import { createHash } from 'crypto';
import { prisma } from '../../lib/prisma';
import { callTextModel } from '../ai/aiAgentService';
import { isAzureOpenAiConfigured } from '../ai/azureOpenAiService';
import { parseModelJson } from '../aiaDemo/prompts';
import { canonicalKeyFor } from '../knowledgeBase/canonical';
import { createDocumentRows } from '../knowledgeBase/documents';
import { indexDocument } from '../knowledgeBase/embeddingIndex';
import { isAgentAutonomyOn } from '../knowledgeBase/lifecycle';
import { KnowledgeLibraryError } from '../knowledgeBase/errors';
import { DEFAULT_FOLDER_SLUG, folderIdBySlug } from '../knowledgeBase/folders';
import { scrubPersonalData, topicKey } from '../knowledgeBase/textTerms';
import { CuratorFetchError, FETCH_TIMEOUT_MS, FetchedPage, fetchPublicPage } from './curatorFetch';
import { Note, NoteSource, noteProblems, notePrompt, noteSchema } from './prompts';
import { RegistryEntry, RegistrySeed, SOURCE_REGISTRY, isAutoVerifyUrl, isOfficialUrl, matchRegistry, ALLOWED_DOMAINS } from './sourceRegistry';
import { SearchProvider, getSearchProvider } from './searchProviders';
import { MediaDeps, curateMedia } from './mediaDrafts';
import { domainOf, normalizeSourceUrl } from './urlGuard';

export const DEFAULT_MAX_PAGES = 4;
export const HARD_MAX_PAGES = 8;
export const RUN_DEADLINE_MS = 90_000;
const MAX_GROUPS = 3;

export interface CuratorRunInput {
  topic: string;
  moduleHints?: string[];
  /** The "resource to add" this run answers (aia_knowledge_gaps.id): kept on the drafts as sourceGapId. */
  gapId?: string | null;
  /** What to look for: TEXT = guides and tutorials, DOCS = official documentation, PHOTO / VIDEO = media links (mediaDrafts.ts). Default: everything the registry has. */
  materialType?: MaterialType;
  /** Library folder the drafts go to (documents only; media always goes to the media hub). Unknown id = the entry's own folder. */
  folderId?: string | null;
  /**
   * Opt-in "safe auto-verify": a document whose every page is a registry seed that was fetched from AUTO_VERIFY_HOSTS (MDN, react.dev,
   * nextjs.org, typescriptlang.org, nodejs.org, tailwindcss.com, web.dev, postgresql.org) is VERIFIED by the agent. Everything else - any other
   * host, a search result, photo / video - stays PENDING. Omitted = everything is PENDING.
   */
  autoVerify?: boolean;
}

export type MaterialType = 'TEXT' | 'DOCS' | 'PHOTO' | 'VIDEO';
const SEED_TYPES: Record<'TEXT' | 'DOCS', RegistrySeed['type'][]> = { TEXT: ['TUTORIAL', 'AI_TOOL', 'OFFICIAL_DOCS'], DOCS: ['OFFICIAL_DOCS', 'OFFICIAL_INSTALL'] };

export interface CuratorDeps {
  fetchPage?: (url: string) => Promise<FetchedPage>;
  askModel?: (prompt: string) => Promise<string>;
  /** null = no search layer (the registry only); undefined = whatever the environment configures. */
  search?: SearchProvider | null;
  media?: Pick<MediaDeps, 'validateLink' | 'createEntry'>;
  aiConfigured?: () => boolean;
  maxPages?: number;
  deadlineMs?: number;
  now?: () => Date;
}

export interface CuratorRunResult {
  topic: string;
  created: Array<{ sourceFilename: string; title: string; folderSlug: string; resourceType: string; stage: 'VERIFIED' | 'PENDING' }>;
  skipped: Array<{ source: string; reason: string }>;
  failed: Array<{ source: string; reason: string }>;
  pagesFetched: number;
  maxPages: number;
  usedSearch: boolean;
}

interface Group {
  key: string;
  name: string;
  entry: RegistryEntry | null;
  seeds: RegistrySeed[];
}

const short = (text: string) => text.slice(0, 160);

function renderNote(note: Note): string {
  const lines = [`# ${note.title}`, '', '## რა არის', note.whatItIs, '', '## რისთვის გამოიყენება', note.usedFor || note.whatItIs, '', '## ძირითადი მიმართულებები', ...note.mainTopics.map((topic) => `- ${topic}`), '', '## საკვანძო სიტყვები'];
  if (note.keywordsKa.length) lines.push(`ქართულად: ${note.keywordsKa.join(', ')}`);
  if (note.keywordsEn.length) lines.push(`English: ${note.keywordsEn.join(', ')}`);
  return lines.join('\n').slice(0, 4000);
}

const hash8 = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 8);

export async function curateTopic(input: CuratorRunInput, deps: CuratorDeps = {}): Promise<CuratorRunResult> {
  const aiConfigured = deps.aiConfigured ?? isAzureOpenAiConfigured;
  if (!aiConfigured()) throw new KnowledgeLibraryError('AI_NOT_CONFIGURED', 'Azure OpenAI is not configured, so the curator cannot write notes.', 501);
  const topic = scrubPersonalData(input.topic, 160);
  if (!topicKey(`${topic} ${(input.moduleHints ?? []).join(' ')}`)) throw new KnowledgeLibraryError('TOPIC_REQUIRED', 'The topic has no searchable words.');

  const now = deps.now ?? (() => new Date());
  const deadline = Date.now() + (deps.deadlineMs ?? RUN_DEADLINE_MS);
  const remainingMs = () => deadline - Date.now();
  // Every network or model call is capped by what is left of the run's budget, so one slow group cannot run the request past the browser's own timeout.
  const fetchPage = deps.fetchPage ?? ((url: string) => fetchPublicPage(url, { mode: 'text', timeoutMs: Math.max(1_000, Math.min(FETCH_TIMEOUT_MS, remainingMs())) }));
  const askModel = deps.askModel ?? ((prompt: string) => callTextModel(prompt, 0.2, undefined, { maxOutputTokens: 900, timeoutMs: Math.max(5_000, Math.min(45_000, remainingMs())), azureOnly: true }));
  const search = deps.search === undefined ? getSearchProvider() : deps.search;
  const maxPages = Math.max(1, Math.min(deps.maxPages ?? (Number(process.env.KNOWLEDGE_CURATOR_MAX_PAGES) || DEFAULT_MAX_PAGES), HARD_MAX_PAGES));

  const result: CuratorRunResult = { topic, created: [], skipped: [], failed: [], pagesFetched: 0, maxPages, usedSearch: false };

  if (input.materialType === 'PHOTO' || input.materialType === 'VIDEO') {
    return curateMedia(topic, input.materialType === 'VIDEO' ? 'video' : 'image', { search, ...deps.media }, result);
  }

  // ---- 1. candidates ------------------------------------------------------------------------------------------
  // Entries that already have their document are dropped BEFORE the top MAX_GROUPS are taken: otherwise a topic like "graphic design" keeps
  // choosing the same three entries (and every later run creates nothing) while canva, gimp and inkscape are never reached.
  const matched = matchRegistry(`${topic} ${(input.moduleHints ?? []).join(' ')}`, SOURCE_REGISTRY.length);
  const doneFiles = new Set((await prisma.cdcKnowledgeDocument.findMany({ where: { sourceFilename: { in: matched.map((entry) => `curator--${entry.key}.md`) } }, select: { sourceFilename: true }, distinct: ['sourceFilename'] })).map((row) => row.sourceFilename));
  const fresh = matched.filter((entry) => !doneFiles.has(`curator--${entry.key}.md`));
  for (const entry of matched) if (doneFiles.has(`curator--${entry.key}.md`) && fresh.length < MAX_GROUPS) result.skipped.push({ source: entry.name, reason: 'Already in the library.' });
  // A chosen material type narrows the pages read; an entry that has none of that type keeps all its pages rather than being dropped.
  const wanted = input.materialType === 'TEXT' || input.materialType === 'DOCS' ? SEED_TYPES[input.materialType] : null;
  const seedsFor = (entry: RegistryEntry) => (wanted && entry.seeds.some((seed) => wanted.includes(seed.type)) ? entry.seeds.filter((seed) => wanted.includes(seed.type)) : [...entry.seeds]);
  const groups: Group[] = fresh.slice(0, MAX_GROUPS).map((entry) => ({ key: entry.key, name: entry.name, entry, seeds: seedsFor(entry) }));
  if (search && groups.length < MAX_GROUPS) {
    try {
      const found = await search.search(topic, ALLOWED_DOMAINS);
      result.usedSearch = true;
      for (const item of found) {
        if (groups.length >= MAX_GROUPS) break;
        if (!isOfficialUrl(item.url)) continue; // the provider is not trusted: back to the allow-list
        const domain = domainOf(item.url) ?? 'web';
        // The name goes into the model prompt: use the verified host, never the search engine's (untrusted) page title.
        groups.push({ key: `web-${domain.replace(/[^a-z0-9]+/g, '-')}-${hash8(normalizeSourceUrl(item.url))}`, name: domain, entry: null, seeds: [{ url: item.url, type: 'OFFICIAL_DOCS' }] });
      }
    } catch (err) {
      result.failed.push({ source: `search:${search.name}`, reason: short(err instanceof Error ? err.message : 'search failed') });
    }
  }
  if (groups.length === 0) {
    if (result.skipped.length === 0) result.skipped.push({ source: topic, reason: 'No official source in the registry fits this topic; add the material by hand.' });
    return result;
  }

  // ---- what the library already has -----------------------------------------------------------------------------
  const knownRows = await prisma.cdcKnowledgeDocument.findMany({ where: { OR: [{ sourceUrl: { not: null } }, { officialInstallUrl: { not: null } }] }, select: { sourceUrl: true, officialInstallUrl: true }, distinct: ['sourceFilename'] });
  const knownUrls = new Set(knownRows.flatMap((row) => [row.sourceUrl, row.officialInstallUrl]).filter((url): url is string => !!url).map(normalizeSourceUrl));
  const folderSlugs = (await prisma.knowledgeFolder.findMany({ select: { slug: true } })).map((folder) => folder.slug).filter((slug) => !slug.startsWith('aia-')); // hub folders are never offered to the model
  // The reserved hub folders (aia-tools / aia-links / aia-media) belong to hubEntries.ts: a document is never filed there.
  const chosenFolder = input.folderId ? await prisma.knowledgeFolder.findUnique({ where: { id: input.folderId }, select: { id: true, slug: true } }) : null;
  const targetFolderId = chosenFolder && !chosenFolder.slug.startsWith('aia-') ? chosenFolder.id : null;
  const gapId = input.gapId && (await prisma.aiaKnowledgeGap.findUnique({ where: { id: input.gapId }, select: { id: true } })) ? input.gapId : null;

  let pagesLeft = maxPages;
  for (const group of groups) {
    if (Date.now() > deadline) {
      result.skipped.push({ source: group.name, reason: 'The time limit of the run was reached.' });
      continue;
    }
    const sourceFilename = `curator--${group.key}.md`;
    const existing = await prisma.cdcKnowledgeDocument.findFirst({ where: { sourceFilename }, select: { status: true } });
    if (existing) {
      result.skipped.push({ source: group.name, reason: `Already in the library (${existing.status}).` });
      continue;
    }

    // ---- 2. download ------------------------------------------------------------------------------------------
    const pages: Array<{ seed: RegistrySeed; page: FetchedPage }> = [];
    for (const seed of group.seeds) {
      if (Date.now() > deadline) {
        result.skipped.push({ source: seed.url, reason: 'The time limit of the run was reached.' });
        continue;
      }
      if (pagesLeft <= 0) {
        result.skipped.push({ source: seed.url, reason: 'The page limit of the run was reached.' });
        continue;
      }
      if (knownUrls.has(normalizeSourceUrl(seed.url))) {
        result.skipped.push({ source: seed.url, reason: 'This source is already in the library.' });
        continue;
      }
      pagesLeft--;
      result.pagesFetched++;
      try {
        pages.push({ seed, page: await fetchPage(seed.url) });
      } catch (err) {
        const reason = err instanceof CuratorFetchError ? `${err.code}: ${err.message}` : 'NETWORK: unexpected error';
        result.failed.push({ source: seed.url, reason: short(reason) });
      }
    }
    const readable = pages.filter((item) => (item.page.text ?? '').trim().length >= 200);
    if (readable.length === 0) {
      result.skipped.push({ source: group.name, reason: 'No readable official page could be downloaded.' });
      continue;
    }

    // ---- 3. the note --------------------------------------------------------------------------------------------
    const sources: NoteSource[] = readable.map((item, i) => ({ id: i + 1, type: item.seed.type, text: item.page.text ?? '' }));
    const sourceText = sources.map((source) => source.text).join('\n');
    let note: Note | null = null;
    let correction: string | undefined;
    let refused: string | null = null;
    for (let attempt = 1; attempt <= 2 && !note; attempt++) {
      if (Date.now() > deadline) {
        refused = 'The time limit of the run was reached.';
        break;
      }
      let parsed: ReturnType<typeof noteSchema.safeParse>;
      try {
        parsed = noteSchema.safeParse(parseModelJson(await askModel(notePrompt({ name: group.name, sources, folderSlugs, correction }))));
      } catch (err) {
        if (err instanceof SyntaxError) {
          correction = 'it was not valid JSON';
          continue;
        }
        result.failed.push({ source: group.name, reason: short(err instanceof Error ? err.message : 'model call failed') });
        refused = 'The model call failed.';
        break;
      }
      if (!parsed.success) {
        correction = 'it did not match the required JSON shape';
        continue;
      }
      if (!parsed.data.usable) {
        refused = parsed.data.reason ?? 'The model judged the sources unusable.';
        break;
      }
      const problems = noteProblems(parsed.data, sourceText);
      if (problems.length > 0) {
        correction = problems.join('; ');
        continue;
      }
      note = parsed.data;
    }
    if (!note) {
      result.skipped.push({ source: group.name, reason: short(refused ?? `The note did not pass the checks (${correction ?? 'unknown'}).`) });
      continue;
    }

    // ---- 4. the DRAFT ---------------------------------------------------------------------------------------------
    const installPage = pages.find((item) => item.seed.type === 'OFFICIAL_INSTALL');
    const docsPage = pages.find((item) => item.seed.type !== 'OFFICIAL_INSTALL');
    const sourceUrl = (docsPage ?? installPage ?? pages[0]).seed.url;
    const resourceType = group.entry?.seeds.some((seed) => seed.type === 'AI_TOOL') ? 'AI_TOOL' : installPage ? 'OFFICIAL_INSTALL' : (docsPage?.seed.type === 'TUTORIAL' ? 'TUTORIAL' : 'OFFICIAL_DOCS');
    const folderSlug = group.entry?.folderSlug ?? (note.folderSlug && folderSlugs.includes(note.folderSlug) ? note.folderSlug : DEFAULT_FOLDER_SLUG);
    const verifiedAt = now();
    // VERIFIED by the agent itself only for a "100 % trusted" entry: every page comes from the Verified Source Registry (Layer A,
    // never a search result) and answered 200 just now. Everything else is PENDING for a human. KNOWLEDGE_AGENT_AUTONOMY=false
    // switches the shortcut off (then everything is PENDING).
    // The final address (after redirects) must be on an auto-verify host too, so a redirect to another allow-listed host cannot slip in.
    // The rule covers the WHOLE entry: a seed that was skipped or failed to download (page cap, deadline) must not let a mixed entry through.
    const autoVerify = input.autoVerify === true && isAgentAutonomyOn() && group.entry !== null && group.seeds.every((seed) => isAutoVerifyUrl(seed.url)) && pages.every((item) => group.entry!.seeds.some((seed) => seed.url === item.seed.url) && isAutoVerifyUrl(item.seed.url) && isAutoVerifyUrl(item.page.finalUrl));
    await createDocumentRows({
      sourceFilename,
      chunks: [renderNote(note)],
      folderId: targetFolderId ?? (await folderIdBySlug(folderSlug)),
      status: autoVerify ? 'PUBLISHED' : 'DRAFT', // PENDING unless the rule above holds (services/knowledgeBase/lifecycle.ts)
      visibility: 'PUBLIC',
      resourceType,
      createdBy: 'CURATOR_AGENT',
      title: note.title,
      toolKey: group.entry?.toolKey ?? null,
      sourceUrl,
      officialInstallUrl: installPage?.seed.url ?? null,
      sourceDomain: domainOf(sourceUrl),
      verifiedAt,
      freshnessCheckedAt: verifiedAt,
      sourceGapId: gapId,
      canonicalKey: canonicalKeyFor({ originUrl: sourceUrl }),
    });
    if (autoVerify) await indexDocument(sourceFilename).catch((err) => console.error('[knowledgeCurator] indexing failed:', err instanceof Error ? err.message : err));
    for (const item of pages) knownUrls.add(normalizeSourceUrl(item.seed.url));
    result.created.push({ sourceFilename, title: note.title, folderSlug, resourceType, stage: autoVerify ? 'VERIFIED' : 'PENDING' });
  }
  return result;
}
