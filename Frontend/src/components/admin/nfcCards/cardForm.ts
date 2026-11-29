// Form state of the NFC card editor: empty / from-card conversions, client-side validation (mirrors the server's Zod
// rules in Backend/src/schemas/nfcCardSchemas.ts, which stay the authority) and the live-preview content.
import { at } from '../../../i18n/admin';
import { safeHref } from '../../nfcCard/cardUtils';
import { DEFAULT_ORGANIZATION } from '../../nfcCard/types';
import type { AdminNfcCard, NfcCardContent } from '../../nfcCard/types';
import type { NfcCardForm } from '../../../services/nfcCardService';

export const MAX_SOCIAL_LINKS = 12;
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
/** The owner's NFC chip budget (NTAG213): the written link must stay under this many bytes. */
export const NFC_URL_MAX_BYTES = 45;

export function emptyForm(): NfcCardForm {
  return {
    fullName: '',
    fullNameKa: '',
    jobTitle: '',
    jobTitleKa: '',
    organization: DEFAULT_ORGANIZATION,
    bio: '',
    bioKa: '',
    theme: 'cdc-neon',
    phone: '',
    whatsapp: '',
    email: '',
    websiteUrl: '',
    socialLinks: [],
    isActive: true,
  };
}

export function formFromCard(card: AdminNfcCard): NfcCardForm {
  return {
    fullName: card.fullName,
    fullNameKa: card.fullNameKa ?? '',
    jobTitle: card.jobTitle,
    jobTitleKa: card.jobTitleKa ?? '',
    organization: card.organization,
    bio: card.bio ?? '',
    bioKa: card.bioKa ?? '',
    theme: card.theme,
    phone: card.phone ?? '',
    whatsapp: card.whatsapp ?? '',
    email: card.email ?? '',
    websiteUrl: card.websiteUrl ?? '',
    socialLinks: card.socialLinks.map((l) => ({ id: l.id, kind: l.kind, url: l.url, title: l.title ?? '' })),
    isActive: card.isActive,
  };
}

const phoneOk = (value: string) => {
  const digits = value.replace(/\D/g, '');
  return /^\+?[\d\s().-]+$/.test(value) && digits.length >= 5 && digits.length <= 15;
};

/** First problem found, already translated; null when the form can be sent. */
export function validateForm(form: NfcCardForm): string | null {
  if (form.fullName.trim().length < 2) return at('Enter the full name.');
  if (form.jobTitle.trim().length < 2) return at('Enter the job title.');
  if (form.phone.trim() && !phoneOk(form.phone.trim())) return at('Enter the phone number like +995 551 14 14 11.');
  if (form.whatsapp.trim() && !phoneOk(form.whatsapp.trim())) return at('Enter the WhatsApp number like +995 551 14 14 11.');
  if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) return at('Enter a valid e-mail address.');
  if (form.websiteUrl.trim() && !safeHref(form.websiteUrl.trim())) return at('The website must be a full link starting with https://');
  if (form.socialLinks.length > MAX_SOCIAL_LINKS) return at('At most 12 links.');
  for (const link of form.socialLinks) {
    if (!safeHref(link.url.trim())) return at('Every social link needs a full link starting with https://');
  }
  return null;
}

/** What the live preview draws for the form as it is right now (empty names get a placeholder so the layout is visible). */
export function previewContent(form: NfcCardForm, avatarUrl: string | null): NfcCardContent {
  return {
    fullName: form.fullName.trim() || at('Full name'),
    fullNameKa: form.fullNameKa.trim() || null,
    jobTitle: form.jobTitle.trim() || at('Job title'),
    jobTitleKa: form.jobTitleKa.trim() || null,
    organization: form.organization.trim() || DEFAULT_ORGANIZATION,
    bio: form.bio.trim() || null,
    bioKa: form.bioKa.trim() || null,
    avatarUrl,
    theme: form.theme,
    phone: form.phone.trim() || null,
    whatsapp: form.whatsapp.trim() || null,
    email: form.email.trim() || null,
    websiteUrl: form.websiteUrl.trim() || null,
    socialLinks: form.socialLinks.map((l, index) => ({ id: l.id ?? `new-${index}`, kind: l.kind, url: l.url.trim(), title: l.title.trim() || null, order: index })),
  };
}

/** Message of a failed API call: the server's first validation error or message, else the given fallback. */
export function apiErrorMessage(err: unknown, fallback: string): string {
  const data = (err as { response?: { data?: { message?: string; errors?: { message?: string }[] } } } | null)?.response?.data;
  return data?.errors?.[0]?.message ?? data?.message ?? fallback;
}

export function urlBytes(url: string): number {
  return new TextEncoder().encode(url).length;
}

/** Clipboard write with a fallback for browsers / http pages without the async API. */
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(area);
      return ok;
    } catch {
      return false;
    }
  }
}

export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** "Ia Tavdishvili" -> "Ia_Tavdishvili" (ASCII only) for downloaded QR file names. */
export function fileSlug(name: string): string {
  return name.normalize('NFKD').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'CDC_Card';
}
