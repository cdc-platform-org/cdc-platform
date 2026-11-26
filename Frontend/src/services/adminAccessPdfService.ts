// Admin "წვდომის PDF-ის გენერატორი" API client (Backend routes/admin/adminAccessPdf.ts,
// logic services/etsy/platformAccess.ts). One access page per product + platform.
import apiClient from './apiClient';

export type AccessPlatform = 'ETSY' | 'GUMROAD' | 'CREATIVE_MARKET' | 'SHOPIFY' | 'PAYHIP' | 'OTHER';

export const ACCESS_PLATFORMS: Array<{ key: AccessPlatform; label: string }> = [
  { key: 'ETSY', label: 'Etsy' },
  { key: 'GUMROAD', label: 'Gumroad' },
  { key: 'CREATIVE_MARKET', label: 'Creative Market' },
  { key: 'SHOPIFY', label: 'Shopify' },
  { key: 'PAYHIP', label: 'Payhip' },
  { key: 'OTHER', label: 'Other' },
];

export interface AccessPageView {
  pageId: string;
  productId: string;
  platform: AccessPlatform;
  platformLabel: string;
  url: string | null;
  requireOrderUnlock: boolean;
  isActive: boolean;
  thankYouLine: string | null;
  downloadCount: number;
  unlockedOrders: number;
  createdAt: string;
}

export async function searchAccessProducts(q: string): Promise<Array<{ id: string; title: string }>> {
  const res = await apiClient.get<{ data: Array<{ id: string; title: string }> }>('/admin/access-pdf/products', { params: { q } });
  return res.data.data;
}

export async function listAccessPages(productId: string): Promise<AccessPageView[]> {
  const res = await apiClient.get<{ data: AccessPageView[] }>('/admin/access-pdf/pages', { params: { productId } });
  return res.data.data;
}

export async function generateAccessPage(body: { productId: string; platform: AccessPlatform; platformName?: string; thankYouLine?: string | null; requireOrderUnlock?: boolean }): Promise<AccessPageView> {
  const res = await apiClient.post<{ data: AccessPageView }>('/admin/access-pdf/generate', body);
  return res.data.data;
}

export async function updateAccessPage(pageId: string, body: { requireOrderUnlock?: boolean; isActive?: boolean; thankYouLine?: string | null }): Promise<AccessPageView> {
  const res = await apiClient.put<{ data: AccessPageView }>(`/admin/access-pdf/pages/${pageId}`, body);
  return res.data.data;
}

export async function regenerateAccessLink(pageId: string): Promise<AccessPageView> {
  const res = await apiClient.post<{ data: AccessPageView }>(`/admin/access-pdf/pages/${pageId}/regenerate`);
  return res.data.data;
}

/** Downloads CDC_Studio_Download_Access.pdf in the browser. */
export async function downloadAccessPdf(pageId: string): Promise<void> {
  const res = await apiClient.get<Blob>(`/admin/access-pdf/pages/${pageId}/pdf`, { responseType: 'blob' });
  const url = URL.createObjectURL(res.data);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'CDC_Studio_Download_Access.pdf';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
