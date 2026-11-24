/** 48-hour snapshots. Missing/unsupported provider metrics remain null, never fabricated zeroes. */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { etsyRequest } from '../etsy/client';
import { graph } from './channels';
import { cmoEnabled } from './config';
import { claimJob, finishJob } from './queue';

export const ANALYTICS_INTERVAL = 48 * 3600000;
export const analyticsBucket = (now: Date) => String(Math.floor(now.getTime() / ANALYTICS_INTERVAL));
export interface Metrics {
  reach?: number | null; engagement?: number | null; saves?: number | null; linkClicks?: number | null;
  views?: number | null; favorites?: number | null; orders?: number | null;
  unavailable: Record<string, string>; window?: string;
}
const numeric = (v: unknown): number | null => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;

export function insightValue(data: unknown): number | null {
  const item = (data as { data?: { values?: { value?: unknown }[]; total_value?: { value?: unknown } }[] })?.data?.[0];
  return numeric(item?.total_value?.value ?? item?.values?.[0]?.value);
}

export async function collectMetaMetrics(channel: string, externalId: string, format: string, fetchImpl?: typeof fetch): Promise<Metrics> {
  const metrics: Metrics = { reach: null, engagement: null, saves: null, linkClicks: null, unavailable: {}, window: 'lifetime' };
  const instagram = channel === 'INSTAGRAM';
  const mapping = instagram
    ? { reach: 'reach', engagement: 'total_interactions', ...(format !== 'STORY' ? { saves: 'saved' } : { linkClicks: 'link_clicks' }) }
    : { reach: process.env.CMO_FB_REACH_METRIC || 'post_total_media_view_unique' };
  for (const [name, metric] of Object.entries(mapping)) {
    try {
      const response = await graph('GET', `/${externalId}/insights`, { metric, ...(instagram ? {} : { period: 'lifetime' }) }, fetchImpl);
      const value = insightValue(response);
      Object.assign(metrics, { [name]: value });
      if (value === null) metrics.unavailable[name] = 'Provider returned no metric.';
    } catch { metrics.unavailable[name] = 'Metric unavailable, unsupported, or permission missing.'; }
  }
  if (!instagram) {
    try {
      const counts = await graph<{ reactions?: { summary?: { total_count?: number } }; comments?: { summary?: { total_count?: number } }; shares?: { count?: number } }>(
        'GET', `/${externalId}`, { fields: 'reactions.limit(0).summary(true),comments.limit(0).summary(true),shares' }, fetchImpl);
      const reactions = numeric(counts.reactions?.summary?.total_count);
      const comments = numeric(counts.comments?.summary?.total_count);
      if (reactions !== null && comments !== null) metrics.engagement = reactions + comments + (numeric(counts.shares?.count) || 0);
      else metrics.unavailable.engagement = 'Reaction or comment count not returned.';
    } catch { metrics.unavailable.engagement = 'Post interaction counts unavailable.'; }
    try {
      const result = await graph<{ data?: { values?: { value?: Record<string, number> }[] }[] }>('GET', `/${externalId}/insights`, { metric: 'post_clicks_by_type', period: 'lifetime' }, fetchImpl);
      metrics.linkClicks = numeric(result.data?.[0]?.values?.[0]?.value?.['link clicks']);
      if (metrics.linkClicks === null) metrics.unavailable.linkClicks = 'Provider returned no link click metric.';
    } catch { metrics.unavailable.linkClicks = 'Link clicks unavailable.'; }
    metrics.unavailable.saves = 'Facebook does not expose a comparable post save metric here.';
  } else if (format !== 'STORY') metrics.unavailable.linkClicks = 'Feed captions and Reels do not expose Story link clicks.';
  return metrics;
}

interface Receipt { receipt_id: number; is_paid: boolean; is_canceled?: boolean; transactions?: { listing_id: number }[] }
export async function collectEtsyOrders(now: Date, request = etsyRequest): Promise<{ orders: Map<string, number>; complete: boolean; reason?: string }> {
  const connection = await prisma.etsyConnection.findFirst();
  if (!connection?.scopes.split(/\s+/).includes('transactions_r')) return { orders: new Map(), complete: false, reason: 'Etsy transactions_r requires reconnecting with the analytics scope.' };
  const receipts = new Map<string, Set<number>>();
  const since = Math.floor((now.getTime() - ANALYTICS_INTERVAL) / 1000);
  const until = Math.floor(now.getTime() / 1000);
  try {
    for (let offset = 0; offset < 5000; offset += 100) {
      const page = await request<{ count: number; results: Receipt[] }>('GET', `/shops/:shop_id/receipts?limit=100&offset=${offset}&min_created=${since}&max_created=${until}&was_paid=true&was_canceled=false`);
      for (const receipt of page.results) {
        if (!receipt.is_paid || receipt.is_canceled) continue;
        for (const transaction of receipt.transactions || []) {
          const id = String(transaction.listing_id);
          const ids = receipts.get(id) || new Set<number>();
          ids.add(receipt.receipt_id);
          receipts.set(id, ids);
        }
      }
      if (offset + page.results.length >= page.count) return { orders: new Map([...receipts].map(([id, ids]) => [id, ids.size])), complete: true };
      if (!page.results.length) break;
    }
    return { orders: new Map(), complete: false, reason: 'Receipt pagination incomplete; order counts withheld.' };
  } catch { return { orders: new Map(), complete: false, reason: 'Etsy receipts unavailable.' }; }
}

export async function runPerformanceCollection(now = new Date()): Promise<string> {
  if (!cmoEnabled()) return 'disabled';
  const bucket = analyticsBucket(now);
  const key = `analytics:${bucket}`;
  if (!await claimJob(key, true)) return 'already collected';
  try {
    const cutoff = new Date(now.getTime() - 30 * 86400000);
    const tasks = await prisma.cmoTask.findMany({ where: { status: 'PUBLISHED', externalId: { not: null },
      publishedAt: { gte: cutoff }, format: { not: 'STORY' }, channel: { in: ['INSTAGRAM', 'FACEBOOK'] } }, include: { campaign: true } });
    const legacy = await prisma.marketingPost.findMany({ where: { status: 'PUBLISHED', externalPostId: { not: null },
      productId: { not: null }, publishedAt: { gte: cutoff } } });
    const rows = [...tasks.map(t => ({ source: t.channel, externalId: t.externalId!, productId: t.campaign.productId, format: t.format })),
      ...legacy.map(t => ({ source: t.platform, externalId: t.externalPostId!, productId: t.productId!, format: t.mediaType }))];
    for (const row of rows) {
      const where = { source_externalId_bucket: { source: row.source, externalId: row.externalId, bucket } };
      if (await prisma.cmoMetricSnapshot.findUnique({ where })) continue;
      const metrics = await collectMetaMetrics(row.source, row.externalId, row.format);
      await prisma.cmoMetricSnapshot.createMany({ data: [{ source: row.source, externalId: row.externalId,
        productId: row.productId, bucket, metrics: metrics as unknown as Prisma.InputJsonValue, collectedAt: now }], skipDuplicates: true });
    }
    const products = await prisma.digitalProduct.findMany({ where: { createdByAgent: true, etsyListingId: { not: null }, status: 'APPROVED' }, take: 500 });
    const orders = products.length ? await collectEtsyOrders(now) : { orders: new Map<string, number>(), complete: false, reason: 'No Etsy products.' };
    for (const product of products) {
      const externalId = product.etsyListingId!;
      const where = { source_externalId_bucket: { source: 'ETSY', externalId, bucket } };
      if (await prisma.cmoMetricSnapshot.findUnique({ where })) continue;
      const metrics: Metrics = { views: null, favorites: null, orders: orders.complete ? orders.orders.get(externalId) || 0 : null,
        unavailable: {}, window: 'views/favorites: lifetime if provided; orders: preceding 48h (paid, not canceled)' };
      if (!orders.complete) metrics.unavailable.orders = orders.reason || 'Orders unavailable.';
      try {
        const listing = await etsyRequest<{ views?: number; num_favorers?: number }>('GET', `/listings/${externalId}`);
        metrics.views = numeric(listing.views);
        metrics.favorites = numeric(listing.num_favorers);
        if (metrics.views === null) metrics.unavailable.views = 'Etsy API does not provide listing views for this response.';
      } catch { metrics.unavailable.listing = 'Etsy listing metrics unavailable.'; }
      await prisma.cmoMetricSnapshot.createMany({ data: [{ source: 'ETSY', externalId, productId: product.id, bucket,
        metrics: metrics as unknown as Prisma.InputJsonValue, collectedAt: now }], skipDuplicates: true });
    }
    await finishJob(key);
    return 'collected';
  } catch {
    await finishJob(key, 'Analytics collection failed. Successful snapshots are retained for retry.');
    return 'failed';
  }
}

/** Story insights expire after 24 hours, so preserve them hourly alongside the 48-hour job. */
export async function collectLiveStoryMetrics(now = new Date()): Promise<string> {
  if (!cmoEnabled()) return 'disabled';
  const bucket = `story:${Math.floor(now.getTime() / 3600000)}`;
  const key = `analytics:${bucket}`;
  if (!await claimJob(key, true)) return 'already collected';
  try {
    const tasks = await prisma.cmoTask.findMany({ where: { status: 'PUBLISHED', format: 'STORY', externalId: { not: null },
      publishedAt: { gte: new Date(now.getTime() - 23 * 3600000) } }, include: { campaign: true } });
    for (const task of tasks) {
      const metrics = await collectMetaMetrics(task.channel, task.externalId!, 'STORY');
      if (!Object.values(metrics).some(value => typeof value === 'number')) continue;
      await prisma.cmoMetricSnapshot.createMany({ data: [{ source: task.channel, externalId: task.externalId!, productId: task.campaign.productId,
        bucket, metrics: metrics as unknown as Prisma.InputJsonValue, collectedAt: now }], skipDuplicates: true });
    }
    await finishJob(key);
    return 'collected';
  } catch { await finishJob(key, 'Live Story insights collection failed.'); return 'failed'; }
}

/** Latest cumulative snapshot per external object, not a sum of overlapping lifetime snapshots. */
export async function performanceFeedback(category?: string): Promise<string[]> {
  if (!cmoEnabled()) return [];
  const products = await prisma.digitalProduct.findMany({ where: { createdByAgent: true, status: 'APPROVED', ...(category ? { category } : {}) }, select: { id: true, title: true, titleEn: true }, take: 500 });
  const names = new Map(products.map(p => [p.id, (p.titleEn || p.title).slice(0, 120)]));
  if (!products.length) return [];
  const snapshots = await prisma.cmoMetricSnapshot.findMany({ where: { productId: { in: [...names.keys()] }, collectedAt: { gte: new Date(Date.now() - 30 * 86400000) } },
    distinct: ['source', 'externalId'], orderBy: { collectedAt: 'desc' }, take: 1000 });
  return snapshots.map(row => {
    const m = row.metrics as unknown as Metrics;
    const values = Object.entries(m).filter(([key, value]) => key !== 'unavailable' && key !== 'window' && typeof value === 'number');
    const score = (m.saves || 0) * 2 + (m.linkClicks || 0) * 3 + (m.orders || 0) * 10 + (m.engagement || 0);
    return { score, line: values.length ? `${names.get(row.productId)} (${row.source}, ${row.collectedAt.toISOString().slice(0, 10)}): ${values.map(([k, v]) => `${k}=${v}`).join(', ')}. Window: ${m.window || 'provider lifetime'}. Observational; no causal attribution to social posts.` : '' };
  }).filter(row => row.line).sort((a, b) => b.score - a.score).slice(0, 10).map(row => row.line);
}
