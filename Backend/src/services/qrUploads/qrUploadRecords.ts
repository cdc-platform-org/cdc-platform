/**
 * Service (qrUploads). Exports: qrDailyUploadLimit, uploadsInLast24h, usedQrBytes, recordQrUpload, takeDownQrUpload.
 * Accounting for files uploaded through the QR generator (routes/qrUploads.ts): every upload is recorded (who, kind, size, sha256, url),
 * a user's live (not taken down) files count against the tier's storage quota (qrLimits.ts), and an admin can take a file down
 * (storage delete + soft delete; the short link then answers 404).
 */
import crypto from 'crypto';
import { prisma } from '../../lib/prisma';
import { deleteManagedImage } from '../integrations/imageStorage';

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
  const agg = await prisma.qrUpload.aggregate({ where: { userId, deletedAt: null }, _sum: { sizeBytes: true } });
  return agg._sum.sizeBytes ?? 0;
}

/** sizeBytes = bytes actually stored (after the photo re-encode); sha256 is of the uploaded file, for finding duplicates of the same upload. */
export function recordQrUpload(params: { userId: string; kind: string; mimeType: string; sizeBytes: number; buffer: Buffer; url: string; publicId: string }) {
  return prisma.qrUpload.create({
    data: {
      userId: params.userId, kind: params.kind, mimeType: params.mimeType, sizeBytes: params.sizeBytes,
      sha256: crypto.createHash('sha256').update(params.buffer).digest('hex'), url: params.url, publicId: params.publicId,
    },
  });
}

/** Returns false when the record does not exist or was already taken down. */
export async function takeDownQrUpload(id: string, adminId: string): Promise<boolean> {
  const row = await prisma.qrUpload.findUnique({ where: { id } });
  if (!row || row.deletedAt) return false;
  await deleteManagedImage(row.url);
  await prisma.qrUpload.update({ where: { id }, data: { deletedAt: new Date(), deletedBy: adminId } });
  return true;
}
