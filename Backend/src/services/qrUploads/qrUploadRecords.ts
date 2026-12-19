/**
 * Service (qrUploads). Exports: qrDailyUploadLimit, uploadsInLast24h, usedQrBytes, recordQrUpload, takeDownQrUpload, parsePageImages,
 * QrPageImage.
 * Accounting for files uploaded through the QR generator (routes/qrUploads.ts): every upload is recorded (who, kind, size, sha256, url),
 * a user's live (not taken down) files count against the tier's storage quota (qrLimits.ts), and an admin can take a file down
 * (storage delete + soft delete; the short link and the photo viewer then answer 404). A Photos -> PDF upload also keeps its pages
 * as web images (pageImages, shown by the photo viewer, qrViewer.ts); they count against the quota and are taken down with it.
 */
import crypto from 'crypto';
import { prisma } from '../../lib/prisma';
import { deleteManagedImage } from '../integrations/imageStorage';

/** One page of the photo viewer, as stored in qr_uploads.pageImages (a type alias, so it is a valid Prisma JSON value). */
export type QrPageImage = { url: string; bytes: number; width: number; height: number };

/** The stored JSON, checked: null unless it is a non-empty list of well-formed pages. */
export function parsePageImages(value: unknown): QrPageImage[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const ok = value.every((p) => p && typeof p === 'object' && typeof p.url === 'string' && /^https?:\/\//.test(p.url)
    && Number.isInteger(p.bytes) && Number.isInteger(p.width) && Number.isInteger(p.height));
  return ok ? (value as QrPageImage[]) : null;
}

// Uploads one account may make in any rolling 24 hours (env QR_DAILY_UPLOAD_LIMIT, default 50). Read on every call so a changed
// value applies without a code change; an unset, non-numeric or < 1 value falls back to the default.
export const QR_DAILY_UPLOAD_LIMIT_DEFAULT = 50;
export function qrDailyUploadLimit(): number {
  const n = Math.floor(Number(process.env.QR_DAILY_UPLOAD_LIMIT));
  return Number.isFinite(n) && n >= 1 ? n : QR_DAILY_UPLOAD_LIMIT_DEFAULT;
}

/** Counts taken-down files too, so deleting a file does not give the account its daily uploads back. */
export function uploadsInLast24h(userId: string): Promise<number> {
  return prisma.qrUpload.count({ where: { userId, createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } } });
}

export async function usedQrBytes(userId: string): Promise<number> {
  const agg = await prisma.qrUpload.aggregate({ where: { userId, deletedAt: null }, _sum: { sizeBytes: true, pageImageBytes: true } });
  return (agg._sum.sizeBytes ?? 0) + (agg._sum.pageImageBytes ?? 0);
}

/**
 * sizeBytes = bytes actually stored (after the photo re-encode); sha256 is of the uploaded file, for finding duplicates of the same upload.
 * pageImages / title only for Photos -> PDF; brandingRemoved is the starting state of the CDC corner button (qrBranding.ts).
 */
export function recordQrUpload(params: {
  userId: string; kind: string; mimeType: string; sizeBytes: number; buffer: Buffer; url: string; publicId: string;
  title?: string | null; pageImages?: QrPageImage[]; brandingRemoved?: boolean;
}) {
  const pages = params.pageImages?.length ? params.pageImages : undefined;
  return prisma.qrUpload.create({
    data: {
      userId: params.userId, kind: params.kind, mimeType: params.mimeType, sizeBytes: params.sizeBytes,
      sha256: crypto.createHash('sha256').update(params.buffer).digest('hex'), url: params.url, publicId: params.publicId,
      title: params.title ?? null, pageImages: pages, pageImageBytes: pages ? pages.reduce((sum, p) => sum + p.bytes, 0) : 0,
      brandingRemoved: params.brandingRemoved ?? false,
    },
  });
}

/** Returns false when the record does not exist or was already taken down. */
export async function takeDownQrUpload(id: string, adminId: string): Promise<boolean> {
  const row = await prisma.qrUpload.findUnique({ where: { id } });
  if (!row || row.deletedAt) return false;
  await deleteManagedImage(row.url);
  for (const page of parsePageImages(row.pageImages) ?? []) await deleteManagedImage(page.url);
  await prisma.qrUpload.update({ where: { id }, data: { deletedAt: new Date(), deletedBy: adminId } });
  return true;
}
