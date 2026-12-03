/** New delivery adapters. The existing Social Publisher and its approval flow are untouched. */
import { GRAPH_VERSION, metaConfig } from '../social/meta';
import type { Channel, Format, Market } from './schedule';
import { pairedPrintCopy } from '../productAgent/formats/printCopy';

export interface PublishPayload { caption: string; title: string; link: string; images: string[]; video?: string; boardId?: string }
export type Delivery = { status: 'PUBLISHED'; id: string } | { status: 'SKIPPED'; reason: string };
export class ChannelError extends Error {
  constructor(message: string, readonly status?: number, readonly code?: number) { super(message); }
}

export async function graph<T>(method: 'GET' | 'POST', path: string, params: Record<string, unknown> = {}, fetchImpl: typeof fetch = fetch): Promise<T> {
  if (!/^\/[\w/]+$/.test(path)) throw new Error('Invalid Graph path.');
  const token = metaConfig().token;
  if (!token) throw new ChannelError('Meta token is not configured.');
  const url = new URL(`https://graph.facebook.com/${GRAPH_VERSION}${path}`);
  if (method === 'GET') for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
  const response = await fetchImpl(url.toString(), {
    method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    ...(method === 'POST' ? { body: JSON.stringify(params) } : {}), signal: AbortSignal.timeout(30_000),
  });
  const data = await response.json() as T & { error?: { code?: number } };
  // Store codes only: provider error text can contain access tokens or user data.
  if (!response.ok || data.error) throw new ChannelError(`Meta request failed (HTTP ${response.status}, code ${data.error?.code ?? 'unknown'}).`, response.status, data.error?.code);
  return data;
}

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
async function waitForInstagram(id: string, fetchImpl: typeof fetch, pause: typeof sleep): Promise<void> {
  for (let attempt = 0; attempt < 60; attempt++) {
    const state = await graph<{ status_code: string }>('GET', `/${id}`, { fields: 'status_code' }, fetchImpl);
    if (state.status_code === 'FINISHED') return;
    if (['ERROR', 'EXPIRED'].includes(state.status_code)) throw new ChannelError(`Instagram container ${state.status_code}.`);
    await pause(5000);
  }
  throw new ChannelError('Instagram processing timeout; reconcile before retrying.');
}

export function pinterestBoard(category: string, market: Market): string | undefined {
  let map: Record<string, string> = {};
  try {
    const value: unknown = JSON.parse(process.env.CMO_PINTEREST_BOARDS || '{}');
    if (value && typeof value === 'object' && !Array.isArray(value)) map = value as Record<string, string>;
  } catch { /* optional mapping */ }
  const board = map[`${category}:${market}`] || map[category] || process.env[`PINTEREST_BOARD_ID_${market}`] || process.env.PINTEREST_BOARD_ID;
  return typeof board === 'string' && /^\d+$/.test(board.trim()) ? board.trim() : undefined;
}

export async function publishPin(payload: PublishPayload, fetchImpl: typeof fetch = fetch): Promise<Delivery> {
  const token = process.env.PINTEREST_ACCESS_TOKEN?.trim();
  if (!token) return { status: 'SKIPPED', reason: 'Pinterest token is not configured.' };
  if (!payload.boardId) return { status: 'SKIPPED', reason: 'Pinterest board is not configured.' };
  const response = await fetchImpl('https://api.pinterest.com/v5/pins', {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(30_000), body: JSON.stringify({ board_id: payload.boardId,
      title: pairedPrintCopy(payload.title, 100), description: pairedPrintCopy(payload.caption, 800), link: payload.link,
      alt_text: pairedPrintCopy(payload.title, 500), media_source: { source_type: 'image_url', url: payload.images[0] } }),
  });
  if (!response.ok) throw new ChannelError(`Pinterest request failed (HTTP ${response.status}).`, response.status);
  const data = await response.json() as { id: string };
  if (!data.id) throw new ChannelError('Pinterest returned no Pin id.');
  return { status: 'PUBLISHED', id: data.id };
}

export async function publishContent(channel: Channel, format: Format, payload: PublishPayload,
  deps: { fetchImpl?: typeof fetch; sleep?: typeof sleep } = {}): Promise<Delivery> {
  const fetchImpl = deps.fetchImpl || fetch;
  const pause = deps.sleep || sleep;
  if (channel === 'PINTEREST') return publishPin(payload, fetchImpl);
  const { pageId, igUserId, token } = metaConfig();
  if (!token || !(channel === 'FACEBOOK' ? pageId : igUserId)) return { status: 'SKIPPED', reason: `${channel} credentials are not configured.` };
  if (format === 'CAROUSEL' && (payload.images.length < 5 || payload.images.length > 7)) throw new ChannelError('CMO carousels require 5-7 slides.');
  if (format === 'REEL' && !payload.video) throw new ChannelError('Reel video is missing.');
  if (format !== 'REEL' && !payload.images.length) throw new ChannelError('Marketing image is missing.');
  if (channel === 'INSTAGRAM') {
    let params: Record<string, unknown> = { caption: payload.caption };
    if (format === 'REEL') params = { ...params, media_type: 'REELS', video_url: payload.video, share_to_feed: true };
    else if (format === 'STORY') params = { media_type: 'STORIES', image_url: payload.images[0] };
    else if (format === 'CAROUSEL') {
      const children: string[] = [];
      for (const image of payload.images) {
        const child = await graph<{ id: string }>('POST', `/${igUserId}/media`, { image_url: image, is_carousel_item: true }, fetchImpl);
        await waitForInstagram(child.id, fetchImpl, pause);
        children.push(child.id);
      }
      params = { ...params, media_type: 'CAROUSEL', children: children.join(',') };
    } else params.image_url = payload.images[0];
    const container = await graph<{ id: string }>('POST', `/${igUserId}/media`, params, fetchImpl);
    await waitForInstagram(container.id, fetchImpl, pause);
    const result = await graph<{ id: string }>('POST', `/${igUserId}/media_publish`, { creation_id: container.id }, fetchImpl);
    return { status: 'PUBLISHED', id: result.id };
  }
  if (format === 'REEL') {
    const session = await graph<{ video_id: string; upload_url: string }>('POST', `/${pageId}/video_reels`, { upload_phase: 'start' }, fetchImpl);
    const upload = new URL(session.upload_url);
    if (upload.protocol !== 'https:' || upload.hostname !== 'rupload.facebook.com') throw new ChannelError('Unexpected Meta upload host.');
    const response = await fetchImpl(upload, { method: 'POST', headers: { Authorization: `OAuth ${token}`, file_url: payload.video! }, signal: AbortSignal.timeout(60_000) });
    const body = await response.json() as { success?: boolean };
    if (!response.ok || !body.success) throw new ChannelError('Facebook Reel upload failed.');
    // The server assembles the video asynchronously; wait for upload + processing before finish.
    let ready = false;
    for (let i = 0; i < 60; i++) {
      const state = await graph<{ status?: { video_status?: string; processing_phase?: { status?: string } } }>('GET', `/${session.video_id}`, { fields: 'status' }, fetchImpl);
      if (state.status?.video_status === 'error') throw new ChannelError('Facebook Reel processing failed.');
      if (state.status?.video_status === 'ready' || state.status?.processing_phase?.status === 'complete') { ready = true; break; }
      await pause(5000);
    }
    if (!ready) throw new ChannelError('Facebook Reel processing timeout; reconcile before retrying.');
    const finished = await graph<{ success?: boolean }>('POST', `/${pageId}/video_reels`, { upload_phase: 'finish', video_id: session.video_id, video_state: 'PUBLISHED', description: payload.caption }, fetchImpl);
    if (!finished.success) throw new ChannelError('Facebook Reel publication was not confirmed.');
    return { status: 'PUBLISHED', id: session.video_id };
  }
  if (format === 'STORY') {
    const photo = await graph<{ id: string }>('POST', `/${pageId}/photos`, { url: payload.images[0], published: false }, fetchImpl);
    const result = await graph<{ post_id?: string; success?: boolean }>('POST', `/${pageId}/photo_stories`, { photo_id: photo.id }, fetchImpl);
    if (!result.success && !result.post_id) throw new ChannelError('Facebook Story was not confirmed.');
    return { status: 'PUBLISHED', id: result.post_id || photo.id };
  }
  if (format === 'CAROUSEL') {
    const attached_media: { media_fbid: string }[] = [];
    for (const url of payload.images) {
      const photo = await graph<{ id: string }>('POST', `/${pageId}/photos`, { url, published: false }, fetchImpl);
      attached_media.push({ media_fbid: photo.id });
    }
    const post = await graph<{ id: string }>('POST', `/${pageId}/feed`, { message: payload.caption, attached_media }, fetchImpl);
    return { status: 'PUBLISHED', id: post.id };
  }
  const result = await graph<{ id: string; post_id?: string }>('POST', `/${pageId}/photos`, { url: payload.images[0], caption: payload.caption }, fetchImpl);
  return { status: 'PUBLISHED', id: result.post_id || result.id };
}
