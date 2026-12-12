/**
 * Service (qrUploads). Exports: QR_USER_QUOTA_BYTES, usedQrBytes, recordQrUpload, takeDownQrUpload.
 * Accounting for files uploaded through the QR generator (routes/qrUploads.ts): every upload is recorded (who, kind, size, sha256, url),
 * a user's live (not taken down) files count against a storage quota, and an admin can take a file down (storage delete + soft delete).
 */
import crypto from 'crypto';
import { prisma } from '../../lib/prisma';
import { deleteManagedImage } from '../integrations/imageStorage';

// Per account. A QR code needs one file; this leaves room for a few documents or one long video, not a free file host.
export const QR_USER_QUOTA_BYTES = 200 * 1024 * 1024;

export async function usedQrBytes(userId: string): Promise<number> {
  const agg = await prisma.qrUpload.aggregate({ where: { userId, deletedAt: null }, _sum: { sizeBytes: true } });
  return agg._sum.sizeBytes ?? 0;
}

export function recordQrUpload(params: { userId: string; kind: string; mimeType: string; buffer: Buffer; url: string }) {
  return prisma.qrUpload.create({
    data: {
      userId: params.userId, kind: params.kind, mimeType: params.mimeType, sizeBytes: params.buffer.length,
      sha256: crypto.createHash('sha256').update(params.buffer).digest('hex'), url: params.url,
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
