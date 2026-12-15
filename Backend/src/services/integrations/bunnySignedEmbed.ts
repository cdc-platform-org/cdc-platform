/**
 * Bunny Stream "embed view token authentication": a player link that stops working after a few hours, so a copied
 * link cannot be passed around. Signing happens when a response is built; the database keeps plain links.
 *
 * Without BUNNY_STREAM_TOKEN_KEY every link is returned unchanged. Turning it on: set the key first, then enable
 * the setting in the Bunny library (the other order breaks every video).
 *
 * Only sign fields whose writer is trusted or checked (services/learning/mentorVideoLinks.ts): signing a link
 * grants access to the video it names.
 */
import { createHash } from 'crypto';
import { BUNNY_STREAM_LIBRARY_ID, BUNNY_STREAM_TOKEN_KEY } from '../../utils/env';

const HOSTS = ['player.mediadelivery.net', 'iframe.mediadelivery.net'];
const PATH = /^\/(?:embed|play)\/(\d+)\/([0-9a-f-]{36})\/?$/i;
// A link lives between one and two of these (3-6 hours) and stays identical within one, so a page that refetches
// does not get a new address and reload its player.
const WINDOW_SECONDS = 3 * 60 * 60;

/** The video a value points at, when the whole value is a player link of our own library. */
export function parseLibraryEmbed(value: string): { videoId: string; url: URL } | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const match = url.pathname.match(PATH);
  if (url.protocol !== 'https:' || !HOSTS.includes(url.hostname) || !match || match[1] !== BUNNY_STREAM_LIBRARY_ID) return null;
  return { videoId: match[2], url };
}

export function signEmbedUrl<T extends string | null | undefined>(value: T, now = Date.now()): T {
  if (!BUNNY_STREAM_TOKEN_KEY || !value) return value;
  const parsed = parseLibraryEmbed(value);
  if (!parsed) return value;
  const { videoId, url } = parsed;
  const expires = (Math.floor(now / 1000 / WINDOW_SECONDS) + 2) * WINDOW_SECONDS;
  url.pathname = `/embed/${BUNNY_STREAM_LIBRARY_ID}/${videoId}`;
  url.searchParams.set('token', createHash('sha256').update(`${BUNNY_STREAM_TOKEN_KEY}${videoId}${expires}`).digest('hex'));
  url.searchParams.set('expires', String(expires));
  return url.toString() as T;
}

/** For admin-written JSON (page content): signs every player link inside it. Never use on user-written data. */
export function signEmbedsDeep<T>(value: T): T {
  if (typeof value === 'string') return signEmbedUrl(value) as T;
  if (Array.isArray(value)) return value.map((item) => signEmbedsDeep(item)) as T;
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, signEmbedsDeep(item)])) as T;
  }
  return value;
}
