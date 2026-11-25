/**
 * Facebook native scheduling: an approved FB photo / multi-photo post is
 * created on Meta as an unpublished post with scheduled_publish_time, so it
 * shows up in Meta Business Suite Planner and Meta publishes it. Our own
 * scheduler (./publisher.ts runDuePosts) then skips it (publishStatus
 * META_SCHEDULED), so nothing is posted twice.
 * Exports: FB_SCHEDULE_WINDOW, canScheduleNatively, scheduleFacebookNative,
 * deleteFacebookScheduled, fetchFacebookPostState.
 *
 * Graph rules (Pages API posts guide): scheduled_publish_time must be 10 min
 * to 30 days after the request; photos for a scheduled multi-photo post are
 * uploaded with published=false + temporary=true and attached via
 * attached_media on /{page}/feed. Reels / video / stories are not
 * native-scheduled here: they stay on our scheduler (fallback).
 */
import { graph, metaConfig } from './meta';

type Fetch = typeof fetch;

// Safety margins inside Meta's 10 min .. 30 days window: the request itself
// takes time, and "30 days" is measured from the API call.
export const FB_SCHEDULE_WINDOW = { minMs: 15 * 60_000, maxMs: 29 * 86_400_000 };

export function canScheduleNatively(post: { platform: string; mediaType: string; scheduledAt: Date; mediaUrls: string[]; imageUrl: string | null }, now = new Date()): { ok: boolean; reason?: string } {
  if (post.platform !== 'FACEBOOK') return { ok: false, reason: 'not facebook' };
  if (!['IMAGE', 'CAROUSEL'].includes(post.mediaType)) return { ok: false, reason: 'Reels, video and stories are published by our scheduler.' };
  if (!post.mediaUrls.length && !post.imageUrl) return { ok: false, reason: 'no image' };
  const lead = post.scheduledAt.getTime() - now.getTime();
  if (lead < FB_SCHEDULE_WINDOW.minMs) return { ok: false, reason: 'less than 15 minutes ahead' };
  if (lead > FB_SCHEDULE_WINDOW.maxMs) return { ok: false, reason: 'more than 29 days ahead' };
  return { ok: true };
}

/** Creates the scheduled FB post; returns its post id ({page-id}_{post-id}). */
export async function scheduleFacebookNative(input: { caption: string; imageUrls: string[]; scheduledAt: Date }, fetchImpl: Fetch = fetch): Promise<string> {
  const { pageId } = metaConfig();
  const media: string[] = [];
  for (const url of input.imageUrls.slice(0, 10)) {
    media.push((await graph<{ id: string }>('POST', `/${pageId}/photos`, { url, published: 'false', temporary: 'true' }, fetchImpl)).id);
  }
  const params: Record<string, string> = {
    message: input.caption,
    published: 'false',
    scheduled_publish_time: String(Math.floor(input.scheduledAt.getTime() / 1000)),
  };
  media.forEach((m, i) => (params[`attached_media[${i}]`] = JSON.stringify({ media_fbid: m })));
  const post = await graph<{ id: string }>('POST', `/${pageId}/feed`, params, fetchImpl);
  if (!post.id) throw new Error('Meta returned no post id.');
  return post.id;
}

/** Removes a scheduled (not yet published) FB post. A post that is already gone counts as deleted. */
export async function deleteFacebookScheduled(postId: string, fetchImpl: Fetch = fetch): Promise<void> {
  try {
    await graph<{ success?: boolean }>('DELETE', `/${postId}`, {}, fetchImpl);
  } catch (err) {
    // 100 = object does not exist (already deleted in Business Suite).
    if ((err as { code?: number }).code === 100) return;
    throw err;
  }
}

/** Whether Meta has published the scheduled post yet (sync tick). null = the post no longer exists on Meta. */
export async function fetchFacebookPostState(postId: string, fetchImpl: Fetch = fetch): Promise<{ isPublished: boolean; permalink: string | null } | null> {
  try {
    const r = await graph<{ is_published?: boolean; permalink_url?: string }>('GET', `/${postId}`, { fields: 'is_published,permalink_url' }, fetchImpl);
    return { isPublished: !!r.is_published, permalink: r.permalink_url ?? null };
  } catch (err) {
    if ((err as { code?: number }).code === 100) return null;
    throw err;
  }
}
