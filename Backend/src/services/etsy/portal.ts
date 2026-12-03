/**
 * Studio buyer download portal (/en/studio-download/<token>) — one page per
 * product, built on the existing Etsy buyer access system (EtsyAccessPage,
 * EtsyOrder, EtsyAccessClaim; admin /admin/etsy-access) with kind "STUDIO".
 * Exports: portalUrl, ensureStudioPortal, regenerateStudioToken, findPortal,
 * portalView, portalFiles, signBundleTicket, verifyBundleTicket, PortalFile.
 *
 * The token is 43 random url-safe chars, stored as sha256 (lookup) and
 * encrypted (to rebuild the access PDF). By default (requireOrderUnlock) the
 * buyer unlocks once with the Etsy order number + email (device limit, order
 * blocking) — the same rules as the manual Etsy pages.
 */
import crypto from 'crypto';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { openSecret, sealSecret } from '../../utils/secretBox';
import { getPageForVisitor, hashToken, newSlug } from '../marketplace/etsyAccessService';
import { resolveProductFileDeliveryUrl } from '../marketplace/productFileDelivery';
import type { EtsyAssetManifest } from '../productAgent/publish';
import { platformLabel } from './platforms';

const SITE = (process.env.FRONTEND_URL || 'https://cdc.org.ge').replace(/\/+$/, '');
export const portalUrl = (token: string) => `${SITE}/en/studio-download/${token}`;

export interface PortalFile {
  index: number;
  name: string;
  format: string;
  widthPx?: number;
  heightPx?: number;
  dpi?: number;
  bytes?: number;
}

const newToken = () => crypto.randomBytes(32).toString('base64url');

export async function ensureStudioPortal(product: { id: string; titleEn: string | null; title: string }): Promise<{ pageId: string; token: string; url: string }> {
  // The Etsy page only (platform null/ETSY); other marketplaces: ./platformAccess.ts.
  const existing = await prisma.etsyAccessPage.findFirst({ where: { kind: 'STUDIO', studioProductId: product.id, OR: [{ platform: null }, { platform: 'ETSY' }] } });
  if (existing?.studioTokenEnc) {
    const token = openSecret(existing.studioTokenEnc);
    return { pageId: existing.id, token, url: portalUrl(token) };
  }
  const token = newToken();
  const page = await prisma.etsyAccessPage.create({
    data: {
      kind: 'STUDIO',
      slug: newSlug(),
      title: (product.titleEn || 'CDC Studio digital download').slice(0, 200),
      productIds: [product.id],
      studioProductId: product.id,
      studioTokenHash: hashToken(token),
      studioTokenEnc: sealSecret(token),
      requireOrderUnlock: true,
    },
  });
  return { pageId: page.id, token, url: portalUrl(token) };
}

/** New link (the old one stops working; unlocked devices keep access). The Etsy access PDF must then be re-uploaded. */
export async function regenerateStudioToken(pageId: string): Promise<{ token: string; url: string }> {
  const token = newToken();
  await prisma.etsyAccessPage.update({ where: { id: pageId }, data: { studioTokenHash: hashToken(token), studioTokenEnc: sealSecret(token) } });
  return { token, url: portalUrl(token) };
}

export async function findPortal(token: string) {
  if (!/^[A-Za-z0-9_-]{30,100}$/.test(token)) return null;
  const page = await prisma.etsyAccessPage.findUnique({ where: { studioTokenHash: hashToken(token) } });
  return page && page.isActive && page.kind === 'STUDIO' ? page : null;
}

function manifestOf(p: { etsyAssets: unknown }): EtsyAssetManifest | null {
  const m = p.etsyAssets as EtsyAssetManifest | null;
  return m && m.locale === 'en' && Array.isArray(m.files) ? m : null;
}

/** Files the buyer gets: the English manifest's original files (fallback: the product files). */
export async function portalFiles(productId: string): Promise<Array<PortalFile & { url: string }>> {
  const p = await prisma.digitalProduct.findUnique({ where: { id: productId }, select: { etsyAssets: true, fileUrl: true, fileName: true, additionalFiles: true } });
  if (!p) return [];
  const m = manifestOf(p);
  const list = m
    ? m.files.map((f) => ({ url: f.url, name: f.name, format: f.format ?? f.name.split('.').pop()?.toUpperCase() ?? 'FILE', widthPx: f.widthPx, heightPx: f.heightPx, dpi: f.dpi, bytes: f.bytes }))
    : [{ url: p.fileUrl, name: p.fileName ?? 'file', format: (p.fileName ?? '').split('.').pop()?.toUpperCase() ?? 'FILE' }, ...((p.additionalFiles as { url: string; name: string }[] | null) ?? []).map((f) => ({ url: f.url, name: f.name, format: f.name.split('.').pop()?.toUpperCase() ?? 'FILE' }))];
  return list.map((f, index) => ({ ...f, index }));
}

/** What the portal shows. `unlocked` false = only the title/image and the unlock form. */
export async function portalView(token: string, deviceToken: string | undefined) {
  const page = await findPortal(token);
  if (!page || !page.studioProductId) return null;
  const unlocked = !page.requireOrderUnlock || (await getPageForVisitor(page.slug, deviceToken)).unlocked;
  const p = await prisma.digitalProduct.findUnique({ where: { id: page.studioProductId }, select: { titleEn: true, descriptionEn: true, imageUrl: true, etsyAssets: true } });
  if (!p) return null;
  const m = manifestOf(p);
  const base = { title: p.titleEn || page.title, imageUrl: m?.images[0] ?? p.imageUrl, requireOrderUnlock: page.requireOrderUnlock, unlocked, platformName: platformLabel(page) };
  if (!unlocked) return { page, view: base };
  const files = (await portalFiles(page.studioProductId)).map(({ url: _url, ...f }) => f);
  return { page, view: { ...base, description: p.descriptionEn ?? '', files, totalBytes: files.reduce((s, f) => s + (f.bytes ?? 0), 0) } };
}

/** Download counter of a portal page (file link or ZIP); never blocks a download. */
export async function countDownload(pageId: string): Promise<void> {
  await prisma.etsyAccessPage.update({ where: { id: pageId }, data: { downloadCount: { increment: 1 } } }).catch(() => undefined);
}

export async function signedFileUrl(productId: string, index: number): Promise<{ name: string; url: string } | null> {
  const f = (await portalFiles(productId))[index];
  return f ? { name: f.name, url: await resolveProductFileDeliveryUrl(f.url) } : null;
}

// Short-lived ticket for the ZIP link (a browser download can't send the
// device-token header): pageId + expiry, HMAC-signed.
const TICKET_TTL_MS = 10 * 60_000;
const hmac = (s: string) => crypto.createHmac('sha256', `studio-bundle:${JWT_SECRET}`).update(s).digest('base64url');

export function signBundleTicket(pageId: string, now = Date.now()): string {
  const payload = `${pageId}.${now + TICKET_TTL_MS}`;
  return `${Buffer.from(payload).toString('base64url')}.${hmac(payload)}`;
}

export function verifyBundleTicket(ticket: string, pageId: string, now = Date.now()): boolean {
  const [p64, sig] = ticket.split('.');
  if (!p64 || !sig) return false;
  const payload = Buffer.from(p64, 'base64url').toString();
  const [id, exp] = payload.split('.');
  const expected = hmac(payload);
  return id === pageId && Number(exp) > now && sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}
