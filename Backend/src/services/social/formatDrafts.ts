/**
 * Format drafts (Autonomous CMO stage 1, module 1): for an approved studio
 * product, one DRAFT per platform x format: CAROUSEL (FB multi-photo +
 * IG carousel), REEL (IG Reel + FB Reel) and STORY (IG + FB story), with
 * brand-kit visuals (services/brandKit/). Every post still needs its own
 * admin approval in the marketing planner before ./publisher.ts may publish it.
 *
 * Idempotent: each post carries MarketingPost.dedupeKey (./dedupe.ts), shared
 * with the CMO queue, so re-running (or the CMO module drafting the same
 * product) never duplicates a post. Visuals are built once per format and
 * shared by the FB and IG drafts of that format.
 * Exports: socialFormatsEnabled, createFormatDrafts, regenerateVisuals, FORMAT_PLANS.
 * Kill switch: SOCIAL_FORMATS_ENABLED=false -> publisher.ts keeps the PR 85 drafts.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { RunCost } from '../productAgent/ai';
import { getPlannerSettings, weekStartTbilisi } from '../marketingPlanner/settings';
import { buildCarousel, buildReel, buildStory, productImages, MediaItem, VisualDeps } from '../brandKit/product';
import type { Locale } from '../brandKit/config';
import { socialDedupeKey } from './dedupe';
// Circular with ./publisher (it calls createFormatDrafts); both only use each other at call time.
import { slotOnDay, utmUrl } from './publisher';
import { writeFormatCaption, FormatCaption, CaptionFormat } from './formatCaptions';

export const socialFormatsEnabled = () => process.env.SOCIAL_FORMATS_ENABLED !== 'false';

export const FORMAT_PLANS: Array<{ format: CaptionFormat; platform: 'FACEBOOK' | 'INSTAGRAM'; dayOffset: number; angle: string }> = [
  { format: 'CAROUSEL', platform: 'INSTAGRAM', dayOffset: 1, angle: 'Launch carousel: room mockup, detail, size guide, CTA.' },
  { format: 'CAROUSEL', platform: 'FACEBOOK', dayOffset: 1, angle: 'Launch multi-photo post with the same slides.' },
  { format: 'STORY', platform: 'INSTAGRAM', dayOffset: 1, angle: 'Launch story (9:16). Link stickers are not available through the API, so the CTA is text.' },
  { format: 'STORY', platform: 'FACEBOOK', dayOffset: 1, angle: 'Launch Page story (9:16, image).' },
  { format: 'REEL', platform: 'INSTAGRAM', dayOffset: 2, angle: 'Reel: 9:16 preview video with an opening hook card.' },
  { format: 'REEL', platform: 'FACEBOOK', dayOffset: 2, angle: 'Facebook Reel with the same video.' },
];

type Product = NonNullable<Awaited<ReturnType<typeof prisma.digitalProduct.findUnique>>>;

/** Visuals for one format; images are downloaded once by the caller. */
export async function buildFormatMedia(product: Product, format: CaptionFormat, locale: Locale, hook: string, images: Buffer[], deps: VisualDeps = {}): Promise<MediaItem[]> {
  if (format === 'CAROUSEL') return buildCarousel(product, locale, deps, images);
  if (format === 'STORY') return [await buildStory(product, locale, deps, images)];
  return [await buildReel(product, locale, hook, deps, images)];
}

const mediaFields = (format: CaptionFormat, items: MediaItem[]) => ({
  mediaItems: items as unknown as Prisma.InputJsonValue,
  mediaUrls: items.filter((i) => i.type === 'image').map((i) => i.url),
  videoUrl: format === 'REEL' ? (items.find((i) => i.type === 'video')?.url ?? null) : null,
  imageUrl: items.find((i) => i.type === 'image')?.url ?? undefined,
  visualsStatus: 'READY',
  visualsError: null,
});

export interface FormatDraftDeps extends VisualDeps {
  now?: Date;
  caption?: (format: CaptionFormat) => Promise<FormatCaption>;
  slot?: (now: Date, dayOffset: number, hour: number) => Date;
}

/**
 * Creates the missing format drafts for a product, then renders their
 * visuals. Returns the number of new posts. Posts whose visuals fail stay
 * DRAFT with visualsStatus FAILED (the approve route refuses them).
 */
export async function createFormatDrafts(productId: string, deps: FormatDraftDeps = {}, locale: Locale = 'ka', pipelineItemId: string | null = null): Promise<number> {
  const product = await prisma.digitalProduct.findUnique({ where: { id: productId } });
  if (!product || product.status !== 'APPROVED') return 0;
  const now = deps.now ?? new Date();
  const settings = await getPlannerSettings();
  const slot = deps.slot ?? slotOnDay;
  const cost = new RunCost();
  const market = locale === 'ka' ? 'GE' : 'US';
  const captions = new Map<CaptionFormat, FormatCaption>();
  const created: Array<{ id: string; format: CaptionFormat }> = [];

  for (const plan of FORMAT_PLANS) {
    const dedupeKey = socialDedupeKey(productId, plan.platform, plan.format, market);
    if (await prisma.marketingPost.findUnique({ where: { dedupeKey }, select: { id: true } })) continue;
    if (!captions.has(plan.format)) {
      captions.set(plan.format, deps.caption ? await deps.caption(plan.format) : await writeFormatCaption(cost, product, plan.format, locale, settings.brandNotes));
    }
    const cap = captions.get(plan.format)!;
    const scheduledAt = slot(now, plan.dayOffset, settings.postHourTbilisi);
    try {
      const post = await prisma.marketingPost.create({
        data: {
          platform: plan.platform,
          status: 'DRAFT',
          productId,
          weekStart: weekStartTbilisi(scheduledAt),
          scheduledAt,
          angle: plan.angle,
          caption: plan.format === 'STORY' ? cap.hook : cap.caption,
          hashtags: plan.format === 'STORY' ? [] : cap.hashtags,
          hookText: cap.hook,
          productUrl: utmUrl(productId, plan.platform),
          imageUrl: product.imageUrl,
          source: 'PIPELINE',
          pipelineItemId,
          mediaType: plan.format,
          locale,
          dedupeKey,
          visualsStatus: 'PENDING',
          costUsd: 0,
        },
        select: { id: true },
      });
      created.push({ id: post.id, format: plan.format });
    } catch (err) {
      // Another worker (or the CMO queue) took this key between the check and the insert.
      if ((err as { code?: string }).code === 'P2002') continue;
      throw err;
    }
  }
  if (!created.length) return 0;

  let images: Buffer[] | null = null;
  for (const format of [...new Set(created.map((c) => c.format))]) {
    const ids = created.filter((c) => c.format === format).map((c) => c.id);
    try {
      images ??= await productImages(product, deps);
      const items = await buildFormatMedia(product, format, locale, captions.get(format)!.hook, images, deps);
      await prisma.marketingPost.updateMany({ where: { id: { in: ids } }, data: mediaFields(format, items) });
    } catch (err) {
      const message = (err instanceof Error ? err.message : String(err)).slice(0, 400);
      console.error(`[social] ${format} visuals failed for ${productId}:`, message);
      await prisma.marketingPost.updateMany({ where: { id: { in: ids } }, data: { visualsStatus: 'FAILED', visualsError: message } });
    }
  }
  if (cost.usd > 0) await prisma.marketingPost.updateMany({ where: { id: { in: created.map((c) => c.id) } }, data: { costUsd: cost.usd / created.length } });
  console.log(`[social] ${created.length} format draft(s) for product ${productId} ($${cost.usd.toFixed(3)})`);
  return created.length;
}

/** "Regenerate visuals" for one not-yet-approved post (admin button). */
export async function regenerateVisuals(postId: string, deps: VisualDeps = {}): Promise<void> {
  const post = await prisma.marketingPost.findUnique({ where: { id: postId } });
  if (!post || !post.productId) throw new Error('Post or product not found.');
  if (!['DRAFT', 'REJECTED'].includes(post.status)) throw new Error('Only a draft or rejected post can get new visuals.');
  const format = post.mediaType as CaptionFormat;
  if (!['CAROUSEL', 'REEL', 'STORY'].includes(format)) throw new Error('This post has no brand-kit visuals.');
  const product = await prisma.digitalProduct.findUnique({ where: { id: post.productId } });
  if (!product) throw new Error('Product not found.');
  await prisma.marketingPost.update({ where: { id: postId }, data: { visualsStatus: 'PENDING', visualsError: null } });
  try {
    const items = await buildFormatMedia(product, format, post.locale === 'en' ? 'en' : 'ka', post.hookText ?? '', await productImages(product, deps), deps);
    await prisma.marketingPost.update({ where: { id: postId }, data: mediaFields(format, items) });
  } catch (err) {
    const message = (err instanceof Error ? err.message : String(err)).slice(0, 400);
    await prisma.marketingPost.update({ where: { id: postId }, data: { visualsStatus: 'FAILED', visualsError: message } });
    throw err;
  }
}
