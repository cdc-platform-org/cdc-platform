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
 *    + /{page}/feed with attached_media; REEL -> /{page}/video_reels (start ->
 *    rupload file_url -> poll -> finish), /{page}/videos when Reels is refused;
 *    VIDEO -> /{page}/videos; STORY -> unpublished photo + /{page}/photo_stories.
 *  - Instagram: container (/{ig}/media) -> poll status_code until FINISHED
 *    -> /{ig}/media_publish. IMAGE, CAROUSEL (children), REELS, STORIES.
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

/** Form-encoded Graph call; also used by ./fbSchedule.ts (Facebook native scheduling). */
export async function graph<T>(method: 'GET' | 'POST' | 'DELETE', path: string, params: Record<string, string>, fetchImpl: Fetch): Promise<T> {
  const { token } = metaConfig();
  const qs = new URLSearchParams({ ...params, access_token: params.access_token ?? token });
  const url = method === 'POST' ? `${GRAPH()}${path}` : `${GRAPH()}${path}?${qs}`;
  const res = await fetchImpl(url, method === 'GET' ? {} : method === 'DELETE' ? { method: 'DELETE' } : { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: qs.toString() });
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
  mediaType: 'IMAGE' | 'CAROUSEL' | 'REEL' | 'VIDEO' | 'STORY';
  imageUrls: string[];
  videoUrl?: string | null;
}

export interface MetaPublishResult {
  id: string;
  permalink: string | null;
}

export interface PollOptions {
  pollMs?: number;
  timeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

const pollDefaults = (opts: PollOptions) => ({
  pollMs: opts.pollMs ?? 5_000,
  timeoutMs: opts.timeoutMs ?? 5 * 60_000,
  sleep: opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms))),
});

/**
 * Facebook Page Reel: start -> hosted upload (file_url header) -> wait for
 * processing -> finish (publish). Returns null when the Page refuses the
 * Reels start, so the caller can fall back to /videos.
 */
async function publishFacebookReel(input: MetaPublishInput, fetchImpl: Fetch, opts: PollOptions): Promise<string | null> {
  const { pageId, token } = metaConfig();
  let session: { video_id: string; upload_url?: string };
  try {
    session = await graph<{ video_id: string; upload_url?: string }>('POST', `/${pageId}/video_reels`, { upload_phase: 'start' }, fetchImpl);
  } catch (err) {
    console.warn('[social] Facebook video_reels start refused, falling back to /videos:', err instanceof Error ? err.message : err);
    return null;
  }
  const upload = new URL(session.upload_url || `https://rupload.facebook.com/video-upload/${GRAPH_VERSION}/${session.video_id}`);
  if (upload.protocol !== 'https:' || upload.hostname !== 'rupload.facebook.com') throw new MetaError('Unexpected Facebook upload host.');
  const res = await fetchImpl(upload.toString(), { method: 'POST', headers: { Authorization: `OAuth ${token}`, file_url: input.videoUrl! } });
  const body = (await res.json().catch(() => ({}))) as { success?: boolean };
  if (!res.ok || !body.success) throw new MetaError(`Facebook Reel upload failed (HTTP ${res.status}).`);
  const wait = pollDefaults(opts);
  const started = Date.now();
  for (;;) {
    const s = await graph<{ status?: { video_status?: string; uploading_phase?: { status?: string }; processing_phase?: { status?: string } } }>('GET', `/${session.video_id}`, { fields: 'status' }, fetchImpl);
    const st = s.status;
    if (st?.video_status === 'error' || st?.processing_phase?.status === 'error') throw new MetaError('Facebook Reel processing failed.');
    if (st?.video_status === 'ready' || st?.processing_phase?.status === 'complete') break;
    if (Date.now() - started > wait.timeoutMs) throw new MetaError('Facebook Reel processing timed out.');
    await wait.sleep(wait.pollMs);
  }
  const done = await graph<{ success?: boolean }>('POST', `/${pageId}/video_reels`, { upload_phase: 'finish', video_id: session.video_id, video_state: 'PUBLISHED', description: input.caption }, fetchImpl);
  if (!done.success) throw new MetaError('Facebook did not confirm the Reel.');
  return session.video_id;
}

export async function publishFacebook(input: MetaPublishInput, fetchImpl: Fetch = fetch, opts: PollOptions = {}): Promise<MetaPublishResult> {
  const { pageId } = metaConfig();
  let id: string;
  if (input.mediaType === 'STORY') {
    if (!input.imageUrls[0]) throw new MetaError('Facebook stories are published from an image only.');
    const photo = await graph<{ id: string }>('POST', `/${pageId}/photos`, { url: input.imageUrls[0], published: 'false' }, fetchImpl);
    const story = await graph<{ post_id?: string; success?: boolean }>('POST', `/${pageId}/photo_stories`, { photo_id: photo.id }, fetchImpl);
    if (!story.success && !story.post_id) throw new MetaError('Facebook did not confirm the story.');
    // Stories expire after 24 h and have no permalink.
    return { id: story.post_id ?? photo.id, permalink: null };
  } else if (input.mediaType === 'REEL' && input.videoUrl) {
    id = (await publishFacebookReel(input, fetchImpl, opts)) ?? (await graph<{ id: string }>('POST', `/${pageId}/videos`, { file_url: input.videoUrl, description: input.caption }, fetchImpl)).id;
  } else if (input.mediaType === 'VIDEO' && input.videoUrl) {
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
  opts: PollOptions = {}
): Promise<MetaPublishResult> {
  const { igUserId } = metaConfig();
  const wait = pollDefaults(opts);
  let container: string;
  if (input.mediaType === 'STORY') {
    // Stories take no caption (and the API has no link sticker): video when the post has one, else the image.
    const media: Record<string, string> = input.videoUrl ? { media_type: 'STORIES', video_url: input.videoUrl } : { media_type: 'STORIES', image_url: input.imageUrls[0] ?? '' };
    if (!media.video_url && !media.image_url) throw new MetaError('Instagram story has no media.');
    container = (await graph<{ id: string }>('POST', `/${igUserId}/media`, media, fetchImpl)).id;
  } else if (input.mediaType === 'REEL' && input.videoUrl) {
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
