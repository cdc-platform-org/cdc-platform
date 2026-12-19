/**
 * Service (qrUploads). Stores one QR file and returns its counted short link. Exports: storeQrFile, qrStoreRefusal, QrStoreResult.
 * Shared by the single-file upload and by Photos -> PDF (both in routes/qrUploads.ts): daily upload limit, the tier's storage quota,
 * a generated name (kind-timestamp-uuid.ext, the original name is never used), the upload record (qrUploadRecords.ts) and the
 * short link (qrTraffic.ts). The callers check type and size first.
 */
import crypto from 'crypto';
import { deleteManagedImage, uploadImageWithSize } from '../integrations/imageStorage';
import { qrDailyUploadLimit, recordQrUpload, uploadsInLast24h, usedQrBytes } from './qrUploadRecords';
import { newQrPublicId, qrShortLink } from './qrTraffic';
import type { QrUploadKind } from './qrLimits';

const MB = 1024 * 1024;

export type QrStoreFailure = { ok: false; status: 413 | 429 | 500; body: { code?: string; message: string } };
export type QrStoreResult = { ok: true; url: string; sizeBytes: number } | QrStoreFailure;

/**
 * Why a file of `incomingBytes` cannot be stored now (daily upload limit, storage quota), or null when it can. storeQrFile checks it
 * with the real size; Photos -> PDF also asks before building (incomingBytes = 1: "is there any room at all"), so a full account does
 * not spend CPU on a PDF that would be refused anyway.
 */
export async function qrStoreRefusal(userId: string, quotaBytes: number, incomingBytes: number): Promise<QrStoreFailure | null> {
  if ((await uploadsInLast24h(userId)) >= qrDailyUploadLimit()) {
    return { ok: false, status: 429, body: { message: 'Daily upload limit reached. Please try again tomorrow.' } };
  }
  if ((await usedQrBytes(userId)) + incomingBytes > quotaBytes) {
    return { ok: false, status: 413, body: { code: 'STORAGE_LIMIT', message: `Storage limit reached (${quotaBytes / MB} MB per account). Contact support to free up space.` } };
  }
  return null;
}

export async function storeQrFile(params: { userId: string; kind: QrUploadKind; buffer: Buffer; mime: string; ext: string; quotaBytes: number }): Promise<QrStoreResult> {
  const { userId, kind, buffer, mime, ext, quotaBytes } = params;
  const refusal = await qrStoreRefusal(userId, quotaBytes, buffer.length);
  if (refusal) return refusal;
  const filename = `${kind}-${Date.now()}-${crypto.randomUUID()}.${ext}`;
  const publicId = newQrPublicId();
  let url: string | null = null;
  try {
    // The quota check above used the upload's size (an upper bound); the record keeps what was stored (a photo becomes a smaller
    // WebP), because every counted open of the short link adds sizeBytes to the owner's monthly traffic.
    const stored = await uploadImageWithSize({ buffer, mimetype: mime, folderName: 'qr-uploads', filename });
    url = stored.url;
    await recordQrUpload({ userId, kind, mimeType: stored.mimetype, sizeBytes: stored.bytes, buffer, url, publicId });
    return { ok: true, url: qrShortLink(publicId), sizeBytes: stored.bytes };
  } catch (e) {
    if (url) await deleteManagedImage(url); // stored but not recorded: never leave a file nobody can find or take down
    console.error('[qrUploads] upload failed:', e instanceof Error ? e.message : e);
    return { ok: false, status: 500, body: { message: 'Upload failed. Please try again.' } };
  }
}
