/**
 * Knowledge base - which media and links Aia may ever show (pure, reads only process.env).
 * Exports: isSitePath, VIDEO_PLATFORM_HOSTS, isThirdPartyVideoUrl, firstPartyMediaHosts, isFirstPartyMediaUrl, assertHubUrlAllowed,
 *          mentionsVideoPlatform.
 *
 * Owner rule (2026-12-18): the "Videos and photos" tab (aia-media) holds ONLY CDC's own media - a site path or a file on the
 * platform's own hosts (cdc.org.ge and its subdomains, the Bunny CDN pull zone, the Azure Blob account, plus any host listed in
 * KNOWLEDGE_FIRST_PARTY_MEDIA_HOSTS). A third-party video, thumbnail or video address is never published, embedded or linked:
 * not as media, not as a link entry, not inside a note. What Aia learns from such a video is distilled into an original
 * Georgian note instead (knowledgeCurator/distill.ts); the video's address stays an admin-only origin field.
 * Used by hubEntries.ts (writing an entry), documents.ts (verifying / restoring one) and the import / distill paths.
 */
import net from 'net';
import { KnowledgeLibraryError } from './errors';

/** Video platforms (exact host or any subdomain): never linked from the knowledge base. */
export const VIDEO_PLATFORM_HOSTS: readonly string[] = [
  'youtube.com',
  'youtu.be',
  'youtube-nocookie.com',
  'ytimg.com',
  'vimeo.com',
  'vimeocdn.com',
  'tiktok.com',
  'dailymotion.com',
  'twitch.tv',
  'rutube.ru',
  'vk.com',
  'fb.watch',
  'loom.com',
  'wistia.com',
];

const hostOf = (raw: string): string | null => {
  try {
    return new URL(raw).hostname.replace(/\.$/, '').toLowerCase();
  } catch {
    return null;
  }
};
const onHost = (host: string, base: string) => host === base || host.endsWith(`.${base}`);

/** True for an address on a video platform (any scheme). A site path is never one. */
export function isThirdPartyVideoUrl(raw: string): boolean {
  const host = hostOf(raw.trim());
  return !!host && VIDEO_PLATFORM_HOSTS.some((base) => onHost(host, base));
}

// Video addresses written inside a text (a note, a pasted document): scheme optional, any of the platforms above.
const VIDEO_IN_TEXT = new RegExp(`(?:https?:\\/\\/)?(?:[a-z0-9-]+\\.)*(?:${VIDEO_PLATFORM_HOSTS.map((h) => h.replace(/\./g, '\\.')).join('|')})\\/\\S*`, 'i');

/** True when a text carries a video-platform address (a note must never send a learner to a third-party video). */
export function mentionsVideoPlatform(text: string): boolean {
  return VIDEO_IN_TEXT.test(text);
}

/** The hosts whose files are CDC's own media: cdc.org.ge (+ subdomains) and the configured storage / CDN hosts. */
export function firstPartyMediaHosts(env: NodeJS.ProcessEnv = process.env): string[] {
  const hosts = ['cdc.org.ge'];
  const fromUrl = (value: string | undefined) => (value ? hostOf(value.includes('://') ? value : `https://${value}`) : null);
  for (const value of [env.BUNNY_CDN_HOSTNAME, env.BUNNY_CDN_URL, env.AZURE_STORAGE_ACCOUNT_URL]) {
    const host = fromUrl(value?.trim());
    if (host) hosts.push(host);
  }
  for (const item of (env.KNOWLEDGE_FIRST_PARTY_MEDIA_HOSTS ?? '').split(',')) {
    const host = fromUrl(item.trim());
    if (host) hosts.push(host);
  }
  return [...new Set(hosts)];
}

/**
 * A path on this site ("/uploads/..", "/courses/.."): one leading slash and no backslash anywhere - browsers read "/\host" and
 * "//host" as another site - and no encoded slash or backslash right after it.
 */
export function isSitePath(raw: string): boolean {
  return /^\/(?![\/\\]|%2f|%5c)[^\s\\]*$/i.test(raw.trim());
}

/** A site path ("/uploads/..", "/courses/..") or https on a first-party host. Never an IP, credentials or another port. */
export function isFirstPartyMediaUrl(raw: string, env: NodeJS.ProcessEnv = process.env): boolean {
  const url = raw.trim();
  if (isSitePath(url)) return true;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || (parsed.port && parsed.port !== '443')) return false;
    const host = parsed.hostname.replace(/\.$/, '').toLowerCase();
    if (net.isIP(host.replace(/^\[|\]$/g, ''))) return false;
    // cdc.org.ge covers its subdomains; a storage / CDN host must match exactly (b-cdn.net is shared by every Bunny customer).
    return firstPartyMediaHosts(env).some((allowed) => (allowed === 'cdc.org.ge' ? onHost(host, allowed) : host === allowed));
  } catch {
    return false;
  }
}

/**
 * Refuses an Aia hub address that breaks the rule above: a media entry that is not first-party, or a link entry to a video platform.
 * `id` is the hub entry's sourceFilename (aia-hub/<category>/...); anything else passes.
 */
export function assertHubUrlAllowed(id: string, url: string | null | undefined, env: NodeJS.ProcessEnv = process.env): void {
  if (!url) return;
  if (id.startsWith('aia-hub/media/') && !isFirstPartyMediaUrl(url, env)) {
    throw new KnowledgeLibraryError('THIRD_PARTY_MEDIA', 'Only CDC\'s own videos and photos (a site path or a file on the platform\'s own storage) can be media entries. Distill what a third-party video teaches into a knowledge note instead.', 422);
  }
  if (isThirdPartyVideoUrl(url)) {
    throw new KnowledgeLibraryError('THIRD_PARTY_VIDEO', 'A third-party video is never linked from Aia. Distill what it teaches into a knowledge note instead.', 422);
  }
}
