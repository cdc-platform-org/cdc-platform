/**
 * Knowledge curator - photo / video source discovery: official media pages become PENDING entries of Aia's media hub.
 * Exports: MAX_MEDIA_PER_RUN, MediaDeps, curateMedia.
 *
 * The registry (sourceRegistry.ts) holds text pages only, so photo and video material comes from the optional search layer
 * (searchProviders.ts, KNOWLEDGE_SEARCH_PROVIDER) and nothing else. No model call is made here (cost): a link is
 *  1. filtered against the official allow-list AGAIN (the provider is not trusted),
 *  2. checked for real - https, official host on every redirect hop, public address, answers 2xx (linkValidator.ts),
 *  3. written as a PENDING media-hub entry (services/knowledgeBase/hubEntries.ts) whose title and description are built here from
 *     the verified host, the admin's topic and the check time - never from the search engine's (untrusted) page title.
 * The stage is fixed to PENDING in this file and is not an input: an admin reads, edits, verifies or trashes the entry in the
 * "Videos and photos" tab of the knowledge centre. At most MAX_MEDIA_PER_RUN links per run; a link already in the media hub is skipped.
 */
import { prisma } from '../../lib/prisma';
import { createHubEntry } from '../knowledgeBase/hubEntries';
import type { CuratorRunResult } from './curatorAgent';
import { LinkValidator, validateOfficialLink } from './linkValidator';
import { SearchProvider } from './searchProviders';
import { ALLOWED_DOMAINS, isOfficialUrl } from './sourceRegistry';
import { domainOf, normalizeSourceUrl } from './urlGuard';

export const MAX_MEDIA_PER_RUN = 3;

export interface MediaDeps {
  /** null = no search layer. */
  search: SearchProvider | null;
  validateLink?: LinkValidator;
  createEntry?: typeof createHubEntry;
}

const short = (text: string) => text.slice(0, 160);
// The topic is admin text that may end up in what Aia reads: no quotes, no address-like words (a topic must not escape the sentence it is placed in).
const plainTopic = (text: string) => text.replace(/["'`“”„‹›«»<>]/g, ' ').split(/\s+/).filter((word) => word && !/^(https?:|www\.)|\.[a-z]{2,}(\/|$)/i.test(word)).join(' ').slice(0, 100);

export async function curateMedia(topic: string, kind: 'video' | 'image', deps: MediaDeps, result: CuratorRunResult): Promise<CuratorRunResult> {
  if (!deps.search) {
    result.skipped.push({ source: topic, reason: 'Photo and video sources need the search layer (KNOWLEDGE_SEARCH_PROVIDER); the official registry holds text pages only.' });
    return result;
  }
  const validateLink = deps.validateLink ?? validateOfficialLink;
  const createEntry = deps.createEntry ?? createHubEntry;

  let found: Awaited<ReturnType<SearchProvider['search']>> = [];
  try {
    found = await deps.search.search(`${topic} ${kind === 'video' ? 'video tutorial' : 'images screenshots'}`, ALLOWED_DOMAINS);
    result.usedSearch = true;
  } catch (err) {
    result.failed.push({ source: `search:${deps.search.name}`, reason: short(err instanceof Error ? err.message : 'search failed') });
    return result;
  }

  // What the media hub already holds, so a second run never makes a twin.
  const known = (await prisma.cdcKnowledgeDocument.findMany({ where: { sourceFilename: { startsWith: 'aia-hub/media/' } }, select: { content: true }, distinct: ['sourceFilename'] })).map((row) => row.content);
  const seen = new Set<string>();
  for (const item of found) {
    if (result.created.length >= MAX_MEDIA_PER_RUN || result.pagesFetched >= result.maxPages) break;
    if (!isOfficialUrl(item.url)) continue; // not on the allow-list: dropped silently, it is not a "failure" of an official source
    const key = normalizeSourceUrl(item.url);
    if (seen.has(key)) continue;
    seen.add(key);
    if (known.some((content) => content.includes(item.url))) {
      result.skipped.push({ source: item.url, reason: 'This link is already in the media hub.' });
      continue;
    }
    result.pagesFetched++;
    const check = await validateLink(item.url);
    if (!check.ok) {
      result.failed.push({ source: item.url, reason: short(check.reason ?? 'link check failed') });
      continue;
    }
    const url = check.finalUrl ?? item.url;
    const domain = domainOf(url) ?? 'official source';
    const safeTopic = plainTopic(topic);
    const title = `${domain} - ${safeTopic}`.slice(0, 120);
    const id = await createEntry('media', {
      title,
      url,
      description: `Candidate ${kind === 'video' ? 'video' : 'photo'} page found on ${domain} by the source agent (the host is on the official list, the page itself is not reviewed). The link answered HTTP ${check.status ?? 200} on ${check.checkedAt.toISOString().slice(0, 10)}. Open it and check the content before verifying.`,
      topics: safeTopic,
      mediaKind: kind,
      stage: 'PENDING', // fixed here: the agent never verifies
    });
    result.created.push({ sourceFilename: id, title, folderSlug: 'aia-media', resourceType: kind === 'video' ? 'MEDIA_VIDEO' : 'MEDIA_IMAGE', stage: 'PENDING' });
  }
  if (result.created.length === 0 && result.failed.length === 0 && result.skipped.length === 0) result.skipped.push({ source: topic, reason: 'The search found no official photo or video page for this topic.' });
  return result;
}
