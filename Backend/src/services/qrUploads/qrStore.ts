/**
 * Service (qrUploads). Stores one QR file and returns its counted short link. Exports: storeQrFile, qrStoreRefusal, QrStoreResult.
 * Shared by the single-file upload and by Photos -> PDF (both in routes/qrUploads.ts): daily upload limit, the tier's storage quota,
 * a generated name (kind-timestamp-uuid.ext, the original name is never used), the upload record (qrUploadRecords.ts) and the
 * short link (qrTraffic.ts). The callers check type and size first.
 * A photo, and Photos -> PDF with its page images, can be opened in the photo viewer: those also get the viewer link (qrViewer.ts),
 * which is what the generator puts into the QR code. Page images are stored before the PDF and all count against the quota; if
 * anything fails, every file already stored is deleted again.
 */
import crypto from 'crypto';
import { deleteManagedImage, uploadImageWithSize } from '../integrations/imageStorage';
import { qrDailyUploadLimit, recordQrUpload, uploadsInLast24h, usedQrBytes, type QrPageImage } from './qrUploadRecords';
import { newQrPublicId, qrShortLink } from './qrTraffic';
import { qrViewerLink } from './qrViewer';
import type { QrUploadKind } from './qrLimits';

const MB = 1024 * 1024;
/** Page images stored at the same time (a 30-page PDF is not 30 round trips in a row, nor 30 at once). */
const PAGE_UPLOAD_PARALLEL = 4;

export type QrStoreFailure = { ok: false; status: 413 | 429 | 500; body: { code?: string; message: string } };
export type QrStoreResult =
  | { ok: true; url: string; publicId: string; viewerUrl: string | null; sizeBytes: number; brandingRemoved: boolean }
  | QrStoreFailure;

/** A cleaned page JPEG from imagesToPdf.buildPdfWithPages. */
export interface QrPageInput { buffer: Buffer; width: number; height: number }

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

/** Stores the pages in order, a few at a time; every url that made it is pushed to `stored` (for the clean-up), even when one fails. */
async function storePages(pages: QrPageInput[], stored: string[]): Promise<QrPageImage[]> {
  const result: QrPageImage[] = [];
  for (let start = 0; start < pages.length; start += PAGE_UPLOAD_PARALLEL) {
    const batch = pages.slice(start, start + PAGE_UPLOAD_PARALLEL);
    const settled = await Promise.allSettled(batch.map((p) => uploadImageWithSize({
      buffer: p.buffer, mimetype: 'image/jpeg', folderName: 'qr-uploads', filename: `page-${Date.now()}-${crypto.randomUUID()}.jpg`,
    })));
    settled.forEach((s) => { if (s.status === 'fulfilled') stored.push(s.value.url); });
    const failed = settled.find((s): s is PromiseRejectedResult => s.status === 'rejected');
    if (failed) throw failed.reason;
    settled.forEach((s, i) => {
      const { url, bytes } = (s as PromiseFulfilledResult<{ url: string; bytes: number }>).value;
      result.push({ url, bytes, width: batch[i].width, height: batch[i].height });
    });
  }
  return result;
}

export async function storeQrFile(params: {
  userId: string; kind: QrUploadKind; buffer: Buffer; mime: string; ext: string; quotaBytes: number;
  pages?: QrPageInput[]; title?: string | null; brandingRemoved?: boolean;
}): Promise<QrStoreResult> {
  const { userId, kind, buffer, mime, ext, quotaBytes, pages = [], title = null, brandingRemoved = false } = params;
  const incoming = buffer.length + pages.reduce((sum, p) => sum + p.buffer.length, 0);
  const refusal = await qrStoreRefusal(userId, quotaBytes, incoming);
  if (refusal) return refusal;
  const filename = `${kind}-${Date.now()}-${crypto.randomUUID()}.${ext}`;
  const publicId = newQrPublicId();
  const stored: string[] = [];
  try {
    const pageImages = await storePages(pages, stored);
    // The quota check above used the upload's size (an upper bound); the record keeps what was stored (a photo becomes a smaller
    // WebP), because every counted open of the short link adds sizeBytes to the owner's monthly traffic.
    const file = await uploadImageWithSize({ buffer, mimetype: mime, folderName: 'qr-uploads', filename });
    stored.push(file.url);
    await recordQrUpload({ userId, kind, mimeType: file.mimetype, sizeBytes: file.bytes, buffer, url: file.url, publicId, title, pageImages, brandingRemoved });
    const viewable = kind === 'image' || pageImages.length > 0;
    return { ok: true, url: qrShortLink(publicId), publicId, viewerUrl: viewable ? qrViewerLink(publicId) : null, sizeBytes: file.bytes, brandingRemoved };
  } catch (e) {
    // Stored but not recorded: never leave a file nobody can find or take down.
    for (const url of stored) await deleteManagedImage(url);
    console.error('[qrUploads] upload failed:', e instanceof Error ? e.message : e);
    return { ok: false, status: 500, body: { message: 'Upload failed. Please try again.' } };
  }
}
