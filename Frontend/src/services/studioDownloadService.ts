// Client for the English buyer download portal (/en/studio-download/<token>).
// Backend: Backend/src/routes/studioDownload.ts. The device token from the
// unlock is kept in this browser's localStorage (never in the URL).
import apiClient from './apiClient';

const KEY = 'cdc_studio_download_';

export function readDeviceToken(token: string): string | null {
  try {
    return window.localStorage.getItem(KEY + token);
  } catch {
    return null;
  }
}

export function saveDeviceToken(token: string, device: string) {
  try {
    window.localStorage.setItem(KEY + token, device);
  } catch {
    /* private mode: the buyer unlocks again next time */
  }
}

export interface PortalFile {
  index: number;
  name: string;
  format: string;
  widthPx?: number;
  heightPx?: number;
  dpi?: number;
  bytes?: number;
}

export interface PortalView {
  title: string;
  imageUrl: string | null;
  requireOrderUnlock: boolean;
  unlocked: boolean;
  /** Marketplace the buyer bought on (Etsy, Gumroad, ...). */
  platformName?: string;
  description?: string;
  files?: PortalFile[];
  totalBytes?: number;
}

const headers = (token: string) => {
  const d = readDeviceToken(token);
  return d ? { 'X-Etsy-Access-Token': d } : {};
};

export async function getPortal(token: string): Promise<PortalView> {
  const res = await apiClient.get<{ data: PortalView }>(`/studio-download/${encodeURIComponent(token)}`, { headers: headers(token) });
  return res.data.data;
}

export async function unlockPortal(token: string, orderNumber: string, email: string): Promise<void> {
  const res = await apiClient.post<{ data: { token: string } }>(`/studio-download/${encodeURIComponent(token)}/unlock`, { orderNumber, email });
  saveDeviceToken(token, res.data.data.token);
}

export async function fileLink(token: string, index: number): Promise<string> {
  const res = await apiClient.get<{ data: { url: string } }>(`/studio-download/${encodeURIComponent(token)}/files/${index}`, { headers: headers(token) });
  return res.data.data.url;
}

/** Absolute URL of the ZIP (a 10-minute ticket), for a plain browser download. */
export async function bundleLink(token: string): Promise<string> {
  const res = await apiClient.post<{ data: { url: string } }>(`/studio-download/${encodeURIComponent(token)}/bundle-ticket`, {}, { headers: headers(token) });
  const base = (apiClient.defaults.baseURL || '').replace(/\/api\/?$/, '');
  return `${base}${res.data.data.url}`;
}
