/**
 * Social auto-publisher: studio product approved -> Facebook/Instagram DRAFT
 * posts in the marketing planner -> admin approves each post -> scheduled
 * (Google Calendar event) -> published at its time via the Graph API.
 * Exports: createPipelineDrafts, onPostApproved, onPostUnscheduled, runDuePosts,
 * socialStatus, utmUrl, refreshItemSocialStatus, slotOnDay.
 *
 * Project rule kept: NOTHING is published without an admin approving that
 * exact post (status APPROVED); the scheduler only picks APPROVED posts.
 * Without the Meta env an approved post simply stays in the manual copy
 * flow (publishStatus null) — the admin page says what is missing.
 * Captions: marketingPlanner/agent.ts writePost (KA) + a short EN line
 * (gpt-4o-mini via the AI gateway). Graph: ./meta.ts · Calendar: ./calendar.ts.
 * With SOCIAL_FORMATS_ENABLED (default) the drafts are the brand-kit format
 * set from ./formatDrafts.ts (carousel, reel, story per platform) instead.
 * Posts with source CMO mirror an Autonomous CMO task (cmo/campaigns.ts):
 * approving one releases that task to the CMO queue, which publishes it;
 * runDuePosts never touches them, so nothing is posted twice.
 * Facebook photo / multi-photo posts inside Meta's window are scheduled
 * natively (./fbSchedule.ts, publishStatus META_SCHEDULED): they appear in
 * Meta Business Suite Planner, Meta publishes them, runDuePosts skips them and
 * syncMetaScheduled marks them PUBLISHED. Everything else (Instagram, reels,
 * stories, FB outside the window or after a Graph error) stays on our scheduler.
 */
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { RunCost, writeJson } from '../productAgent/ai';
import { composeCaption, writePost, Platform } from '../marketingPlanner/agent';
import { productUrl, ProductCandidate } from '../marketingPlanner/candidates';
import { getPlannerSettings, slotTime, weekStartTbilisi } from '../marketingPlanner/settings';
import { normalizeProductCategory } from '../marketplace/productCategories';
import { CalendarAccessError, calendarServiceAccountEmail, deletePostEvent, isSocialCalendarConfigured, upsertPostEvent } from './calendar';
import { isMetaConfigured, publishFacebook, publishInstagram, MetaPublishInput } from './meta';
import { socialDedupeKey } from './dedupe';
import { canScheduleNatively, deleteFacebookScheduled, fetchFacebookPostState, scheduleFacebookNative } from './fbSchedule';
import { createFormatDrafts, socialFormatsEnabled } from './formatDrafts';

const SITE_URL = (process.env.FRONTEND_URL || 'https://cdc.org.ge').replace(/\/+$/, '');
const MAX_ATTEMPTS = 4;

export function utmUrl(productId: string, platform: string): string {
  const u = new URL(productUrl(productId));
  u.searchParams.set('utm_source', platform.toLowerCase());
  u.searchParams.set('utm_medium', 'social');
  u.searchParams.set('utm_campaign', 'studio_pipeline');
  return u.toString();
}

export function socialStatus() {
  const meta = isMetaConfigured();
  return {
    facebook: meta.facebook,
    instagram: meta.instagram,
    missing: meta.missing,
    calendar: isSocialCalendarConfigured(),
    calendarShareWith: calendarServiceAccountEmail(),
  };
}

/** Pipeline item's social step from its posts. */
export async function refreshItemSocialStatus(pipelineItemId: string | null): Promise<void> {
  if (!pipelineItemId) return;
  const posts = await prisma.marketingPost.findMany({ where: { pipelineItemId, status: { not: 'REJECTED' } }, select: { status: true, publishStatus: true } });
  if (!posts.length) return;
  const status = posts.every((p) => p.status === 'PUBLISHED')
    ? 'DONE'
    : posts.some((p) => p.publishStatus === 'FAILED')
      ? 'FAILED'
      : posts.some((p) => p.status === 'APPROVED')
        ? 'SCHEDULED'
        : 'PENDING_APPROVAL';
  await prisma.pipelineItem.update({ where: { id: pipelineItemId }, data: { socialStatus: status } }).catch(() => undefined);
}

const DAY = 86_400_000;
/** The planner's posting hour (Tbilisi) on the day `dayOffset` days from now; never in the past. */
export function slotOnDay(now: Date, dayOffset: number, hourTbilisi: number): Date {
  const target = new Date(now.getTime() + dayOffset * DAY);
  const ws = weekStartTbilisi(target);
  const slot = slotTime(ws, Math.floor((target.getTime() - ws.getTime()) / DAY), hourTbilisi);
  return slot.getTime() > now.getTime() + 30 * 60_000 ? slot : new Date(slot.getTime() + DAY);
}

const enSchema = z.object({ en: z.string().min(10).max(400) });

/**
 * After a studio product is approved: FB post (photo carousel), IG carousel
 * and, when the preview video exists, an IG Reel — all as DRAFTs at the next
 * free days. Idempotent per product.
 */
export async function createPipelineDrafts(productId: string, now = new Date()): Promise<number> {
  const product = await prisma.digitalProduct.findUnique({ where: { id: productId } });
  if (!product || product.status !== 'APPROVED' || !product.createdByAgent) return 0;
  if (socialFormatsEnabled()) {
    const pipelineItem = await prisma.pipelineItem.findFirst({ where: { productId }, select: { id: true } });
    const made = await createFormatDrafts(productId, { now }, 'ka', pipelineItem?.id ?? null);
    await refreshItemSocialStatus(pipelineItem?.id ?? null);
    return made;
  }
  if (await prisma.marketingPost.count({ where: { productId, source: 'PIPELINE' } })) return 0;
  const item = await prisma.pipelineItem.findFirst({ where: { productId }, select: { id: true } });
  const settings = await getPlannerSettings();
  const cost = new RunCost();
  const candidate: ProductCandidate = {
    id: product.id,
    title: product.title,
    description: product.description.slice(0, 600),
    category: normalizeProductCategory(product.category, product.title),
    priceGel: product.price / 100,
    oldPriceGel: null,
    highlight: null,
    salesCount: 0,
    isNew: true,
    imageUrl: product.imageUrl,
    url: productUrl(product.id),
  };
  const images = [product.imageUrl, ...product.previewImages].filter(Boolean).slice(0, 10);
  const video = product.previewVideoPortraitUrl ?? null;
  const plans: Array<{ platform: Platform; mediaType: MetaPublishInput['mediaType']; dayOffset: number; angle: string }> = [
    { platform: 'FACEBOOK', mediaType: images.length > 1 ? 'CAROUSEL' : 'IMAGE', dayOffset: 1, angle: 'New in the CDC store — introduce the product and who it is for.' },
    { platform: 'INSTAGRAM', mediaType: images.length > 1 ? 'CAROUSEL' : 'IMAGE', dayOffset: 1, angle: 'Show the mockups; invite to swipe through.' },
    ...(video ? [{ platform: 'INSTAGRAM' as Platform, mediaType: 'REEL' as const, dayOffset: 3, angle: 'Short Reel of the product preview video.' }] : []),
  ];
  let made = 0;
  for (const p of plans) {
    const draft = await writePost(cost, settings, candidate, p.platform, p.angle);
    const en = await writeJson(cost, 'Write ONE short English sentence (max 200 characters) inviting international followers to see this digital product. No hashtags, no links, no emojis. Return JSON {"en": string}.', `${product.titleEn || product.title}: ${(product.descriptionEn || product.description).slice(0, 400)}`, enSchema, {
      tier: 'mini',
      priority: 'background',
      label: 'social:en-line',
    }).catch(() => null);
    const caption = en ? `${draft.caption}\n\n—\n${en.en}` : draft.caption;
    const scheduledAt = slotOnDay(now, p.dayOffset, settings.postHourTbilisi);
    await prisma.marketingPost.create({
      data: {
        platform: p.platform,
        status: 'DRAFT',
        productId,
        // The planner groups posts by the week they go out in.
        weekStart: weekStartTbilisi(scheduledAt),
        scheduledAt,
        angle: p.angle,
        caption,
        hashtags: draft.hashtags,
        productUrl: utmUrl(productId, p.platform),
        imageUrl: product.imageUrl,
        source: 'PIPELINE',
        pipelineItemId: item?.id ?? null,
        mediaType: p.mediaType,
        mediaUrls: p.mediaType === 'REEL' ? [] : images,
        videoUrl: p.mediaType === 'REEL' ? video : null,
        dedupeKey: socialDedupeKey(productId, p.platform, p.mediaType),
        costUsd: cost.usd,
      },
    });
    made += 1;
  }
  await refreshItemSocialStatus(item?.id ?? null);
  console.log(`[social] ${made} draft post(s) for product ${productId} ($${cost.usd.toFixed(3)})`);
  return made;
}

function canAutoPublish(platform: string): boolean {
  const m = isMetaConfigured();
  return platform === 'FACEBOOK' ? m.facebook : platform === 'INSTAGRAM' ? m.instagram : false;
}

async function calendarSync(postId: string, fetchImpl?: typeof fetch): Promise<string | null> {
  if (!isSocialCalendarConfigured()) return null;
  const post = await prisma.marketingPost.findUnique({ where: { id: postId }, include: { product: { select: { title: true } } } });
  if (!post) return null;
  try {
    const id = await upsertPostEvent(
      { platform: post.platform, scheduledAt: post.scheduledAt, productTitle: post.product?.title ?? 'CDC post', adminUrl: `${SITE_URL}/admin/marketing-planner`, caption: post.caption, calendarEventId: post.calendarEventId },
      fetchImpl
    );
    if (id !== post.calendarEventId) await prisma.marketingPost.update({ where: { id: postId }, data: { calendarEventId: id } });
    return null;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[social] calendar sync failed:', msg);
    return err instanceof CalendarAccessError ? msg : `Google Calendar: ${msg}`;
  }
}

/** After the admin approves a post (or changes its time): schedule it and mirror it in the calendar. */
export async function onPostApproved(postId: string, fetchImpl?: typeof fetch): Promise<{ scheduled: boolean; calendarWarning: string | null }> {
  const post = await prisma.marketingPost.findUnique({ where: { id: postId } });
  if (!post || post.status !== 'APPROVED') return { scheduled: false, calendarWarning: null };
  if (post.source === 'CMO') {
    // Release the mirrored CMO task; the CMO queue re-checks this approval before every provider call.
    await prisma.cmoTask.updateMany({ where: { marketingPostId: postId, status: 'PENDING_APPROVAL' }, data: { status: 'SCHEDULED', scheduledAt: post.scheduledAt, error: null } });
    if (post.publishStatus !== 'PUBLISHED') await prisma.marketingPost.update({ where: { id: postId }, data: { publishStatus: 'SCHEDULED', publishError: null } });
    return { scheduled: true, calendarWarning: await calendarSync(postId, fetchImpl) };
  }
  const scheduled = canAutoPublish(post.platform);
  if (scheduled && post.publishStatus !== 'PUBLISHED') {
    // A re-approval after an edit replaces the previous native FB schedule.
    if (post.publishStatus === 'META_SCHEDULED' && post.externalPostId) {
      try {
        await deleteFacebookScheduled(post.externalPostId, fetchImpl);
      } catch (err) {
        // Keep the old Meta post as the source of truth; never create a second one.
        const msg = err instanceof Error ? err.message : String(err);
        await prisma.marketingPost.update({ where: { id: postId }, data: { publishError: `The change was not applied in Meta (the old scheduled post could not be removed): ${msg}`.slice(0, 500) } });
        return { scheduled, calendarWarning: null };
      }
    }
    const data: Record<string, unknown> = { publishStatus: 'SCHEDULED', publishError: null, publishAttempts: 0, nextAttemptAt: null, externalPostId: null };
    const ready = !post.visualsStatus || post.visualsStatus === 'READY';
    if (ready && canScheduleNatively(post).ok) {
      try {
        const id = await scheduleFacebookNative(
          { caption: composeCaption('FACEBOOK', post.caption, post.hashtags, post.productUrl), imageUrls: post.mediaUrls.length ? post.mediaUrls : [post.imageUrl!], scheduledAt: post.scheduledAt },
          fetchImpl
        );
        Object.assign(data, { publishStatus: 'META_SCHEDULED', externalPostId: id });
      } catch (err) {
        // Fallback: our scheduler publishes at the same time; the card shows why.
        const msg = err instanceof Error ? err.message : String(err);
        data.publishError = `Could not schedule in Meta Planner, our scheduler will publish it on time: ${msg}`.slice(0, 500);
        console.error(`[social] FB native schedule failed for ${postId}:`, msg);
      }
    }
    await prisma.marketingPost.update({ where: { id: postId }, data });
  }
  const calendarWarning = await calendarSync(postId, fetchImpl);
  await refreshItemSocialStatus(post.pipelineItemId);
  return { scheduled, calendarWarning };
}

/**
 * Unapprove / reject / delete: stop the schedule, delete a native FB
 * schedule and remove the calendar event. Returns an error text when the
 * scheduled Meta post could not be deleted (it would still be published).
 */
export async function onPostUnscheduled(postId: string, fetchImpl?: typeof fetch): Promise<{ metaError: string | null }> {
  const post = await prisma.marketingPost.findUnique({ where: { id: postId } });
  if (!post) return { metaError: null };
  if (post.publishStatus === 'META_SCHEDULED' && post.externalPostId) {
    try {
      await deleteFacebookScheduled(post.externalPostId, fetchImpl);
    } catch (err) {
      const msg = `The scheduled Facebook post could not be deleted in Meta, delete it in Business Suite: ${err instanceof Error ? err.message : String(err)}`.slice(0, 500);
      await prisma.marketingPost.update({ where: { id: postId }, data: { publishError: msg } });
      return { metaError: msg };
    }
  }
  if (post.calendarEventId && isSocialCalendarConfigured()) {
    await deletePostEvent(post.calendarEventId, fetchImpl).catch((err) => console.error('[social] calendar delete failed:', err instanceof Error ? err.message : err));
  }
  if (post.publishStatus !== 'PUBLISHED') {
    await prisma.marketingPost
      .update({ where: { id: postId }, data: { publishStatus: null, calendarEventId: null, ...(post.publishStatus === 'META_SCHEDULED' ? { externalPostId: null } : {}) } })
      .catch(() => undefined);
  }
  if (post.source === 'CMO') {
    // Withdrawn approval stops the CMO task before its next claim.
    await prisma.cmoTask.updateMany({
      where: { marketingPostId: postId, status: { in: ['SCHEDULED', 'PENDING_APPROVAL'] } },
      data: post.status === 'REJECTED' ? { status: 'SKIPPED', error: 'Rejected by an admin.' } : { status: 'PENDING_APPROVAL' },
    });
  }
  await refreshItemSocialStatus(post.pipelineItemId);
  return { metaError: null };
}

export class PublishFlowError extends Error {
  constructor(message: string, readonly status = 409) {
    super(message);
  }
}

/**
 * "Publish now": an APPROVED auto-published post goes out at the next
 * scheduler tick (within 5 minutes). A native FB schedule is deleted first,
 * so Meta cannot publish it a second time later.
 */
export async function publishNow(postId: string, now = new Date(), fetchImpl?: typeof fetch) {
  const post = await prisma.marketingPost.findUnique({ where: { id: postId } });
  if (!post) throw new PublishFlowError('Post not found.', 404);
  if (post.status !== 'APPROVED') throw new PublishFlowError('Only an approved post can be published now.');
  if (post.source === 'CMO') throw new PublishFlowError('CMO posts are published by the CMO queue.');
  if (!canAutoPublish(post.platform)) throw new PublishFlowError('Automatic publishing is not configured for this platform.');
  if (!['SCHEDULED', 'META_SCHEDULED', 'FAILED'].includes(post.publishStatus ?? '')) throw new PublishFlowError('This post is already being published.');
  if (post.publishStatus === 'META_SCHEDULED' && post.externalPostId) {
    try {
      await deleteFacebookScheduled(post.externalPostId, fetchImpl);
    } catch (err) {
      throw new PublishFlowError(`The scheduled Facebook post could not be removed from Meta, so it was not published now: ${err instanceof Error ? err.message : String(err)}`, 502);
    }
  }
  return prisma.marketingPost.update({
    where: { id: postId },
    data: { scheduledAt: now, publishStatus: 'SCHEDULED', externalPostId: null, publishAttempts: 0, nextAttemptAt: null, publishError: null },
  });
}

/**
 * Stuck posts: marked PUBLISHED by the old manual button while auto-publish
 * was on, so they never reached Meta (no external id, no permalink). Puts
 * them back in the approved queue; the caller audit-logs it.
 */
export async function requeuePost(postId: string, fetchImpl?: typeof fetch) {
  const post = await prisma.marketingPost.findUnique({ where: { id: postId } });
  if (!post) throw new PublishFlowError('Post not found.', 404);
  if (post.status !== 'PUBLISHED' || post.externalPostId || post.permalink) throw new PublishFlowError('Only a post marked published that never reached Meta can be put back in the queue.');
  if (post.source === 'CMO') throw new PublishFlowError('CMO posts are reconciled in the CMO module.');
  await prisma.marketingPost.update({ where: { id: postId }, data: { status: 'APPROVED', publishedAt: null, publishStatus: null, publishError: null, publishAttempts: 0, nextAttemptAt: null } });
  const r = await onPostApproved(postId, fetchImpl);
  return { ...r, post: await prisma.marketingPost.findUnique({ where: { id: postId } }) };
}

/**
 * Sync tick for native FB schedules: once the time has passed, asks Meta
 * whether the post is live and mirrors it (PUBLISHED + permalink). A post
 * deleted in Business Suite becomes FAILED with a reason. Never publishes.
 */
export async function syncMetaScheduled(now = new Date(), fetchImpl?: typeof fetch): Promise<{ published: number; missing: number }> {
  const due = await prisma.marketingPost.findMany({
    where: { publishStatus: 'META_SCHEDULED', scheduledAt: { lte: now }, externalPostId: { not: null } },
    orderBy: { scheduledAt: 'asc' },
    take: 20,
  });
  let published = 0;
  let missing = 0;
  for (const post of due) {
    try {
      const state = await fetchFacebookPostState(post.externalPostId!, fetchImpl);
      if (!state) {
        missing += 1;
        await prisma.marketingPost.update({ where: { id: post.id }, data: { publishStatus: 'FAILED', publishError: 'The scheduled post no longer exists in Meta (deleted in Business Suite?).' } });
      } else if (state.isPublished) {
        published += 1;
        await prisma.marketingPost.update({ where: { id: post.id }, data: { status: 'PUBLISHED', publishStatus: 'PUBLISHED', publishedAt: post.scheduledAt, permalink: state.permalink, publishError: null } });
      } else if (now.getTime() - post.scheduledAt.getTime() > 60 * 60_000) {
        await prisma.marketingPost.update({ where: { id: post.id }, data: { publishError: 'Meta has not published this scheduled post yet. Check Meta Business Suite Planner.' } });
      }
    } catch (err) {
      console.error(`[social] meta sync failed for ${post.id}:`, err instanceof Error ? err.message : err);
    }
    await refreshItemSocialStatus(post.pipelineItemId);
  }
  return { published, missing };
}

/** Scheduler tick (every 5 min): publishes APPROVED posts whose time has come. */
export async function runDuePosts(now = new Date(), deps: { fetchImpl?: typeof fetch; igOpts?: Parameters<typeof publishInstagram>[2] } = {}): Promise<{ published: number; failed: number }> {
  const due = await prisma.marketingPost.findMany({
    where: {
      status: 'APPROVED',
      publishStatus: 'SCHEDULED',
      scheduledAt: { lte: now },
      // CMO posts are published by the CMO queue; posts still rendering visuals wait.
      source: { not: 'CMO' },
      AND: [{ OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }] }, { OR: [{ visualsStatus: null }, { visualsStatus: 'READY' }] }],
    },
    orderBy: { scheduledAt: 'asc' },
    take: 5,
  });
  let published = 0;
  let failed = 0;
  for (const post of due) {
    if (!canAutoPublish(post.platform)) continue;
    // Claim: only one tick (or instance) publishes a post.
    const claim = await prisma.marketingPost.updateMany({ where: { id: post.id, publishStatus: 'SCHEDULED' }, data: { publishStatus: 'PUBLISHING' } });
    if (!claim.count) continue;
    const input: MetaPublishInput = {
      caption: composeCaption(post.platform as Platform, post.caption, post.hashtags, post.productUrl),
      mediaType: post.mediaType as MetaPublishInput['mediaType'],
      imageUrls: post.mediaUrls.length ? post.mediaUrls : post.imageUrl ? [post.imageUrl] : [],
      videoUrl: post.videoUrl,
    };
    try {
      const r = post.platform === 'FACEBOOK' ? await publishFacebook(input, deps.fetchImpl, deps.igOpts) : await publishInstagram(input, deps.fetchImpl, deps.igOpts);
      await prisma.marketingPost.update({ where: { id: post.id }, data: { status: 'PUBLISHED', publishStatus: 'PUBLISHED', publishedAt: new Date(), externalPostId: r.id, permalink: r.permalink, publishError: null } });
      published += 1;
    } catch (err) {
      const attempts = post.publishAttempts + 1;
      const message = (err instanceof Error ? err.message : String(err)).slice(0, 500);
      const giveUp = attempts >= MAX_ATTEMPTS;
      await prisma.marketingPost.update({
        where: { id: post.id },
        data: { publishStatus: giveUp ? 'FAILED' : 'SCHEDULED', publishAttempts: attempts, publishError: message, nextAttemptAt: giveUp ? null : new Date(now.getTime() + 5 * 60_000 * 2 ** (attempts - 1)) },
      });
      if (giveUp) failed += 1;
      console.error(`[social] ${post.platform} post ${post.id} attempt ${attempts} failed:`, message);
    }
    await refreshItemSocialStatus(post.pipelineItemId);
  }
  return { published, failed };
}
