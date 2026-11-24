/**
 * Meta Graph API: Facebook Page + Instagram professional account publishing.
 * Exports: metaConfig, isMetaConfigured, testMetaConnection, publishFacebook,
 * publishInstagram, MetaPublishInput, MetaPublishResult, MetaError, GRAPH_VERSION.
 *
 * Env: META_PAGE_ACCESS_TOKEN, META_PAGE_ID, INSTAGRAM_BUSINESS_ACCOUNT_ID
 * (older name META_IG_USER_ID also read); META_APP_ID + META_APP_SECRET only
 * for the token-expiry check (debug_token). META_GRAPH_VERSION overrides the
 * API version. Media is passed by public URL (our CDN), as Graph requires.
 *  - Facebook: one image -> /{page}/photos; several -> unpublished photos
 *    + /{page}/feed with attached_media; video -> /{page}/videos (file_url).
 *  - Instagram: container (/{ig}/media) -> poll status_code until FINISHED
 *    -> /{ig}/media_publish. IMAGE, CAROUSEL (children) and REELS.
 * Callers (./publisher.ts) only ever publish posts an admin approved.
 */
export const GRAPH_VERSION = (process.env.META_GRAPH_VERSION || 'v23.0').trim();
const GRAPH = () => `https://graph.facebook.com/${GRAPH_VERSION}`;

export class MetaError extends Error {
  constructor(message: string, readonly code?: number) {
    super(message);
    this.name = 'MetaError';
  }
}

export function metaConfig() {
  return {
    token: (process.env.META_PAGE_ACCESS_TOKEN || '').trim(),
    pageId: (process.env.META_PAGE_ID || '').trim(),
    igUserId: (process.env.INSTAGRAM_BUSINESS_ACCOUNT_ID || process.env.META_IG_USER_ID || '').trim(),
    appId: (process.env.META_APP_ID || '').trim(),
    appSecret: (process.env.META_APP_SECRET || '').trim(),
  };
}

/** Which platforms can be auto-published, and what is missing for the rest. */
export function isMetaConfigured(): { facebook: boolean; instagram: boolean; missing: string[] } {
  const c = metaConfig();
  const missing = [!c.token && 'META_PAGE_ACCESS_TOKEN', !c.pageId && 'META_PAGE_ID', !c.igUserId && 'INSTAGRAM_BUSINESS_ACCOUNT_ID'].filter(Boolean) as string[];
  return { facebook: !!(c.token && c.pageId), instagram: !!(c.token && c.igUserId), missing };
}

type Fetch = typeof fetch;

async function graph<T>(method: 'GET' | 'POST', path: string, params: Record<string, string>, fetchImpl: Fetch): Promise<T> {
  const { token } = metaConfig();
  const qs = new URLSearchParams({ ...params, access_token: params.access_token ?? token });
  const url = method === 'GET' ? `${GRAPH()}${path}?${qs}` : `${GRAPH()}${path}`;
  const res = await fetchImpl(url, method === 'GET' ? {} : { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: qs.toString() });
  const json = (await res.json().catch(() => ({}))) as T & { error?: { message?: string; code?: number; error_user_msg?: string } };
  if (!res.ok || json.error) throw new MetaError(`Meta ${path.split('?')[0]}: ${json.error?.error_user_msg || json.error?.message || `HTTP ${res.status}`}`, json.error?.code);
  return json;
}

export interface MetaConnection {
  configured: ReturnType<typeof isMetaConfigured>;
  page?: { id: string; name: string };
  instagram?: { id: string; username: string };
  tokenExpiresAt?: string | null; // null = never expires (long-lived page token)
  errors: string[];
}

/** "Test connection": who the token belongs to, the IG username and the token expiry. */
export async function testMetaConnection(fetchImpl: Fetch = fetch): Promise<MetaConnection> {
  const configured = isMetaConfigured();
  const c = metaConfig();
  const out: MetaConnection = { configured, errors: [] };
  if (!c.token) return { ...out, errors: ['META_PAGE_ACCESS_TOKEN is not set.'] };
  try {
    out.page = await graph<{ id: string; name: string }>('GET', '/me', { fields: 'id,name' }, fetchImpl);
  } catch (err) {
    out.errors.push(err instanceof Error ? err.message : String(err));
  }
  if (c.igUserId) {
    try {
      out.instagram = await graph<{ id: string; username: string }>('GET', `/${c.igUserId}`, { fields: 'username' }, fetchImpl);
    } catch (err) {
      out.errors.push(err instanceof Error ? err.message : String(err));
    }
  }
  if (c.appId && c.appSecret) {
    try {
      const d = await graph<{ data: { expires_at?: number; is_valid?: boolean } }>('GET', '/debug_token', { input_token: c.token, access_token: `${c.appId}|${c.appSecret}` }, fetchImpl);
      out.tokenExpiresAt = d.data.expires_at ? new Date(d.data.expires_at * 1000).toISOString() : null;
      if (d.data.is_valid === false) out.errors.push('The page access token is not valid.');
    } catch (err) {
      out.errors.push(err instanceof Error ? err.message : String(err));
    }
  }
  return out;
}

export interface MetaPublishInput {
  caption: string;
  mediaType: 'IMAGE' | 'CAROUSEL' | 'REEL' | 'VIDEO';
  imageUrls: string[];
  videoUrl?: string | null;
}

export interface MetaPublishResult {
  id: string;
  permalink: string | null;
}

export async function publishFacebook(input: MetaPublishInput, fetchImpl: Fetch = fetch): Promise<MetaPublishResult> {
  const { pageId } = metaConfig();
  let id: string;
  if ((input.mediaType === 'VIDEO' || input.mediaType === 'REEL') && input.videoUrl) {
    id = (await graph<{ id: string }>('POST', `/${pageId}/videos`, { file_url: input.videoUrl, description: input.caption }, fetchImpl)).id;
  } else if (input.imageUrls.length > 1) {
    const media: string[] = [];
    for (const url of input.imageUrls.slice(0, 10)) media.push((await graph<{ id: string }>('POST', `/${pageId}/photos`, { url, published: 'false' }, fetchImpl)).id);
    const params: Record<string, string> = { message: input.caption };
    media.forEach((m, i) => (params[`attached_media[${i}]`] = JSON.stringify({ media_fbid: m })));
    id = (await graph<{ id: string }>('POST', `/${pageId}/feed`, params, fetchImpl)).id;
  } else {
    const r = await graph<{ id: string; post_id?: string }>('POST', `/${pageId}/photos`, { url: input.imageUrls[0], caption: input.caption }, fetchImpl);
    id = r.post_id ?? r.id;
  }
  const link = await graph<{ permalink_url?: string }>('GET', `/${id}`, { fields: 'permalink_url' }, fetchImpl).catch(() => ({}) as { permalink_url?: string });
  return { id, permalink: link.permalink_url ?? null };
}

async function waitFinished(containerId: string, fetchImpl: Fetch, opts: { pollMs: number; timeoutMs: number; sleep: (ms: number) => Promise<void> }): Promise<void> {
  const started = Date.now();
  for (;;) {
    const s = await graph<{ status_code?: string; status?: string }>('GET', `/${containerId}`, { fields: 'status_code,status' }, fetchImpl);
    if (s.status_code === 'FINISHED') return;
    if (s.status_code === 'ERROR' || s.status_code === 'EXPIRED') throw new MetaError(`Instagram media processing failed: ${s.status ?? s.status_code}`);
    if (Date.now() - started > opts.timeoutMs) throw new MetaError('Instagram media processing timed out.');
    await opts.sleep(opts.pollMs);
  }
}

export async function publishInstagram(
  input: MetaPublishInput,
  fetchImpl: Fetch = fetch,
  opts: { pollMs?: number; timeoutMs?: number; sleep?: (ms: number) => Promise<void> } = {}
): Promise<MetaPublishResult> {
  const { igUserId } = metaConfig();
  const wait = { pollMs: opts.pollMs ?? 5_000, timeoutMs: opts.timeoutMs ?? 5 * 60_000, sleep: opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms))) };
  let container: string;
  if (input.mediaType === 'REEL' && input.videoUrl) {
    container = (await graph<{ id: string }>('POST', `/${igUserId}/media`, { media_type: 'REELS', video_url: input.videoUrl, caption: input.caption, share_to_feed: 'true' }, fetchImpl)).id;
  } else if (input.mediaType === 'CAROUSEL' && input.imageUrls.length > 1) {
    const children: string[] = [];
    for (const url of input.imageUrls.slice(0, 10)) {
      const child = (await graph<{ id: string }>('POST', `/${igUserId}/media`, { image_url: url, is_carousel_item: 'true' }, fetchImpl)).id;
      await waitFinished(child, fetchImpl, wait);
      children.push(child);
    }
    container = (await graph<{ id: string }>('POST', `/${igUserId}/media`, { media_type: 'CAROUSEL', children: children.join(','), caption: input.caption }, fetchImpl)).id;
  } else {
    container = (await graph<{ id: string }>('POST', `/${igUserId}/media`, { image_url: input.imageUrls[0], caption: input.caption }, fetchImpl)).id;
  }
  await waitFinished(container, fetchImpl, wait);
  const published = await graph<{ id: string }>('POST', `/${igUserId}/media_publish`, { creation_id: container }, fetchImpl);
  const link = await graph<{ permalink?: string }>('GET', `/${published.id}`, { fields: 'permalink' }, fetchImpl).catch(() => ({}) as { permalink?: string });
  return { id: published.id, permalink: link.permalink ?? null };
}
