// Small pure helpers of the NFC card face: which language to show, safe links, display text.
import type { NfcCardContent, NfcSocialLink, SocialKind } from './types';

export const SOCIAL_DEFAULT_LABELS: Record<SocialKind, string> = {
  facebook: 'Facebook',
  linkedin: 'LinkedIn',
  instagram: 'Instagram',
  telegram: 'Telegram',
  youtube: 'YouTube',
  github: 'GitHub',
  custom: 'Link',
};

/** The Georgian twin only on the Georgian page, and only when the admin filled it in; otherwise the English primary text. */
export function pickText(primary: string | null | undefined, ka: string | null | undefined, lang: string): string {
  return (lang === 'ka' && ka?.trim() ? ka : primary ?? '').trim();
}

/** Languages the card can be shown in: always English, plus Georgian when any Georgian twin exists. */
export function availableLanguages(card: Pick<NfcCardContent, 'fullNameKa' | 'jobTitleKa' | 'bioKa'>): string[] {
  return card.fullNameKa?.trim() || card.jobTitleKa?.trim() || card.bioKa?.trim() ? ['ka', 'en'] : ['en'];
}

/** "AB" from "Ia Tavdishvili": first letter of the first and last word. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '·';
  const first = Array.from(words[0])[0] ?? '';
  const last = words.length > 1 ? Array.from(words[words.length - 1])[0] ?? '' : '';
  return `${first}${last}`.toUpperCase();
}

/** Only http(s) links are ever rendered as anchors (the API validates too; this is the second lock). */
export function safeHref(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

/** "+995 551 14 14 11" -> "+995551141411" for tel: / wa.me. */
export function dialDigits(value: string): string {
  const digits = value.replace(/\D/g, '');
  return value.trim().startsWith('+') ? `+${digits}` : digits;
}

export const telHref = (phone: string) => `tel:${dialDigits(phone)}`;
export const waHref = (number: string) => `https://wa.me/${dialDigits(number).replace(/^\+/, '')}`;
export const mailHref = (email: string) => `mailto:${email.trim()}`;

/** "https://www.cdc.org.ge/en/" -> "www.cdc.org.ge/en" */
export function displayUrl(url: string): string {
  return url.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
}

export function socialText(link: Pick<NfcSocialLink, 'kind' | 'title'>): string {
  return link.title?.trim() || SOCIAL_DEFAULT_LABELS[link.kind];
}
