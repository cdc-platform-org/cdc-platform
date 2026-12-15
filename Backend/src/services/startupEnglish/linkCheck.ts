/**
 * Flagship "Startup English" course - "is this link alive and open?" for every external source.
 * Exports: SourceLinkCheck, LinkFetch, checkSourceLink, checkSources.
 *
 * https only; the fetch is the platform's SSRF-guarded safeFetch (public addresses on every hop, 2xx required).
 * A redirect onto a sign-in / subscribe page counts as paywalled. A YouTube watch page answers 200 even for a removed
 * video, so videos are checked through the public oEmbed endpoint instead.
 */
import { safeFetch, youtubeVideoId } from '../courseMentorAgent/sources/urlSources';
import type { CourseSource } from './types';

export interface SourceLinkCheck { ok: boolean; reason: string | null; checkedAt: Date }
export type LinkFetch = (url: string) => Promise<{ finalUrl: URL }>;

const WALL = /\/(login|log-in|signin|sign-in|signup|sign-up|subscribe|paywall|register)(\/|$|\?)/i;
const MAX_PAGE_BYTES = 8 * 1024 * 1024;

const defaultFetch: LinkFetch = (url) => safeFetch(url, MAX_PAGE_BYTES);

export async function checkSourceLink(url: string, fetcher: LinkFetch = defaultFetch): Promise<SourceLinkCheck> {
  const checkedAt = new Date();
  const fail = (reason: string) => ({ ok: false, reason, checkedAt });
  try {
    if (new URL(url).protocol !== 'https:') return fail('not an https link');
    const video = youtubeVideoId(url);
    const target = video ? `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${video}`)}` : url;
    const { finalUrl } = await fetcher(target);
    if (finalUrl.protocol !== 'https:') return fail('redirects to a non-https page');
    if (WALL.test(finalUrl.pathname)) return fail('redirects to a sign-in or subscribe page');
    return { ok: true, reason: null, checkedAt };
  } catch (err) {
    return fail(err instanceof Error ? err.message : 'request failed');
  }
}

/** One at a time with one retry: polite to the publishers and tolerant of a single network hiccup. */
export async function checkSources(sources: CourseSource[], check: (url: string) => Promise<SourceLinkCheck> = checkSourceLink): Promise<Map<string, SourceLinkCheck>> {
  const out = new Map<string, SourceLinkCheck>();
  for (const source of sources) {
    if (!source.url) continue;
    let result = await check(source.url);
    if (!result.ok) result = await check(source.url);
    out.set(source.key, result);
  }
  return out;
}
