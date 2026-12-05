/**
 * Admin "წვდომის PDF-ის გენერატორი": the studio download portal + access PDF
 * for any marketplace (Etsy, Gumroad, Creative Market, Shopify, Payhip, other).
 * Exports: ensurePlatformPage, listPlatformPages, buildPlatformPdf,
 * updatePlatformPage, regeneratePlatformToken, PlatformPageView, PlatformError.
 *
 * One EtsyAccessPage (kind STUDIO) per product + platform (OTHER: + name), so
 * each link can be regenerated or switched off on its own. Etsy reuses the
 * publisher's page (./portal.ts ensureStudioPortal). Unlock defaults: Etsy =
 * order number + email, other shops = link only; the admin can change it.
 * The buyer page stays /en/studio-download/<token> (always English).
 */
import crypto from 'crypto';
import { prisma } from '../../lib/prisma';
import { openSecret, sealSecret } from '../../utils/secretBox';
import { hasGeorgian } from '../../utils/georgianText';
import { hashToken, newSlug } from '../marketplace/etsyAccessService';
import { ensureStudioPortal, portalFiles, portalUrl, regenerateStudioToken } from './portal';
import { buildAccessPdf } from './accessPdf';
import { isEtsyPage, platformLabel, PlatformKey, PLATFORMS } from './platforms';

export class PlatformError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export interface PlatformPageView {
  pageId: string;
  productId: string;
  platform: PlatformKey;
  platformLabel: string;
  url: string | null;
  requireOrderUnlock: boolean;
  isActive: boolean;
  thankYouLine: string | null;
  downloadCount: number;
  unlockedOrders: number;
  createdAt: Date;
}

type PageRow = {
  id: string;
  studioProductId: string | null;
  platform: string | null;
  platformName: string | null;
  studioTokenEnc: string | null;
  requireOrderUnlock: boolean;
  isActive: boolean;
  thankYouLine: string | null;
  downloadCount: number;
  createdAt: Date;
};

function view(p: PageRow, unlockedOrders = 0): PlatformPageView {
  return {
    pageId: p.id,
    productId: p.studioProductId ?? '',
    platform: (isEtsyPage(p) ? 'ETSY' : p.platform) as PlatformKey,
    platformLabel: platformLabel(p),
    url: p.studioTokenEnc ? portalUrl(openSecret(p.studioTokenEnc)) : null,
    requireOrderUnlock: p.requireOrderUnlock,
    isActive: p.isActive,
    thankYouLine: p.thankYouLine,
    downloadCount: p.downloadCount,
    unlockedOrders,
    createdAt: p.createdAt,
  };
}

const englishOnly = (label: string, v?: string | null) => {
  if (hasGeorgian(v)) throw new PlatformError(400, `${label} must be in English (the buyer page and PDF are English only).`);
};

async function product(productId: string) {
  const p = await prisma.digitalProduct.findUnique({ where: { id: productId }, select: { id: true, title: true, titleEn: true, imageUrl: true, etsyAssets: true } });
  if (!p) throw new PlatformError(404, 'Product not found.');
  return p;
}

/** The page of (product, platform[, name]); created with the platform's default unlock mode. */
export async function ensurePlatformPage(input: { productId: string; platform: PlatformKey; platformName?: string | null }): Promise<PageRow> {
  const p = await product(input.productId);
  const name = input.platform === 'OTHER' ? input.platformName?.trim().slice(0, 60) : null;
  if (input.platform === 'OTHER' && !name) throw new PlatformError(400, 'Enter the platform name.');
  englishOnly('The platform name', name);
  if (input.platform === 'ETSY') {
    const { pageId } = await ensureStudioPortal(p);
    return (await prisma.etsyAccessPage.findUnique({ where: { id: pageId } })) as PageRow;
  }
  const existing = await prisma.etsyAccessPage.findFirst({
    where: { kind: 'STUDIO', studioProductId: p.id, platform: input.platform, ...(name ? { platformName: { equals: name, mode: 'insensitive' as const } } : {}) },
  });
  if (existing) return existing as PageRow;
  const token = crypto.randomBytes(32).toString('base64url');
  return (await prisma.etsyAccessPage.create({
    data: {
      kind: 'STUDIO',
      slug: newSlug(),
      title: (p.titleEn || 'CDC Studio digital download').slice(0, 200),
      productIds: [p.id],
      studioProductId: p.id,
      studioTokenHash: hashToken(token),
      studioTokenEnc: sealSecret(token),
      platform: input.platform,
      platformName: name,
      // Other shops: the link alone opens the page (their order numbers can't be checked).
      requireOrderUnlock: false,
      requireImportedOrder: false,
    },
  })) as PageRow;
}

export async function listPlatformPages(productId: string): Promise<PlatformPageView[]> {
  const pages = (await prisma.etsyAccessPage.findMany({ where: { kind: 'STUDIO', studioProductId: productId }, orderBy: { createdAt: 'asc' } })) as PageRow[];
  const out: PlatformPageView[] = [];
  for (const pg of pages) {
    const claims = await prisma.etsyAccessClaim.findMany({ where: { pageId: pg.id, revoked: false }, select: { orderNumber: true }, distinct: ['orderNumber'] });
    out.push(view(pg, claims.length));
  }
  return out;
}

export async function updatePlatformPage(pageId: string, data: { requireOrderUnlock?: boolean; isActive?: boolean; thankYouLine?: string | null }): Promise<PlatformPageView> {
  englishOnly('The thank-you line', data.thankYouLine);
  const r = await prisma.etsyAccessPage.updateMany({
    where: { id: pageId, kind: 'STUDIO' },
    data: { ...data, ...(data.thankYouLine !== undefined ? { thankYouLine: data.thankYouLine?.trim().slice(0, 200) || null } : {}) },
  });
  if (!r.count) throw new PlatformError(404, 'Access page not found.');
  return view((await prisma.etsyAccessPage.findUnique({ where: { id: pageId } })) as PageRow);
}

/** New link for one platform; the old link stops working (unlocked devices keep access). Re-upload the PDF afterwards. */
export async function regeneratePlatformToken(pageId: string): Promise<PlatformPageView> {
  const page = await prisma.etsyAccessPage.findFirst({ where: { id: pageId, kind: 'STUDIO' } });
  if (!page) throw new PlatformError(404, 'Access page not found.');
  await regenerateStudioToken(page.id);
  return view((await prisma.etsyAccessPage.findUnique({ where: { id: pageId } })) as PageRow);
}

async function imageOf(p: { imageUrl: string; etsyAssets: unknown }, fetchImpl: typeof fetch): Promise<Buffer | null> {
  const url = (p.etsyAssets as { images?: string[] } | null)?.images?.[0] ?? p.imageUrl;
  if (!url) return null;
  try {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(20_000) });
    return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
  } catch {
    return null; // decoration only
  }
}

/** CDC_Studio_Download_Access.pdf for one page (built on demand, nothing stored). */
export async function buildPlatformPdf(pageId: string, deps: { fetchImpl?: typeof fetch } = {}): Promise<Buffer> {
  const page = (await prisma.etsyAccessPage.findFirst({ where: { id: pageId, kind: 'STUDIO' } })) as PageRow | null;
  if (!page?.studioProductId || !page.studioTokenEnc) throw new PlatformError(404, 'Access page not found.');
  if (!page.isActive) throw new PlatformError(409, 'This link is switched off — turn it on first.');
  const p = await product(page.studioProductId);
  const files = await portalFiles(p.id);
  if (!files.length) throw new PlatformError(409, 'The store product has no files for the download page.');
  const title = p.titleEn && !hasGeorgian(p.titleEn) ? p.titleEn.replace(/^CDC Studio\s*[—-]\s*/i, '') : 'CDC Studio Digital Download';
  return buildAccessPdf({
    title,
    url: portalUrl(openSecret(page.studioTokenEnc)),
    image: await imageOf(p, deps.fetchImpl ?? fetch),
    fileCount: files.length,
    totalMb: files.reduce((s, f) => s + (f.bytes ?? 0), 0) / 1048576,
    platformName: platformLabel(page),
    thankYouLine: page.thankYouLine,
    unlock: page.requireOrderUnlock ? 'order' : 'link',
  });
}

export const PLATFORM_KEYS = Object.keys(PLATFORMS) as PlatformKey[];
