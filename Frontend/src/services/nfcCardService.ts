// API client of the NFC business cards: the admin manager (/api/admin/nfc-cards) and the public unlisted card
// (/api/public/nfc-cards/:token, used by the server-rendered page /c/<token>). Backend: routes/admin/adminNfcCards.ts,
// routes/publicNfcCards.ts. No AI anywhere in this feature.
import apiClient, { API_BASE_URL } from './apiClient';
import type { AdminNfcCard, PublicNfcCard, SocialKind } from '../components/nfcCard/types';

/** Form state of the editor: every text field is a plain string ('' = empty, sent as null by the server). */
export interface NfcCardForm {
  fullName: string;
  fullNameKa: string;
  jobTitle: string;
  jobTitleKa: string;
  organization: string;
  bio: string;
  bioKa: string;
  theme: string;
  phone: string;
  whatsapp: string;
  email: string;
  websiteUrl: string;
  socialLinks: { id?: string; kind: SocialKind; url: string; title: string }[];
  isActive: boolean;
}

const BASE = '/admin/nfc-cards';

export async function listNfcCards(): Promise<AdminNfcCard[]> {
  const { data } = await apiClient.get(BASE);
  return data.data;
}

export async function createNfcCard(form: NfcCardForm): Promise<AdminNfcCard> {
  const { data } = await apiClient.post(BASE, form);
  return data.data;
}

export async function updateNfcCard(id: string, patch: Partial<NfcCardForm>): Promise<AdminNfcCard> {
  const { data } = await apiClient.put(`${BASE}/${id}`, patch);
  return data.data;
}

export async function deleteNfcCard(id: string): Promise<void> {
  await apiClient.delete(`${BASE}/${id}`);
}

export async function rotateNfcCardToken(id: string): Promise<AdminNfcCard> {
  const { data } = await apiClient.post(`${BASE}/${id}/rotate-token`);
  return data.data;
}

export async function uploadNfcCardPhoto(id: string, file: File): Promise<AdminNfcCard> {
  const form = new FormData();
  form.append('photo', file);
  const { data } = await apiClient.post(`${BASE}/${id}/photo`, form);
  return data.data;
}

export async function removeNfcCardPhoto(id: string): Promise<AdminNfcCard> {
  const { data } = await apiClient.delete(`${BASE}/${id}/photo`);
  return data.data;
}

/** The QR file is behind the admin token, so it is fetched as a blob and saved by the caller. */
export async function downloadNfcCardQr(id: string, format: 'png' | 'svg'): Promise<Blob> {
  const { data } = await apiClient.get(`${BASE}/${id}/qr`, { params: { format, size: 1024 }, responseType: 'blob' });
  return data;
}

export async function fetchNfcCardQrSvg(id: string): Promise<string> {
  const { data } = await apiClient.get(`${BASE}/${id}/qr`, { params: { format: 'svg' }, responseType: 'text', transformResponse: (raw) => raw });
  return data as string;
}

/** Public card for the server-rendered page; null for every kind of "not found" (unknown, malformed or switched off). */
export async function fetchPublicNfcCard(token: string): Promise<PublicNfcCard | null> {
  const res = await apiClient.get(`/public/nfc-cards/${encodeURIComponent(token)}`, {
    timeout: 8000,
    validateStatus: (status) => status === 200 || status === 404,
  });
  return res.status === 200 ? (res.data.data as PublicNfcCard) : null;
}

/** Absolute URL of the .vcf: a plain link, so iPhone / Android handle the download natively. */
export function nfcVcardUrl(token: string): string {
  return `${API_BASE_URL}/public/nfc-cards/${encodeURIComponent(token)}/vcard`;
}

/** Counts a tap. Sent by the browser (link-preview bots never run it); a failure is silent on purpose. */
export function sendNfcTap(token: string): void {
  try {
    void fetch(`${API_BASE_URL}/public/nfc-cards/${encodeURIComponent(token)}/tap`, { method: 'POST', keepalive: true, credentials: 'omit' }).catch(() => {});
  } catch {
    /* the card is already on screen; a missed counter is not worth an error */
  }
}
