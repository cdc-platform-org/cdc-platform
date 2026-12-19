// API client of the public photo viewer (pages/qr/[id].tsx): the photos behind a QR code made from a photo or from Photos -> PDF.
// Backend routes/qrViewer.ts, GET /api/qr-view/:publicId (no sign-in). Called from the visitor's browser on purpose: each open counts
// against the code owner's monthly traffic per visitor address, which a server-side fetch would hide.
import { isAxiosError } from 'axios';
import apiClient from './apiClient';

export interface QrViewerPage { url: string; width: number | null; height: number | null }
export interface QrViewerData {
  title: string | null;
  pages: QrViewerPage[];
  /** Secondary PDF download (Photos -> PDF only). */
  pdfUrl: string | null;
  /** The server's decision: free QR (or the owner stopped paying) = true. */
  showCdcButton: boolean;
}

export type QrViewerResult = { status: 'ok'; data: QrViewerData } | { status: 'missing' | 'limit' | 'error' };

export const isQrViewerId = (id: unknown): id is string => typeof id === 'string' && /^[A-Za-z0-9]{10}$/.test(id);

export async function fetchQrViewer(publicId: string): Promise<QrViewerResult> {
  try {
    const { data } = await apiClient.get<{ data: QrViewerData }>(`/qr-view/${encodeURIComponent(publicId)}`, { silent401: true, timeout: 20_000 });
    return { status: 'ok', data: data.data };
  } catch (err) {
    const code = isAxiosError(err) ? err.response?.status : undefined;
    if (code === 404) return { status: 'missing' };
    if (code === 429 && (err as { response?: { data?: { code?: string } } }).response?.data?.code === 'TRAFFIC_LIMIT') return { status: 'limit' };
    return { status: 'error' };
  }
}
