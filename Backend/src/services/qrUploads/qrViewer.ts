/**
 * Service (qrUploads). The public photo viewer behind a QR made from a photo or from Photos -> PDF. The QR holds
 * `<site>/qr/<publicId>` (Frontend pages/qr/[id].tsx; API routes/qrViewer.ts), so a phone opens the photos at once in the browser
 * instead of a raw PDF ("download file?"). Photos -> PDF keeps its pages as web images next to the PDF (qrStore.ts); the PDF stays
 * a secondary download through its counted short link (/q/<publicId>). A single photo shows its one stored image.
 * Each open counts the photos' bytes against the owner's monthly traffic (qrTraffic.ts countQrOpen), once per visitor per 24 h;
 * a used-up month answers 'limit'. Documents and videos have no viewer (their QR holds the /q short link): 'missing'.
 * The CDC corner button: qrBranding.ts.
 */
import { prisma } from '../../lib/prisma';
import { QR_TIER_LIMITS, qrTierOf } from './qrLimits';
import { countQrOpen, isQrPublicId, qrShortLink } from './qrTraffic';
import { parsePageImages } from './qrUploadRecords';
import { showsCdcButton } from './qrBranding';

const siteBase = () => (process.env.FRONTEND_URL || 'https://cdc.org.ge').replace(/\/+$/, '');

/** The link that goes into the QR code of a photo or a Photos -> PDF upload. */
export const qrViewerLink = (publicId: string): string => `${siteBase()}/qr/${publicId}`;

export interface QrViewerPayload {
  title: string | null;
  /** In order; width/height are known for Photos -> PDF pages (no layout jump while they load), null for a single photo. */
  pages: { url: string; width: number | null; height: number | null }[];
  /** Counted short link of the PDF (secondary download); null for a single photo. */
  pdfUrl: string | null;
  showCdcButton: boolean;
}

export type QrViewerResult = { status: 'ok'; view: QrViewerPayload } | { status: 'missing' } | { status: 'limit' };

export async function openQrViewer(publicId: string, visitor: string, now = new Date()): Promise<QrViewerResult> {
  if (!isQrPublicId(publicId)) return { status: 'missing' };
  const row = await prisma.qrUpload.findUnique({
    where: { publicId },
    select: { userId: true, kind: true, url: true, sizeBytes: true, deletedAt: true, title: true, pageImages: true, pageImageBytes: true, brandingRemoved: true },
  });
  if (!row || row.deletedAt) return { status: 'missing' };
  const pages = parsePageImages(row.pageImages);
  if (!pages && row.kind !== 'image') return { status: 'missing' };

  const tier = await qrTierOf(row.userId, now);
  const counted = await countQrOpen({
    userId: row.userId, bytes: pages ? row.pageImageBytes : row.sizeBytes, capBytes: QR_TIER_LIMITS[tier].trafficBytesPerMonth,
    dedupeKey: `view:${publicId}:${visitor}`, now,
  });
  if (counted === 'limit') return { status: 'limit' };
  return {
    status: 'ok',
    view: {
      title: row.title,
      pages: pages ? pages.map(({ url, width, height }) => ({ url, width, height })) : [{ url: row.url, width: null, height: null }],
      pdfUrl: pages && row.kind === 'document' ? qrShortLink(publicId) : null,
      showCdcButton: showsCdcButton(row.brandingRemoved, tier !== 'free'),
    },
  };
}
