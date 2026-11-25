/**
 * Etsy draft listing publisher: one CDC store product -> one Etsy DRAFT
 * listing (never activated here, so no listing fee) with mockups, preview
 * video and the digital files.
 * Exports: publishProductToEtsy, enqueueEtsyPublish, maybeAutoPublishOnApprove,
 * etsyEditUrl, EtsyPublishResult.
 *
 * English only: uploads nothing but the product's locale-"en" asset set
 * (DigitalProduct.etsyAssets, productAgent/formats/etsyAssets.ts) after the
 * Georgian guardrail (./guard.ts) passes. Bundles over Etsy's limits (5
 * files / 20 MB each / 100 MB) are never compressed or cut: the buyer gets
 * CDC_Studio_Download_Access.pdf with a portal link (./portal.ts) plus the
 * small files that fit. Price: ./listing.ts etsyPriceUsd.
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
import { buildListingText, etsyPriceUsd, priceForShop, taxonomyIdFor } from './listing';
import { getEtsyAccessToken } from './oauth';
import { EtsyGuardError, guardFiles, guardImagesVision, guardListingText } from './guard';
import { ensureStudioPortal } from './portal';
import { ACCESS_PDF_NAME, buildAccessPdf } from './accessPdf';
import { rebuildEtsyAssets } from './rebuildAssets';
import type { EtsyAssetManifest } from '../productAgent/publish';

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
  priceUsd: number;
  portalUrl: string | null;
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

export const ETSY_FILE_LIMITS = { maxFiles: 5, maxFileBytes: 20 * 1024 * 1024, maxTotalBytes: 100 * 1024 * 1024 };

/** Which files go straight to Etsy; the rest are reached through the portal (access PDF). */
export function planEtsyFiles(files: Array<{ name: string; bytes: number }>, opts: { alwaysPortal: boolean; accessPdfBytes?: number }): { direct: number[]; portal: boolean } {
  const L = ETSY_FILE_LIMITS;
  const fits = files.length <= L.maxFiles && files.every((f) => f.bytes <= L.maxFileBytes) && files.reduce((s, f) => s + f.bytes, 0) <= L.maxTotalBytes;
  if (fits && !opts.alwaysPortal) return { direct: files.map((_, i) => i), portal: false };
  // Always-portal mode: the access PDF + only the English size guide.
  if (opts.alwaysPortal) {
    const guide = files.findIndex((f) => /^Printing-and-Size-Guide\.pdf$/i.test(f.name) && f.bytes <= L.maxFileBytes);
    return { direct: guide >= 0 ? [guide] : [], portal: true };
  }
  // Portal: the access PDF first, then the small files that still fit.
  const direct: number[] = [];
  let total = opts.accessPdfBytes ?? 600_000;
  const order = files.map((f, i) => ({ ...f, i })).sort((a, b) => a.bytes - b.bytes);
  for (const f of order) {
    if (direct.length + 1 >= L.maxFiles) break;
    if (f.bytes > L.maxFileBytes || total + f.bytes > L.maxTotalBytes) continue;
    direct.push(f.i);
    total += f.bytes;
  }
  return { direct: direct.sort((a, b) => a - b), portal: true };
}

function manifestOf(product: { etsyAssets: unknown }): EtsyAssetManifest | null {
  const m = product.etsyAssets as EtsyAssetManifest | null;
  return m && m.locale === 'en' && Array.isArray(m.images) && Array.isArray(m.files) ? m : null;
}

export async function publishProductToEtsy(productId: string, deps: { fetchImpl?: typeof fetch; skipVision?: boolean } = {}): Promise<EtsyPublishResult> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const product = await prisma.digitalProduct.findUnique({ where: { id: productId } });
  if (!product) throw new Error('Product not found.');
  await setItemsEtsy(productId, 'RUNNING', {});
  const cost = new RunCost();
  const warnings: string[] = [];
  try {
    // Only the English (locale en) asset set may go to Etsy.
    const manifest = manifestOf(product);
    if (!manifest) throw new EtsyGuardError('ამ პროდუქტს ინგლისური (Etsy) ფაილები ჯერ არ აქვს — დააჭირე „Etsy draft-ის განახლება“, რომ ინგლისური ვერსია აიწყოს.');
    if (!manifest.images.length) throw new EtsyGuardError('ინგლისური (Etsy) სურათები არ არის.');
    const conn = await prisma.etsyConnection.findFirst({ select: { alwaysUsePortal: true } });
    const { currencyCode } = await getEtsyAccessToken({ fetchImpl: deps.fetchImpl });
    const item = await prisma.pipelineItem.findFirst({ where: { productId }, select: { category: true, job: { select: { plan: true } } } });
    const trend = (item?.job?.plan as { trend?: { tags?: string[]; priceUsd?: { min: number; max: number } } } | undefined)?.trend;
    const trendTags = (trend?.tags ?? []).filter((t) => typeof t === 'string');
    const category = item?.category ?? agentCategoryOf(product.category);
    const text = await buildListingText(product, trendTags, cost);
    const usd = etsyPriceUsd({ category, priceTetri: product.price, trendUsd: trend?.priceUsd ?? null });
    const price = priceForShop(usd, currencyCode);

    // Files and images, downloaded first so every check runs before Etsy is touched.
    const files: Array<{ name: string; buffer: Buffer; bytes: number }> = [];
    for (const f of manifest.files) {
      const buffer = await download(await resolveProductFileDeliveryUrl(f.url), fetchImpl);
      files.push({ name: f.name, buffer, bytes: buffer.length });
    }
    const images: Buffer[] = [];
    for (const url of manifest.images.slice(0, MAX_IMAGES)) images.push(await download(url, fetchImpl));

    // Guardrail: Georgian anywhere in text, names or rendered strings -> stop.
    guardListingText({ title: text.title, description: text.description, tags: text.tags, fileNames: files.map((f) => f.name), texts: manifest.texts ?? [] });
    await guardFiles(files);
    if (!deps.skipVision) await guardImagesVision(images.slice(0, 3));

    // Etsy limits: direct files when they fit, else the access PDF (+ small files).
    // Default (and for rows without the column yet): always use the portal.
    const plan = planEtsyFiles(files, { alwaysPortal: conn?.alwaysUsePortal ?? true });
    const upload: Array<{ name: string; buffer: Buffer; type: string }> = [];
    let portalLink: string | null = null;
    if (plan.portal) {
      const portal = await ensureStudioPortal(product);
      portalLink = portal.url;
      const pdf = await buildAccessPdf({ title: text.title, url: portal.url, image: images[0], fileCount: files.length, totalMb: files.reduce((s, f) => s + f.bytes, 0) / 1048576 });
      upload.push({ name: ACCESS_PDF_NAME, buffer: pdf, type: 'application/pdf' });
    }
    for (const i of plan.direct) upload.push({ name: files[i].name, buffer: files[i].buffer, type: mimeOf(files[i].name) });

    let listingId = product.etsyListingId;
    const fields = { title: text.title, description: text.description, tags: text.tags, who_made: 'i_did', when_made: 'made_to_order', is_supply: false, type: 'download' };
    if (listingId) {
      try {
        await etsyRequest('PATCH', `/shops/:shop_id/listings/${listingId}`, { json: { ...fields, taxonomy_id: await taxonomyIdFor(category, deps.fetchImpl) }, fetchImpl: deps.fetchImpl });
        // Price lives in the listing inventory; a failure here keeps the old price.
        await updateDraftPrice(listingId, price.amount, deps.fetchImpl).catch((err) => warnings.push(`Price not updated: ${err instanceof Error ? err.message.slice(0, 120) : err}`));
      } catch (err) {
        if (err instanceof EtsyApiError && err.status === 404) listingId = null; // draft deleted on Etsy
        else throw err;
      }
    }
    if (!listingId) {
      const created = await etsyRequest<{ listing_id: number }>('POST', '/shops/:shop_id/listings', {
        json: { ...fields, quantity: 999, price: price.amount, taxonomy_id: await taxonomyIdFor(category, deps.fetchImpl), should_auto_renew: false },
        fetchImpl: deps.fetchImpl,
      });
      listingId = String(created.listing_id);
      await prisma.digitalProduct.update({ where: { id: productId }, data: { etsyListingId: listingId } });
    }

    for (let i = 0; i < images.length; i++) {
      await etsyRequest('POST', `/shops/:shop_id/listings/${listingId}/images`, {
        form: form({ image: { buffer: images[i], name: `image-${i + 1}.jpg`, type: 'image/jpeg' }, rank: String(i + 1), overwrite: 'true', alt_text: text.title.slice(0, 250) }),
        fetchImpl: deps.fetchImpl,
      });
    }

    // English video only (never the Georgian store video).
    let video: EtsyPublishResult['video'] = 'skipped';
    if (manifest.videoUrl) {
      try {
        const buf = await download(manifest.videoUrl, fetchImpl);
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

    const old = await etsyRequest<{ results?: { listing_file_id: number }[] }>('GET', `/shops/:shop_id/listings/${listingId}/files`, { fetchImpl: deps.fetchImpl }).catch(() => ({ results: [] }));
    for (const f of old.results ?? []) await etsyRequest('DELETE', `/shops/:shop_id/listings/${listingId}/files/${f.listing_file_id}`, { fetchImpl: deps.fetchImpl });
    for (let i = 0; i < upload.length; i++) {
      await etsyRequest('POST', `/shops/:shop_id/listings/${listingId}/files`, { form: form({ file: { buffer: upload[i].buffer, name: upload[i].name, type: upload[i].type }, name: upload[i].name, rank: String(i + 1) }), fetchImpl: deps.fetchImpl });
    }

    await prisma.digitalProduct.update({ where: { id: productId }, data: { etsySyncedAt: new Date(), etsyError: null } });
    const result: EtsyPublishResult = { listingId, editUrl: etsyEditUrl(listingId), images: images.length, video, files: upload.length, costUsd: cost.usd, warnings, priceUsd: usd, portalUrl: portalLink };
    await setItemsEtsy(productId, 'DONE', { listingId, editUrl: result.editUrl, images: result.images, video, files: result.files, warnings, priceUsd: usd, portal: !!portalLink });
    console.log(`[etsy] product ${productId} -> draft ${listingId} ($${usd}, ${result.images} images, video ${video}, ${result.files} file(s)${portalLink ? ', portal' : ''})`);
    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await prisma.digitalProduct.update({ where: { id: productId }, data: { etsyError: message.slice(0, 1000) } }).catch(() => undefined);
    await setItemsEtsy(productId, 'FAILED', { error: message.slice(0, 500), code: err instanceof EtsyGuardError ? 'ETSY_FAILED_GUARD' : 'ETSY_FAILED', listingId: (await prisma.digitalProduct.findUnique({ where: { id: productId }, select: { etsyListingId: true } }))?.etsyListingId ?? null });
    console.error(`[etsy] publish ${productId} failed:`, message);
    throw err;
  }
}

function mimeOf(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase();
  return ext === 'pdf' ? 'application/pdf' : ext === 'png' ? 'image/png' : ext === 'zip' ? 'application/zip' : ext === 'svg' ? 'image/svg+xml' : 'application/octet-stream';
}

// Etsy keeps a draft's price in its inventory (updateListingInventory).
async function updateDraftPrice(listingId: string, amount: number, fetchImpl?: typeof fetch): Promise<void> {
  const inv = await etsyRequest<{ products?: Array<{ sku?: string; property_values?: unknown[]; offerings?: Array<{ quantity: number; is_enabled: boolean }> }> }>('GET', `/listings/${listingId}/inventory`, { fetchImpl });
  const products = (inv.products ?? []).map((p) => ({
    sku: p.sku ?? '',
    property_values: p.property_values ?? [],
    offerings: (p.offerings ?? [{ quantity: 999, is_enabled: true }]).map((o) => ({ price: amount, quantity: o.quantity, is_enabled: o.is_enabled })),
  }));
  if (products.length) await etsyRequest('PUT', `/listings/${listingId}/inventory`, { json: { products }, fetchImpl });
}

// Store category key -> agent category (taxonomy table is keyed by agent category).
function agentCategoryOf(storeCategory: string): string {
  const map: Record<string, string> = { 'wall-art': 'PRINTS', coloring: 'COLORING_BOOK', planners: 'PLANNERS', 'cv-career': 'CV_TEMPLATES', invitations: 'INVITATIONS', education: 'EXAM_PREP', 'design-business': 'BUSINESS_TEMPLATES' };
  return map[storeCategory] ?? 'PRINTS';
}

// One publish at a time per instance (big downloads/uploads, Etsy QPS).
let chain: Promise<unknown> = Promise.resolve();
export function enqueueEtsyPublish(productId: string, opts: { rebuildEnAssets?: boolean } = {}): Promise<EtsyPublishResult | null> {
  const p = chain
    .then(async () => {
      // "Etsy draft-ის განახლება": (re)build the English set first.
      if (opts.rebuildEnAssets) {
        try {
          await rebuildEtsyAssets(productId);
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          await setItemsEtsy(productId, 'FAILED', { error: message.slice(0, 500), code: 'ETSY_FAILED_GUARD' });
          await prisma.digitalProduct.update({ where: { id: productId }, data: { etsyError: message.slice(0, 1000) } }).catch(() => undefined);
          throw err;
        }
      }
      return publishProductToEtsy(productId);
    })
    .catch(() => null);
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
