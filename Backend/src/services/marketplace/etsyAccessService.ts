// Etsy buyer access \u2014 logic behind the hidden /etsy/<slug> pages.
// Routes: routes/etsyAccess.ts (public unlock/download) and
// routes/admin/adminEtsyAccess.ts (admin pages, orders, devices).
//
// Access model (simplest option that stays safe without the Etsy API):
//   1. The page URL carries a long random slug \u2014 only people who got the
//      Etsy download PDF / order message know it.
//   2. The buyer types their Etsy order number + email. In strict mode the
//      number must be one the admin imported from Etsy's Orders CSV; in open
//      mode any well-formed number works but is logged and can be blocked.
//   3. One order number unlocks at most `maxDevicesPerOrder` browsers, so a
//      link posted publicly runs dry after a few people.
// The raw device token stays in the buyer's browser; we store only its hash.
import { isEtsyPage, normalizeOrderRef } from '../etsy/platforms';
import crypto from 'crypto';
import { prisma } from '../../lib/prisma';
import { fileNameFromUrl, parseAdditionalFiles } from '../../utils/fileFormat';
import { resolveProductFileDeliveryUrl } from './productFileDelivery';

export type UnlockErrorCode = 'NOT_FOUND' | 'INVALID_ORDER' | 'INVALID_EMAIL' | 'ORDER_NOT_FOUND' | 'ORDER_BLOCKED' | 'DEVICE_LIMIT';

export class EtsyAccessError extends Error {
  constructor(public code: UnlockErrorCode, public status: number) {
    super(code);
  }
}

export interface ExtraLink {
  label: string;
  url: string;
}

// 18 random bytes -> 24 url-safe chars: unguessable, still short enough to
// type from a printed PDF if someone has to.
export function newSlug(): string {
  return crypto.randomBytes(18).toString('base64url');
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

// Etsy order numbers are digits only (10 today). Buyers paste them with a
// leading "#", spaces or dashes, or copy a whole line ("Order #3123456789").
// KEEP IN SYNC with Frontend/src/utils/etsyOrderNumber.ts (the form cleans the
// input the same way before sending); both tests share one case table.
const INVISIBLE = /[\u00AD\u200B-\u200D\u2060\uFEFF]/g;
const DECORATION = /[\s.,'\u2019\u2013\u2014_#\u2116:-]/g;
const GROUPED_NUMBER = /\d+(?:[ .,'\u2019\u2013\u2014_-]\d+)*/g;
const TYPICAL_ORDER = /(?:^|\D)(\d{9,10})(?!\d)/;

function orderDigitsInRange(digits: string): boolean {
  return digits.length >= 6 && digits.length <= 12;
}

export function normalizeOrderNumber(raw: unknown): string | null {
  const text = String(raw ?? '')
    .slice(0, 500)
    .normalize('NFKC')
    .replace(INVISIBLE, '')
    .trim();
  if (!text) return null;

  // Only a number plus decoration: every digit belongs to it, however grouped.
  const bare = text.replace(DECORATION, '');
  if (/^\d+$/.test(bare)) return orderDigitsInRange(bare) ? bare : null;

  // Mixed with other text: a lone 9-10 digit run wins over dates and counts,
  // otherwise the first grouped number that fits.
  const typical = text.match(TYPICAL_ORDER);
  if (typical) return typical[1];
  for (const match of text.matchAll(GROUPED_NUMBER)) {
    const digits = match[0].replace(/\D/g, '');
    if (orderDigitsInRange(digits)) return digits;
  }
  return null;
}

export function normalizeEmail(raw: unknown): string | null {
  const email = String(raw ?? '').trim().toLowerCase();
  return /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/.test(email) ? email : null;
}

export function parseExtraLinks(value: unknown): ExtraLink[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== 'object') return [];
    const { label, url } = entry as Record<string, unknown>;
    if (typeof label !== 'string' || typeof url !== 'string' || !/^https:\/\//i.test(url)) return [];
    return [{ label: label.slice(0, 120), url: url.slice(0, 1000) }];
  });
}

async function findActivePage(slug: string) {
  const page = await prisma.etsyAccessPage.findUnique({ where: { slug } });
  if (!page || !page.isActive) throw new EtsyAccessError('NOT_FOUND', 404);
  return page;
}

// Returns the page plus whether this token has unlocked it.
export async function getPageForVisitor(slug: string, token: string | undefined) {
  const page = await findActivePage(slug);
  const claim = token
    ? await prisma.etsyAccessClaim.findUnique({ where: { tokenHash: hashToken(token) } })
    : null;
  const unlocked = !!claim && claim.pageId === page.id && !claim.revoked;
  if (!unlocked) return { page, unlocked: false as const, claimId: null };

  // A blocked order loses access on every device it unlocked.
  const order = await prisma.etsyOrder.findUnique({ where: { orderNumber: claim.orderNumber } });
  if (order?.blocked) return { page, unlocked: false as const, claimId: null };

  await prisma.etsyAccessClaim.update({ where: { id: claim.id }, data: { lastSeenAt: new Date() } });
  return { page, unlocked: true as const, claimId: claim.id };
}

export async function unlockPage(input: {
  slug: string;
  orderNumber: unknown;
  email: unknown;
  ip?: string;
  userAgent?: string;
}): Promise<{ token: string }> {
  const page = await findActivePage(input.slug);
  // Studio pages for other marketplaces (Gumroad, Shopify, ...): free-form
  // order reference, never checked against the Etsy orders table / CSV.
  const etsy = isEtsyPage(page);
  const orderNumber = etsy ? normalizeOrderNumber(input.orderNumber) : normalizeOrderRef(input.orderNumber);
  if (!orderNumber) throw new EtsyAccessError('INVALID_ORDER', 400);
  const email = normalizeEmail(input.email);
  if (!email) throw new EtsyAccessError('INVALID_EMAIL', 400);

  if (etsy) {
    const order = await prisma.etsyOrder.findUnique({ where: { orderNumber } });
    if (order?.blocked) throw new EtsyAccessError('ORDER_BLOCKED', 403);
    if (page.requireImportedOrder && !order) throw new EtsyAccessError('ORDER_NOT_FOUND', 404);
  }

  const used = await prisma.etsyAccessClaim.count({ where: { pageId: page.id, orderNumber, revoked: false } });
  if (used >= page.maxDevicesPerOrder) throw new EtsyAccessError('DEVICE_LIMIT', 429);

  const token = crypto.randomBytes(32).toString('base64url');
  await prisma.etsyAccessClaim.create({
    data: {
      pageId: page.id,
      orderNumber,
      email,
      tokenHash: hashToken(token),
      ip: input.ip?.slice(0, 64) ?? null,
      userAgent: input.userAgent?.slice(0, 300) ?? null,
    },
  });
  return { token };
}

// Public product cards for an unlocked page \u2014 file names only, never URLs.
export async function listPageProducts(productIds: string[]) {
  if (productIds.length === 0) return [];
  const rows = await prisma.digitalProduct.findMany({
    where: { id: { in: productIds }, status: { not: 'REJECTED' } },
    select: {
      id: true,
      title: true,
      titleEn: true,
      description: true,
      descriptionEn: true,
      imageUrl: true,
      fileUrl: true,
      fileName: true,
      additionalFiles: true,
    },
  });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return productIds.flatMap((id) => {
    const p = byId.get(id);
    if (!p) return [];
    const extra = parseAdditionalFiles(p.additionalFiles);
    return [
      {
        id: p.id,
        title: p.title,
        titleEn: p.titleEn,
        description: p.description,
        descriptionEn: p.descriptionEn,
        imageUrl: p.imageUrl,
        fileNames: [p.fileName ?? fileNameFromUrl(p.fileUrl), ...extra.map((f) => f.name)],
      },
    ];
  });
}

// Fresh short-lived links for one product of an unlocked page.
export async function productDownloadLinks(productIds: string[], productId: string) {
  if (!productIds.includes(productId)) throw new EtsyAccessError('NOT_FOUND', 404);
  const product = await prisma.digitalProduct.findUnique({ where: { id: productId } });
  if (!product) throw new EtsyAccessError('NOT_FOUND', 404);
  const extra = parseAdditionalFiles(product.additionalFiles);
  const urls = await Promise.all([
    resolveProductFileDeliveryUrl(product.fileUrl),
    ...extra.map((f) => resolveProductFileDeliveryUrl(f.url)),
  ]);
  await prisma.digitalProduct.update({ where: { id: productId }, data: { downloadsCount: { increment: 1 } } });
  return [
    { name: product.fileName ?? fileNameFromUrl(product.fileUrl), url: urls[0] },
    ...extra.map((f, i) => ({ name: f.name, url: urls[i + 1] })),
  ];
}

// ---------- Etsy Orders CSV import ----------

// Minimal RFC 4180 line splitter (quoted fields, "" escapes). Etsy's CSV has
// no embedded newlines in the columns we read.
function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

export interface ParsedOrder {
  orderNumber: string;
  buyerEmail: string | null;
  buyerName: string | null;
}

// Accepts Etsy's "Orders" / "Order Items" CSV (reads the "Order ID" column,
// plus name/email columns when present) or a plain pasted list of numbers.
export function parseOrdersInput(text: string): ParsedOrder[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length === 0) return [];
  const header = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  const idCol = header.findIndex((h) => h === 'order id' || h === 'order number');
  const found = new Map<string, ParsedOrder>();

  if (idCol >= 0) {
    const emailCol = header.findIndex((h) => h.includes('email'));
    const nameCol = header.findIndex((h) => h === 'full name' || h === 'ship name' || h === 'buyer');
    for (const line of lines.slice(1)) {
      const cells = splitCsvLine(line);
      const orderNumber = normalizeOrderNumber(cells[idCol]);
      if (!orderNumber) continue;
      found.set(orderNumber, {
        orderNumber,
        buyerEmail: emailCol >= 0 ? normalizeEmail(cells[emailCol]) : null,
        buyerName: nameCol >= 0 && cells[nameCol] ? cells[nameCol].slice(0, 120) : null,
      });
    }
  } else {
    for (const match of text.matchAll(/\d{6,12}/g)) {
      found.set(match[0], { orderNumber: match[0], buyerEmail: null, buyerName: null });
    }
  }
  return [...found.values()];
}

export async function importOrders(text: string): Promise<{ imported: number; alreadyKnown: number }> {
  const parsed = parseOrdersInput(text).slice(0, 5000);
  if (parsed.length === 0) return { imported: 0, alreadyKnown: 0 };
  const existing = await prisma.etsyOrder.findMany({
    where: { orderNumber: { in: parsed.map((p) => p.orderNumber) } },
    select: { orderNumber: true },
  });
  const known = new Set(existing.map((e) => e.orderNumber));
  const fresh = parsed.filter((p) => !known.has(p.orderNumber));
  if (fresh.length > 0) {
    await prisma.etsyOrder.createMany({ data: fresh, skipDuplicates: true });
  }
  return { imported: fresh.length, alreadyKnown: known.size };
}
