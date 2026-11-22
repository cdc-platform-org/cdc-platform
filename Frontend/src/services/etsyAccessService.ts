// API client for the hidden Etsy buyer pages — public side (pages/etsy/[slug].tsx)
// and admin side (pages/admin/etsy-access.tsx). Backend: routes/etsyAccess.ts
// and routes/admin/adminEtsyAccess.ts.
import apiClient from './apiClient';

const TOKEN_PREFIX = 'cdc_etsy_access_';

// The device token stays in this browser only (never in the URL).
export function readEtsyToken(slug: string): string | null {
  try {
    return window.localStorage.getItem(TOKEN_PREFIX + slug);
  } catch {
    return null;
  }
}

export function saveEtsyToken(slug: string, token: string) {
  try {
    window.localStorage.setItem(TOKEN_PREFIX + slug, token);
  } catch {
    // Private mode: access then lasts for this tab only.
  }
}

function tokenHeader(token: string | null) {
  return token ? { headers: { 'X-Etsy-Access-Token': token } } : {};
}

export interface EtsyExtraLink {
  label: string;
  url: string;
}

export interface EtsyPageProduct {
  id: string;
  title: string;
  titleEn: string | null;
  description: string;
  descriptionEn: string | null;
  imageUrl: string;
  fileNames: string[];
}

export type EtsyPageView =
  | { locked: true; title: string }
  | { locked: false; title: string; intro: string; products: EtsyPageProduct[]; extraLinks: EtsyExtraLink[] };

export async function getEtsyPage(slug: string, token: string | null): Promise<EtsyPageView> {
  const res = await apiClient.get<{ data: EtsyPageView }>(`/etsy-access/${encodeURIComponent(slug)}`, tokenHeader(token));
  return res.data.data;
}

export async function unlockEtsyPage(slug: string, orderNumber: string, email: string): Promise<string> {
  const res = await apiClient.post<{ data: { token: string } }>(`/etsy-access/${encodeURIComponent(slug)}/unlock`, { orderNumber, email });
  return res.data.data.token;
}

export async function getEtsyDownloads(slug: string, token: string | null, productId: string): Promise<{ name: string; url: string }[]> {
  const res = await apiClient.get<{ data: { files: { name: string; url: string }[] } }>(
    `/etsy-access/${encodeURIComponent(slug)}/products/${encodeURIComponent(productId)}/download`,
    tokenHeader(token)
  );
  return res.data.data.files;
}

// ---------- admin ----------

export interface EtsyAccessPage {
  id: string;
  slug: string;
  title: string;
  intro: string;
  productIds: string[];
  extraLinks: EtsyExtraLink[];
  isActive: boolean;
  requireImportedOrder: boolean;
  maxDevicesPerOrder: number;
  claimsCount?: number;
  createdAt: string;
}

export type EtsyAccessPagePayload = Omit<EtsyAccessPage, 'id' | 'slug' | 'claimsCount' | 'createdAt'>;

export interface EtsyAccessClaim {
  id: string;
  orderNumber: string;
  email: string;
  ip: string | null;
  userAgent: string | null;
  revoked: boolean;
  createdAt: string;
  lastSeenAt: string;
  imported: boolean;
  orderBlocked: boolean;
}

export interface EtsyOrder {
  id: string;
  orderNumber: string;
  buyerEmail: string | null;
  buyerName: string | null;
  blocked: boolean;
  createdAt: string;
}

export async function adminListEtsyPages(): Promise<EtsyAccessPage[]> {
  return (await apiClient.get<{ data: EtsyAccessPage[] }>('/admin/etsy-access/pages')).data.data;
}

export async function adminCreateEtsyPage(payload: EtsyAccessPagePayload): Promise<EtsyAccessPage> {
  return (await apiClient.post<{ data: EtsyAccessPage }>('/admin/etsy-access/pages', payload)).data.data;
}

export async function adminUpdateEtsyPage(id: string, payload: Partial<EtsyAccessPagePayload>): Promise<EtsyAccessPage> {
  return (await apiClient.put<{ data: EtsyAccessPage }>(`/admin/etsy-access/pages/${id}`, payload)).data.data;
}

export async function adminDeleteEtsyPage(id: string): Promise<void> {
  await apiClient.delete(`/admin/etsy-access/pages/${id}`);
}

export async function adminRegenerateEtsyLink(id: string): Promise<EtsyAccessPage> {
  return (await apiClient.post<{ data: EtsyAccessPage }>(`/admin/etsy-access/pages/${id}/regenerate-link`)).data.data;
}

export async function adminListEtsyClaims(pageId: string): Promise<EtsyAccessClaim[]> {
  return (await apiClient.get<{ data: EtsyAccessClaim[] }>(`/admin/etsy-access/pages/${pageId}/claims`)).data.data;
}

export async function adminRevokeEtsyClaim(claimId: string): Promise<void> {
  await apiClient.post(`/admin/etsy-access/claims/${claimId}/revoke`);
}

export async function adminListEtsyOrders(q = ''): Promise<{ orders: EtsyOrder[]; total: number }> {
  return (await apiClient.get<{ data: { orders: EtsyOrder[]; total: number } }>('/admin/etsy-access/orders', { params: q ? { q } : {} })).data.data;
}

export async function adminImportEtsyOrders(text: string): Promise<{ imported: number; alreadyKnown: number }> {
  return (await apiClient.post<{ data: { imported: number; alreadyKnown: number } }>('/admin/etsy-access/orders/import', { text })).data.data;
}

export async function adminBlockEtsyOrder(orderNumber: string, blocked: boolean): Promise<EtsyOrder> {
  return (await apiClient.post<{ data: EtsyOrder }>('/admin/etsy-access/orders/block', { orderNumber, blocked })).data.data;
}
