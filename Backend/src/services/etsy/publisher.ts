/**
 * Etsy draft listing publisher: one CDC store product -> one Etsy DRAFT
 * listing (never activated here, so no listing fee) with mockups, preview
 * video and the digital files.
 * Exports: publishProductToEtsy, enqueueEtsyPublish, maybeAutoPublishOnApprove,
 * etsyEditUrl, EtsyPublishResult.
 *
 * Idempotent: DigitalProduct.etsyListingId is saved right after the draft is
 * created; a re-run updates that draft (title/description/tags/taxonomy),
 * replaces images by rank (overwrite=true) and re-uploads video and files
 * after deleting the old ones — it never creates a second listing. Studio
 * pipeline items of the product get the Etsy step RUNNING/DONE/FAILED with
 * the editor link. Content: ./listing.ts · files: ./files.ts · HTTP: ./client.ts.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { RunCost } from '../productAgent/ai';
import { resolveProductFileDeliveryUrl } from '../marketplace/productFileDelivery';
import { etsyRequest, EtsyApiError } from './client';
import { packFilesForEtsy } from './files';
import { buildListingText, priceForShop, taxonomyIdFor } from './listing';
import { getEtsyAccessToken } from './oauth';

const MAX_IMAGES = 10;
const MAX_VIDEO_BYTES = 100 * 1024 * 1024; // Etsy: 5–15 s, ≤ 100 MB

export const etsyEditUrl = (listingId: string | number) => `https://www.etsy.com/your/shops/me/listing-editor/edit/${listingId}`;

export interface EtsyPublishResult {
  listingId: string;
  editUrl: string;
  images: number;
  video: 'uploaded' | 'skipped' | 'failed';
  files: number;
  costUsd: number;
  warnings: string[];
}

async function download(url: string, fetchImpl: typeof fetch): Promise<Buffer> {
  const res = await fetchImpl(url);
  if (!res.ok) throw new Error(`Download failed (HTTP ${res.status}) for ${url.split('?')[0]}`);
  return Buffer.from(await res.arrayBuffer());
}

function form(fields: Record<string, string | { buffer: Buffer; name: string; type: string }>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) {
    if (typeof v === 'string') f.append(k, v);
    else f.append(k, new Blob([new Uint8Array(v.buffer)], { type: v.type }), v.name);
  }
  return f;
}

async function setItemsEtsy(productId: string, status: 'RUNNING' | 'DONE' | 'FAILED', info: Record<string, unknown>): Promise<void> {
  const items = await prisma.pipelineItem.findMany({ where: { productId }, select: { id: true, steps: true } });
  for (const it of items) {
    const steps = { ...((it.steps as Record<string, unknown>) ?? {}), etsy: { ...info, at: new Date().toISOString() } };
    await prisma.pipelineItem.update({ where: { id: it.id }, data: { etsyStatus: status, steps: steps as Prisma.InputJsonValue } });
  }
}

export async function publishProductToEtsy(productId: string, deps: { fetchImpl?: typeof fetch } = {}): Promise<EtsyPublishResult> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const product = await prisma.digitalProduct.findUnique({ where: { id: productId } });
  if (!product) throw new Error('Product not found.');
  await setItemsEtsy(productId, 'RUNNING', {});
  const cost = new RunCost();
  const warnings: string[] = [];
  try {
    const { currencyCode } = await getEtsyAccessToken({ fetchImpl: deps.fetchImpl });
    // Reuse the trend brief's tags when the product came from a trending plan.
    const item = await prisma.pipelineItem.findFirst({ where: { productId }, select: { category: true, job: { select: { plan: true } } } });
    const trendTags = ((item?.job?.plan as { trend?: { tags?: string[] } } | undefined)?.trend?.tags ?? []).filter((t) => typeof t === 'string');
    const text = await buildListingText(product, trendTags, cost);
    const taxonomyId = await taxonomyIdFor(item?.category ?? agentCategoryOf(product.category), deps.fetchImpl);
    const price = priceForShop(product.price, currencyCode);

    let listingId = product.etsyListingId;
    if (listingId) {
      try {
        await etsyRequest('PATCH', `/shops/:shop_id/listings/${listingId}`, { json: { title: text.title, description: text.description, tags: text.tags, taxonomy_id: taxonomyId, who_made: 'i_did', when_made: 'made_to_order', is_supply: false, type: 'download' }, fetchImpl: deps.fetchImpl });
      } catch (err) {
        // Draft deleted on Etsy in the meantime: create a new one.
        if (err instanceof EtsyApiError && err.status === 404) listingId = null;
        else throw err;
      }
    }
    if (!listingId) {
      const created = await etsyRequest<{ listing_id: number }>('POST', '/shops/:shop_id/listings', {
        json: {
          quantity: 999,
          title: text.title,
          description: text.description,
          price: price.amount,
          who_made: 'i_did',
          when_made: 'made_to_order',
          taxonomy_id: taxonomyId,
          type: 'download',
          is_supply: false,
          tags: text.tags,
          should_auto_renew: false,
        },
        fetchImpl: deps.fetchImpl,
      });
      listingId = String(created.listing_id);
      await prisma.digitalProduct.update({ where: { id: productId }, data: { etsyListingId: listingId } });
    }

    // Images: cover first, rank 1..10; overwrite replaces the same rank on re-runs.
    const imageUrls = [product.imageUrl, ...product.previewImages].filter(Boolean).slice(0, MAX_IMAGES);
    for (let i = 0; i < imageUrls.length; i++) {
      const buf = await download(imageUrls[i], fetchImpl);
      await etsyRequest('POST', `/shops/:shop_id/listings/${listingId}/images`, {
        form: form({ image: { buffer: buf, name: `image-${i + 1}.jpg`, type: 'image/jpeg' }, rank: String(i + 1), overwrite: 'true', alt_text: text.title.slice(0, 250) }),
        fetchImpl: deps.fetchImpl,
      });
    }

    // Video: portrait preview first; never fails the listing.
    let video: EtsyPublishResult['video'] = 'skipped';
    const videoUrl = product.previewVideoPortraitUrl || (product.previewVideoUrl?.match(/\.mp4(\?|$)/i) ? product.previewVideoUrl : null);
    if (videoUrl) {
      try {
        const buf = await download(videoUrl, fetchImpl);
        if (buf.length > MAX_VIDEO_BYTES) warnings.push('Preview video is over 100 MB — skipped.');
        else {
          const existing = await etsyRequest<{ results?: { video_id: number }[] }>('GET', `/shops/:shop_id/listings/${listingId}/videos`, { fetchImpl: deps.fetchImpl }).catch(() => ({ results: [] }));
          for (const v of existing.results ?? []) await etsyRequest('DELETE', `/shops/:shop_id/listings/${listingId}/videos/${v.video_id}`, { fetchImpl: deps.fetchImpl });
          await etsyRequest('POST', `/shops/:shop_id/listings/${listingId}/videos`, { form: form({ video: { buffer: buf, name: 'preview.mp4', type: 'video/mp4' }, name: 'preview.mp4' }), fetchImpl: deps.fetchImpl });
          video = 'uploaded';
        }
      } catch (err) {
        video = 'failed';
        warnings.push(`Video upload failed: ${err instanceof Error ? err.message.slice(0, 200) : err}`);
      }
    }

    // Digital files: ZIP part(s) within Etsy's 5 files x 20 MB.
    const sources = [{ url: product.fileUrl, name: product.fileName || 'file' }, ...((product.additionalFiles as { url: string; name: string }[] | null) ?? [])];
    const files = [];
    for (const s of sources) files.push({ name: s.name, buffer: await download(await resolveProductFileDeliveryUrl(s.url), fetchImpl) });
    const base = (product.titleEn || product.title).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'cdc-studio';
    const parts = await packFilesForEtsy(files, base);
    const old = await etsyRequest<{ results?: { listing_file_id: number }[] }>('GET', `/shops/:shop_id/listings/${listingId}/files`, { fetchImpl: deps.fetchImpl }).catch(() => ({ results: [] }));
    for (const f of old.results ?? []) await etsyRequest('DELETE', `/shops/:shop_id/listings/${listingId}/files/${f.listing_file_id}`, { fetchImpl: deps.fetchImpl });
    for (let i = 0; i < parts.length; i++) {
      await etsyRequest('POST', `/shops/:shop_id/listings/${listingId}/files`, { form: form({ file: { buffer: parts[i].buffer, name: parts[i].name, type: 'application/zip' }, name: parts[i].name, rank: String(i + 1) }), fetchImpl: deps.fetchImpl });
    }

    await prisma.digitalProduct.update({ where: { id: productId }, data: { etsySyncedAt: new Date(), etsyError: null } });
    const result: EtsyPublishResult = { listingId, editUrl: etsyEditUrl(listingId), images: imageUrls.length, video, files: parts.length, costUsd: cost.usd, warnings };
    await setItemsEtsy(productId, 'DONE', { listingId, editUrl: result.editUrl, images: result.images, video, files: result.files, warnings });
    console.log(`[etsy] product ${productId} -> draft ${listingId} (${result.images} images, video ${video}, ${result.files} file part(s))`);
    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await prisma.digitalProduct.update({ where: { id: productId }, data: { etsyError: message.slice(0, 1000) } }).catch(() => undefined);
    await setItemsEtsy(productId, 'FAILED', { error: message.slice(0, 500), listingId: (await prisma.digitalProduct.findUnique({ where: { id: productId }, select: { etsyListingId: true } }))?.etsyListingId ?? null });
    console.error(`[etsy] publish ${productId} failed:`, message);
    throw err;
  }
}

// Store category key -> agent category (taxonomy table is keyed by agent category).
function agentCategoryOf(storeCategory: string): string {
  const map: Record<string, string> = { 'wall-art': 'PRINTS', coloring: 'COLORING_BOOK', planners: 'PLANNERS', 'cv-career': 'CV_TEMPLATES', invitations: 'INVITATIONS', education: 'EXAM_PREP', 'design-business': 'BUSINESS_TEMPLATES' };
  return map[storeCategory] ?? 'PRINTS';
}

// One publish at a time per instance (big downloads/uploads, Etsy QPS).
let chain: Promise<unknown> = Promise.resolve();
export function enqueueEtsyPublish(productId: string): Promise<EtsyPublishResult | null> {
  const p = chain.then(() => publishProductToEtsy(productId)).catch(() => null);
  chain = p;
  return p;
}

/** Called after an admin approves a product: publishes agent-made products when auto-publish is on. */
export async function maybeAutoPublishOnApprove(productId: string): Promise<boolean> {
  const [conn, product] = await Promise.all([
    prisma.etsyConnection.findFirst({ select: { autoPublishOnApprove: true } }),
    prisma.digitalProduct.findUnique({ where: { id: productId }, select: { createdByAgent: true } }),
  ]);
  if (!conn?.autoPublishOnApprove || !product?.createdByAgent) return false;
  void enqueueEtsyPublish(productId);
  return true;
}
