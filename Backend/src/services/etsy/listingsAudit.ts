/**
 * Etsy listings audit + "Etsy-ზე წვდომის PDF-ის მიმაგრება" (attach the
 * access PDF to an existing listing).
 * Exports: auditEtsyListings, planAccessPdfAttach, attachAccessPdf,
 * suggestProduct, AuditRow, AttachPlan.
 *
 * Audit is read-only: lists the shop's active + draft listings, their digital
 * files, whether CDC_Studio_Download_Access.pdf is there, which store product
 * the listing belongs to (pipeline = DigitalProduct.etsyListingId set by the
 * publisher; manual = linked by an admin through this backfill, stored on the
 * STUDIO portal page's studioEtsyListingId; unmatched = none) and whether the
 * product's portal link resolves. Etsy's API does not let us download a
 * listing file, so "portal works" checks the product's current portal token
 * (active page, token -> this product, files present), not the link inside an
 * older PDF.
 *
 * Attach is dry-run unless `apply` is true. It keeps every existing file and
 * uploads the access PDF with rank 1. When the listing already has 5 files
 * (Etsy's limit) it never deletes on its own: the admin must name the file to
 * remove (removeFileId). ACTIVE listings additionally need confirmActive.
 * It never touches title, price, images or anything else of the listing.
 * Publisher (creates drafts): ./publisher.ts · portal: ./portal.ts · PDF: ./accessPdf.ts.
 */
import { prisma } from '../../lib/prisma';
import { openSecret } from '../../utils/secretBox';
import { etsyRequest } from './client';
import { ensureStudioPortal, findPortal, portalFiles, portalUrl } from './portal';
import { ACCESS_PDF_NAME, buildAccessPdf } from './accessPdf';
import { ETSY_FILE_LIMITS } from './publisher';

export interface EtsyListingFile {
  listing_file_id: number;
  filename: string;
  filesize?: string;
  size_bytes?: number;
  rank?: number;
}

interface EtsyListing {
  listing_id: number;
  title: string;
  state: string;
  url?: string;
}

export type LinkKind = 'pipeline' | 'manual' | 'unmatched';

export interface AuditRow {
  listingId: string;
  title: string;
  state: string;
  url: string | null;
  link: LinkKind;
  product: { id: string; title: string; createdByAgent: boolean } | null;
  suggestedProductId: string | null;
  files: Array<{ id: number; name: string; bytes: number | null; rank: number | null }>;
  hasAccessPdf: boolean;
  portal: { status: 'ok' | 'missing' | 'inactive' | 'mismatch' | 'no-files' | 'n/a'; url: string | null };
  plan: AttachPlan;
}

export interface AttachPlan {
  action: 'none' | 'add' | 'needs-removal' | 'needs-product';
  reason: string;
  keep: number[];
  removable: Array<{ id: number; name: string }>;
}

type ProductLite = { id: string; title: string; titleEn: string | null; createdByAgent: boolean; etsyListingId: string | null };

const words = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w.length > 2));

/** Best store product for a manual listing by English title word overlap (≥ 50 %), or null. Only a hint for the dropdown. */
export function suggestProduct(listingTitle: string, products: Array<{ id: string; titleEn: string | null; title: string }>): string | null {
  const lw = words(listingTitle);
  if (!lw.size) return null;
  let best: { id: string; score: number } | null = null;
  for (const p of products) {
    const pw = words(p.titleEn || p.title);
    if (!pw.size) continue;
    let common = 0;
    for (const w of pw) if (lw.has(w)) common++;
    const score = common / Math.min(lw.size, pw.size);
    if (score >= 0.5 && (!best || score > best.score)) best = { id: p.id, score };
  }
  return best?.id ?? null;
}

/** What attaching the access PDF would do to this listing's files. Pure. */
export function planAccessPdfAttach(files: Array<{ id: number; name: string }>, opts: { hasProduct: boolean }): AttachPlan {
  const keep = files.map((f) => f.id);
  if (files.some((f) => f.name === ACCESS_PDF_NAME)) return { action: 'none', reason: 'The access PDF is already attached.', keep, removable: [] };
  if (!opts.hasProduct) return { action: 'needs-product', reason: 'Pick the matching store product first.', keep, removable: [] };
  if (files.length >= ETSY_FILE_LIMITS.maxFiles) {
    return { action: 'needs-removal', reason: `Etsy allows ${ETSY_FILE_LIMITS.maxFiles} files; choose one file to remove.`, keep, removable: files.map((f) => ({ id: f.id, name: f.name })) };
  }
  return { action: 'add', reason: 'Add the access PDF as the first file; existing files stay.', keep, removable: [] };
}

async function shopListings(): Promise<EtsyListing[]> {
  const out: EtsyListing[] = [];
  for (const state of ['active', 'draft'] as const) {
    for (let offset = 0; offset < 1000; offset += 100) {
      const r = await etsyRequest<{ results?: EtsyListing[] }>('GET', `/shops/:shop_id/listings?state=${state}&limit=100&offset=${offset}`);
      const page = r.results ?? [];
      out.push(...page.map((l) => ({ ...l, state: l.state || state })));
      if (page.length < 100) break;
    }
  }
  return out;
}

async function listingFiles(listingId: string): Promise<EtsyListingFile[]> {
  const r = await etsyRequest<{ results?: EtsyListingFile[] }>('GET', `/shops/:shop_id/listings/${listingId}/files`);
  return r.results ?? [];
}

async function portalStatus(productId: string): Promise<AuditRow['portal']> {
  const page = await prisma.etsyAccessPage.findFirst({ where: { kind: 'STUDIO', studioProductId: productId } });
  if (!page?.studioTokenEnc) return { status: 'missing', url: null };
  const token = openSecret(page.studioTokenEnc);
  const url = portalUrl(token);
  if (!page.isActive) return { status: 'inactive', url };
  const found = await findPortal(token);
  if (found?.studioProductId !== productId) return { status: 'mismatch', url };
  if (!(await portalFiles(productId)).length) return { status: 'no-files', url };
  return { status: 'ok', url };
}

/** Read-only: every active/draft listing of the connected shop with its files and link state. */
export async function auditEtsyListings(): Promise<{ rows: AuditRow[]; products: Array<{ id: string; title: string }> }> {
  const listings = await shopListings();
  const products: ProductLite[] = await prisma.digitalProduct.findMany({
    where: { status: { not: 'ARCHIVED' } },
    select: { id: true, title: true, titleEn: true, createdByAgent: true, etsyListingId: true },
    orderBy: { createdAt: 'desc' },
    take: 1000,
  });
  const manualPages = await prisma.etsyAccessPage.findMany({ where: { kind: 'STUDIO', studioEtsyListingId: { not: null } }, select: { studioProductId: true, studioEtsyListingId: true } });
  const rows: AuditRow[] = [];
  for (const l of listings) {
    const listingId = String(l.listing_id);
    let link: LinkKind = 'unmatched';
    let product = products.find((p) => p.etsyListingId === listingId) ?? null;
    if (product) link = 'pipeline';
    else {
      const mp = manualPages.find((p) => p.studioEtsyListingId === listingId);
      product = mp ? products.find((p) => p.id === mp.studioProductId) ?? null : null;
      if (product) link = 'manual';
    }
    const raw = await listingFiles(listingId);
    const files = raw
      .map((f) => ({ id: f.listing_file_id, name: f.filename, bytes: typeof f.size_bytes === 'number' ? f.size_bytes : null, rank: f.rank ?? null }))
      .sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99));
    rows.push({
      listingId,
      title: l.title,
      state: l.state,
      url: l.url ?? null,
      link,
      product: product ? { id: product.id, title: product.titleEn || product.title, createdByAgent: product.createdByAgent } : null,
      suggestedProductId: product ? null : suggestProduct(l.title, products),
      files,
      hasAccessPdf: files.some((f) => f.name === ACCESS_PDF_NAME),
      portal: product ? await portalStatus(product.id) : { status: 'n/a', url: null },
      plan: planAccessPdfAttach(files, { hasProduct: !!product }),
    });
  }
  return { rows, products: products.map((p) => ({ id: p.id, title: p.titleEn || p.title })) };
}

export class AttachError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export interface AttachInput {
  listingId: string;
  productId?: string;
  apply?: boolean;
  removeFileId?: number;
  confirmActive?: boolean;
}

export interface AttachResult {
  applied: boolean;
  listingId: string;
  state: string;
  productId: string;
  plan: AttachPlan;
  removeFileId: number | null;
  portalUrl: string | null;
  uploaded: string | null;
}

async function imageFor(product: { imageUrl: string; etsyAssets: unknown }, fetchImpl: typeof fetch): Promise<Buffer | null> {
  const url = (product.etsyAssets as { images?: string[] } | null)?.images?.[0] ?? product.imageUrl;
  if (!url) return null;
  try {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(20_000) });
    return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
  } catch {
    return null; // decoration only (see accessPdf.ts)
  }
}

/** Dry-run by default; with apply=true uploads the access PDF (and removes only the file the admin named). */
export async function attachAccessPdf(input: AttachInput, deps: { fetchImpl?: typeof fetch } = {}): Promise<AttachResult> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const listing = await etsyRequest<EtsyListing>('GET', `/listings/${input.listingId}`, { fetchImpl: deps.fetchImpl });
  if (!['active', 'draft'].includes(listing.state)) throw new AttachError(409, `Listing is ${listing.state}; only active or draft listings are handled.`);

  // Product: the pipeline link wins; otherwise an earlier manual link; otherwise the admin's pick.
  const linked = await prisma.digitalProduct.findFirst({ where: { etsyListingId: input.listingId }, select: { id: true } });
  const manual = linked ? null : await prisma.etsyAccessPage.findFirst({ where: { kind: 'STUDIO', studioEtsyListingId: input.listingId }, select: { studioProductId: true } });
  const productId = linked?.id ?? manual?.studioProductId ?? input.productId;
  if (linked && input.productId && input.productId !== linked.id) throw new AttachError(409, 'This listing already belongs to another store product.');
  const product = productId ? await prisma.digitalProduct.findUnique({ where: { id: productId }, select: { id: true, title: true, titleEn: true, imageUrl: true, etsyAssets: true } }) : null;

  const raw = await listingFiles(input.listingId);
  const files = raw.map((f) => ({ id: f.listing_file_id, name: f.filename }));
  const plan = planAccessPdfAttach(files, { hasProduct: !!product });
  const base: AttachResult = { applied: false, listingId: input.listingId, state: listing.state, productId: product?.id ?? '', plan, removeFileId: input.removeFileId ?? null, portalUrl: null, uploaded: null };
  if (plan.action === 'needs-removal' && input.removeFileId !== undefined && !plan.removable.some((f) => f.id === input.removeFileId)) {
    throw new AttachError(400, 'removeFileId is not one of this listing’s files.');
  }
  if (!input.apply) return base;

  if (plan.action === 'none') return base;
  if (plan.action === 'needs-product' || !product) throw new AttachError(400, 'Pick the matching store product first.');
  if (plan.action === 'needs-removal' && input.removeFileId === undefined) throw new AttachError(409, 'The listing has 5 files: choose the file to remove.');
  if (listing.state === 'active' && !input.confirmActive) throw new AttachError(409, 'The listing is ACTIVE: confirm the change first.');
  const portal = await ensureStudioPortal(product);
  const pf = await portalFiles(product.id);
  if (!pf.length) throw new AttachError(409, 'The store product has no files for the download page.');
  const title = product.titleEn && !/[Ⴀ-ჿᲐ-Ჿⴀ-⴯]/.test(product.titleEn) ? product.titleEn : listing.title;
  const pdf = await buildAccessPdf({ title, url: portal.url, image: await imageFor(product, fetchImpl), fileCount: pf.length, totalMb: pf.reduce((s, f) => s + (f.bytes ?? 0), 0) / 1048576 });

  if (plan.action === 'needs-removal' && input.removeFileId !== undefined) {
    await etsyRequest('DELETE', `/shops/:shop_id/listings/${input.listingId}/files/${input.removeFileId}`, { fetchImpl: deps.fetchImpl });
  }
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(pdf)], { type: 'application/pdf' }), ACCESS_PDF_NAME);
  form.append('name', ACCESS_PDF_NAME);
  form.append('rank', '1');
  await etsyRequest('POST', `/shops/:shop_id/listings/${input.listingId}/files`, { form, fetchImpl: deps.fetchImpl });

  // Remember a manual link so the audit shows it next time (pipeline links live on the product).
  if (!linked) await prisma.etsyAccessPage.update({ where: { id: portal.pageId }, data: { studioEtsyListingId: input.listingId } });
  console.log(`[etsy] access PDF attached to listing ${input.listingId} (${listing.state}) for product ${product.id}${input.removeFileId ? `, removed file ${input.removeFileId}` : ''}`);
  return { ...base, applied: true, portalUrl: portal.url, uploaded: ACCESS_PDF_NAME };
}
