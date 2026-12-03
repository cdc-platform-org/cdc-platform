/**
 * Autonomous CMO campaigns: plans the drip calendar per market and runs the
 * delivery queue. Owner rule: NOTHING is published without an explicit
 * per-post approval. Every task that would publish is created as
 * PENDING_APPROVAL together with a mirrored MarketingPost DRAFT (source CMO)
 * that shows up in the marketing planner's approval UI; approving that post
 * (social/publisher.ts onPostApproved) moves the task to SCHEDULED, and the
 * queue re-checks the post is APPROVED before every provider call.
 * MarketingPost.dedupeKey (social/dedupe.ts) is shared with the PR 85
 * publisher, so the two can never post the same product/format/stage twice.
 */
import { randomUUID } from 'crypto';
import { DigitalProduct, Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { etsyRequest } from '../etsy/client';
import { buildMarketingAssets, downloadImage, MarketingAssets } from './media';
import { destination, dripCalendar, MARKETS, Market, Channel, Format } from './schedule';
import { pinterestBoard, publishContent, PublishPayload } from './channels';
import { claimJob, finishJob } from './queue';
import { cmoEnabled } from './config';
import { socialDedupeKey, SocialFormat } from '../social/dedupe';
import { weekStartTbilisi } from '../marketingPlanner/settings';
import { pairedPrintCopy } from '../productAgent/formats/printCopy';

export { cmoEnabled } from './config';
const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;

export function campaignCaption(product: Pick<DigitalProduct, 'title' | 'titleEn'>, market: Market, stage: string, link: string): string {
  const ka = market === 'GE';
  const title = pairedPrintCopy(ka ? product.title : product.titleEn || 'Discover this digital product from CDC Studio', 180, ka ? 'ka' : 'en');
  const hooks: Record<string, [string, string]> = {
    LAUNCH: ['ახალი იდეა თქვენი სივრცისთვის', 'A fresh idea for your space'],
    VIDEO_REACH: ['ერთი იდეა — 12 წამში.', 'Your next creative idea in 12 seconds.'],
    EDUCATION: ['დიზაინის რჩევა: ჩარჩოს ფერი ოთახის ერთ აქცენტს შეუხამეთ; ზომები პროდუქტში გადაამოწმეთ.', 'Design tip: echo one room accent in your frame; check the listing for included sizes.'],
    REMINDER: ['შეინახეთ მომავალი პროექტისთვის — დეტალები ბმულზეა.', 'Save this for your next project — explore the details below.'],
  };
  const hook = (hooks[stage] || hooks.LAUNCH)[ka ? 0 : 1];
  return `${hook}\n\n${title}\n\n${ka ? 'ბმულის მისაღებად დაწერეთ LINK ან „ფასი“.' : 'Comment LINK or PRINT for the product link.'}\n${link}\n\n${ka ? '#CDCStudio #დიზაინი #ციფრულიპროდუქტი' : '#CDCStudio #DigitalDownload #CreativeLiving'}`;
}

export async function listingIsActive(id: string): Promise<boolean> {
  const listing = await etsyRequest<{ state: string }>('GET', `/listings/${id}`);
  return listing.state === 'active';
}

export interface CampaignDependencies {
  assets?: (images: Buffer[], locale: 'ka' | 'en') => Promise<MarketingAssets>;
  download?: typeof downloadImage;
  activeListing?: typeof listingIsActive;
}

export async function planProductCampaigns(productId: string, now = new Date(), deps: CampaignDependencies = {}): Promise<number> {
  if (!cmoEnabled()) return 0;
  const product = await prisma.digitalProduct.findUnique({ where: { id: productId } });
  if (!product || product.status !== 'APPROVED' || !product.createdByAgent) return 0;
  // Studio-only; approving another seller's product never enrolls it.
  if (!await prisma.pipelineItem.findFirst({ where: { productId }, select: { id: true } })) return 0;
  const lock = `plan:${productId}`;
  const prior = await prisma.cmoCampaign.findMany({ where: { productId } });
  const markets = (Object.keys(MARKETS) as Market[]).filter(m => !prior.some(p => p.market === m && ['READY', 'PAUSED'].includes(p.status)));
  if (!markets.length) return 0;
  // Stable per-product lock also covers international markets connected later.
  const key = lock;
  if (!await claimJob(key, true, true)) return 0;
  let made = 0;
  let preparationFailed = false;
  try {
    const cached = new Map<'ka' | 'en', MarketingAssets>();
    for (const existing of prior) {
      const assets = existing.assets as unknown as MarketingAssets;
      if (assets.locale && assets.carousel?.length) cached.set(assets.locale, assets);
    }
    for (const market of markets) {
      const link = destination(productId, product.etsyListingId, market);
      if (!link) continue;
      if (market !== 'GE' && !await (deps.activeListing || listingIsActive)(product.etsyListingId!)) continue;
      const campaign = await prisma.cmoCampaign.upsert({ where: { productId_market: { productId, market } },
        create: { productId, market, destination: link }, update: { status: 'PREPARING', error: null, destination: link } });
      try {
        const locale = MARKETS[market].locale;
        let assets = cached.get(locale);
        if (!assets) {
          const urls = [...new Set([...product.previewImages.slice(0, 2), product.imageUrl].filter(Boolean))].slice(0, 3);
          const images: Buffer[] = [];
          for (const url of urls) images.push(await (deps.download || downloadImage)(url));
          assets = deps.assets ? await deps.assets(images, locale) : await buildMarketingAssets(images, true, locale, product);
          cached.set(locale, assets);
        }
        const tasks: Prisma.CmoTaskCreateManyInput[] = [];
        const calendar = dripCalendar(market, now);
        const title = pairedPrintCopy(market === 'GE' ? product.title : product.titleEn || 'CDC Studio digital product', Infinity, locale);
        for (const slot of calendar) {
          for (const channel of ['FACEBOOK', 'INSTAGRAM'] as const) {
            const images = slot.format === 'CAROUSEL' ? assets.carousel : [slot.stage === 'EDUCATION' ? assets.education : assets.reminder];
            const payload: PublishPayload = { title, link, caption: campaignCaption(product, market, slot.stage, link), images,
              ...(slot.format === 'REEL' ? { video: assets.reel } : {}) };
            tasks.push({ campaignId: campaign.id, stage: slot.stage, channel, format: slot.format,
              scheduledAt: slot.scheduledAt, payload: json(payload),
              ...(slot.format === 'REEL' && !assets.reel ? { status: 'FAILED', error: '12-second Reel derivative is missing.' } : {}) });
          }
        }
        for (const channel of ['INSTAGRAM', 'FACEBOOK'] as const) tasks.push({ campaignId: campaign.id, stage: 'LAUNCH_STORY', channel,
          format: 'STORY', scheduledAt: calendar[0].scheduledAt,
          payload: json({ title, link, caption: campaignCaption(product, market, 'LAUNCH', link), images: [assets.story] }) });
        tasks.push({ campaignId: campaign.id, stage: 'LAUNCH_PIN', channel: 'PINTEREST', format: 'PIN', scheduledAt: calendar[0].scheduledAt,
          payload: json({ title, link, caption: campaignCaption(product, market, 'LAUNCH', link), images: [assets.pin], boardId: pinterestBoard(product.category, market) }) });
        const { posts, tasks: gated } = await mirrorAsDrafts(tasks, product.id, market, MARKETS[market].locale);
        await prisma.$transaction([
          prisma.marketingPost.createMany({ data: posts }),
          prisma.cmoTask.createMany({ data: gated, skipDuplicates: true }),
          prisma.cmoCampaign.update({ where: { id: campaign.id }, data: { status: 'READY', assets: json(assets) } }),
        ]);
        made++;
      } catch {
        preparationFailed = true;
        await prisma.cmoCampaign.update({ where: { id: campaign.id }, data: { status: 'FAILED_PREPARATION', error: 'Media or campaign preparation failed. Check media storage and ffmpeg configuration.' } });
      }
    }
    // No permanently completed lock while an international listing is still missing/inactive.
    await finishJob(key, preparationFailed || made !== markets.length ? 'Some markets are awaiting media or an active Etsy listing.' : undefined);
    return made;
  } catch {
    await finishJob(key, 'Campaign planning failed.');
    return made;
  }
}

const ANGLES: Record<string, string> = {
  LAUNCH: 'CMO launch carousel',
  LAUNCH_STORY: 'CMO launch story',
  LAUNCH_PIN: 'CMO launch Pin',
  VIDEO_REACH: 'CMO reach Reel',
  EDUCATION: 'CMO design tip',
  REMINDER: 'CMO reminder',
};

/**
 * Gives every task a MarketingPost DRAFT (the approval unit) and the shared
 * dedupe key. A task whose key is already taken (e.g. the PR 85 publisher
 * drafted the same product/format) is kept as SKIPPED without a post, so it
 * can never publish a duplicate.
 */
export async function mirrorAsDrafts(tasks: Prisma.CmoTaskCreateManyInput[], productId: string, market: Market, locale: 'ka' | 'en') {
  const keyed = tasks.map((t) => ({ task: t, key: socialDedupeKey(productId, t.channel, t.format as SocialFormat, market, t.stage) }));
  const existing = await prisma.marketingPost.findMany({ where: { dedupeKey: { in: keyed.map((k) => k.key) } }, select: { id: true, dedupeKey: true } });
  const taken = new Map(existing.map((p) => [p.dedupeKey!, p.id]));
  const posts: Prisma.MarketingPostCreateManyInput[] = [];
  const out: Prisma.CmoTaskCreateManyInput[] = [];
  for (const { task, key } of keyed) {
    if (task.status === 'FAILED') {
      out.push(task);
      continue;
    }
    const other = taken.get(key);
    if (other) {
      out.push({ ...task, status: 'SKIPPED', error: `Already drafted as social post ${other}; not posted twice.` });
      continue;
    }
    const payload = task.payload as unknown as PublishPayload;
    const id = randomUUID();
    const scheduledAt = new Date(task.scheduledAt);
    posts.push({
      id, platform: task.channel, status: 'DRAFT', productId, weekStart: weekStartTbilisi(scheduledAt), scheduledAt,
      angle: `${ANGLES[task.stage] ?? task.stage} (${market})`, caption: payload.caption, hashtags: [], productUrl: payload.link,
      imageUrl: payload.images[0] ?? null, source: 'CMO', mediaType: task.format, mediaUrls: payload.images,
      videoUrl: payload.video ?? null, locale, dedupeKey: key, visualsStatus: 'READY',
    });
    taken.set(key, id);
    out.push({ ...task, status: 'PENDING_APPROVAL', marketingPostId: id });
  }
  return { posts, tasks: out };
}

export async function discoverApprovedProducts(now = new Date()): Promise<number> {
  if (!cmoEnabled()) return 0;
  // Scan pipeline IDs rather than modifying the existing approval routes or generation runner.
  const items = await prisma.pipelineItem.findMany({ where: { productId: { not: null } }, distinct: ['productId'],
    orderBy: { createdAt: 'desc' }, select: { productId: true } });
  let count = 0;
  for (const item of items) {
    if (item.productId) count += await planProductCampaigns(item.productId, now);
    if (count >= 3) break; // one complete three-market product per discovery tick
  }
  return count;
}

export async function runCampaignQueue(now = new Date(), publish = publishContent): Promise<{ published: number; skipped: number }> {
  const result = { published: 0, skipped: 0 };
  if (!cmoEnabled()) return result;
  // Only tasks whose mirrored post an admin APPROVED; tasks without a post never publish.
  const approved = { status: 'APPROVED' };
  const due = await prisma.cmoTask.findMany({ where: { status: 'SCHEDULED', scheduledAt: { lte: now }, campaign: { status: 'READY' }, marketingPost: approved },
    orderBy: { scheduledAt: 'asc' }, take: 4, include: { campaign: true } });
  for (const task of due) {
    const claimed = await prisma.cmoTask.updateMany({ where: { id: task.id, status: 'SCHEDULED', campaign: { status: 'READY' }, marketingPost: approved },
      data: { status: 'PUBLISHING', startedAt: now } });
    if (!claimed.count) continue;
    let externalWriteStarted = false;
    try {
      // Re-read the approval right before the provider call (it may have been withdrawn since the claim).
      const post = task.marketingPostId ? await prisma.marketingPost.findUnique({ where: { id: task.marketingPostId } }) : null;
      if (!post || post.status !== 'APPROVED') {
        await prisma.cmoTask.update({ where: { id: task.id }, data: { status: 'PENDING_APPROVAL', error: 'Waiting for per-post approval.' } });
        continue;
      }
      const product = await prisma.digitalProduct.findUnique({ where: { id: task.campaign.productId } });
      if (!product || product.status !== 'APPROVED') {
        await prisma.cmoTask.update({ where: { id: task.id }, data: { status: 'SKIPPED', error: 'Product approval was withdrawn.' } });
        result.skipped++;
        continue;
      }
      if (task.campaign.market !== 'GE' && (destination(product.id, product.etsyListingId, task.campaign.market as Market) !== task.campaign.destination
        || !product.etsyListingId || !await listingIsActive(product.etsyListingId))) {
        await prisma.cmoTask.update({ where: { id: task.id }, data: { status: 'BLOCKED', error: 'An active Etsy listing is required.' } });
        continue;
      }
      if (task.format === 'STORY' && now.getTime() - task.scheduledAt.getTime() > 86400000) {
        await prisma.cmoTask.update({ where: { id: task.id }, data: { status: 'SKIPPED', error: 'Launch Story is more than 24 hours overdue.' } });
        result.skipped++;
        continue;
      }
      externalWriteStarted = true;
      // The admin may have edited the caption in the planner: the approved text wins.
      const payload = { ...(task.payload as unknown as PublishPayload), caption: post.caption };
      const delivery = await publish(task.channel as Channel, task.format as Format, payload);
      await prisma.cmoTask.update({ where: { id: task.id }, data: delivery.status === 'PUBLISHED'
        ? { status: 'PUBLISHED', externalId: delivery.id, publishedAt: new Date(), error: null }
        : { status: 'SKIPPED', error: delivery.reason } });
      await prisma.marketingPost.update({ where: { id: post.id }, data: delivery.status === 'PUBLISHED'
        ? { status: 'PUBLISHED', publishStatus: 'PUBLISHED', publishedAt: new Date(), externalPostId: delivery.id, publishError: null }
        : { publishStatus: 'FAILED', publishError: delivery.reason } });
      if (delivery.status === 'PUBLISHED') result.published++; else result.skipped++;
    } catch {
      const error = externalWriteStarted ? 'Delivery outcome is uncertain. Reconcile with provider before retrying.' : 'Pre-delivery validation failed.';
      await prisma.cmoTask.update({ where: { id: task.id }, data: { status: externalWriteStarted ? 'UNKNOWN' : 'FAILED', error } });
      if (task.marketingPostId) await prisma.marketingPost.update({ where: { id: task.marketingPostId }, data: { publishStatus: 'FAILED', publishError: error } }).catch(() => undefined);
    }
  }
  return result;
}
