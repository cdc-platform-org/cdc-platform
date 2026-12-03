/**
 * vCard 3.0 (.vcf) builder for an NFC card, so iPhone (Safari) and Android open the "add contact" sheet directly.
 * Pure: takes plain data, returns the file text. The HTTP headers / counters live in routes/publicNfcCards.ts.
 * Rules implemented: CRLF line endings, text escaping (RFC 2426 section 4), 75-octet line folding that never splits
 * a multi-byte (Georgian) character, base64 PHOTO.
 */
import { SocialLink, socialLabel } from './socialLinks';

export interface VCardInput {
  fullName: string;
  jobTitle: string;
  organization: string;
  bio?: string | null;
  phone?: string | null;
  whatsapp?: string | null;
  email?: string | null;
  websiteUrl?: string | null;
  socialLinks: SocialLink[];
  /** ~300x300 JPEG (see photo.ts); omitted -> the contact is saved without a picture. */
  photoJpeg?: Uint8Array | null;
}

const CRLF = '\r\n';
const FOLD_LIMIT = 75; // octets per physical line, including the leading space of a continuation line

/** Text value escaping: backslash, semicolon, comma, newline. */
export function escapeText(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n').replace(/;/g, '\\;').replace(/,/g, '\\,');
}

/** A URI value must not contain line breaks; nothing else is escaped. */
function cleanUri(value: string): string {
  return value.replace(/[\r\n]+/g, '').trim();
}

/** "+995 551 14 14 11" -> "+995551141411" (what a dialer expects); keeps a leading + only. */
export function normalizePhone(value: string): string {
  const trimmed = value.trim();
  const digits = trimmed.replace(/\D/g, '');
  return trimmed.startsWith('+') ? `+${digits}` : digits;
}

/** Family name = last word, given names = the rest ("Ia Tavdishvili" -> Tavdishvili;Ia). */
export function splitName(fullName: string): { family: string; given: string } {
  const words = fullName.trim().split(/\s+/).filter(Boolean);
  if (words.length <= 1) return { family: words[0] ?? '', given: '' };
  return { family: words[words.length - 1], given: words.slice(0, -1).join(' ') };
}

/** Folds one logical line into physical lines of at most 75 octets (UTF-8), joined with CRLF + space. */
export function foldLine(line: string): string {
  if (Buffer.byteLength(line, 'utf8') <= FOLD_LIMIT) return line;
  const parts: string[] = [];
  let current = '';
  let currentBytes = 0;
  let limit = FOLD_LIMIT; // first line: 75; continuation lines: 74 + the leading space
  for (const char of line) {
    const bytes = Buffer.byteLength(char, 'utf8');
    if (currentBytes + bytes > limit) {
      parts.push(current);
      current = '';
      currentBytes = 0;
      limit = FOLD_LIMIT - 1;
    }
    current += char;
    currentBytes += bytes;
  }
  if (current) parts.push(current);
  return parts.join(`${CRLF} `);
}

export function buildVCard(input: VCardInput): string {
  const lines: string[] = ['BEGIN:VCARD', 'VERSION:3.0', 'PRODID:-//Center of Digital Careers//NFC card//EN'];
  const { family, given } = splitName(input.fullName);
  lines.push(`N:${escapeText(family)};${escapeText(given)};;;`);
  lines.push(`FN:${escapeText(input.fullName.trim())}`);
  if (input.organization.trim()) lines.push(`ORG:${escapeText(input.organization.trim())}`);
  if (input.jobTitle.trim()) lines.push(`TITLE:${escapeText(input.jobTitle.trim())}`);

  const phone = input.phone ? normalizePhone(input.phone) : '';
  if (phone) lines.push(`TEL;TYPE=CELL,VOICE:${phone}`);

  // A WhatsApp number that differs from the phone is a second number; "itemN" groups carry the label Apple shows.
  let item = 0;
  const whatsapp = input.whatsapp ? normalizePhone(input.whatsapp) : '';
  // compared without the leading + so "+995 5.. " and "995 5.." are recognised as the same number
  if (whatsapp && whatsapp.replace(/^\+/, '') !== phone.replace(/^\+/, '')) {
    item += 1;
    lines.push(`item${item}.TEL;TYPE=CELL:${whatsapp}`, `item${item}.X-ABLabel:WhatsApp`);
  }

  if (input.email?.trim()) lines.push(`EMAIL;TYPE=INTERNET,WORK:${escapeText(input.email.trim())}`);
  if (input.websiteUrl?.trim()) lines.push(`URL:${cleanUri(input.websiteUrl)}`);

  for (const link of input.socialLinks) {
    item += 1;
    lines.push(`item${item}.URL:${cleanUri(link.url)}`, `item${item}.X-ABLabel:${escapeText(socialLabel(link))}`);
  }

  if (input.bio?.trim()) lines.push(`NOTE:${escapeText(input.bio.trim())}`);
  if (input.photoJpeg && input.photoJpeg.length > 0) {
    lines.push(`PHOTO;ENCODING=b;TYPE=JPEG:${Buffer.from(input.photoJpeg).toString('base64')}`);
  }
  lines.push('END:VCARD');
  return lines.map(foldLine).join(CRLF) + CRLF;
}

/** ASCII-only slug of a name ("Ia Tavdishvili" -> "Ia_Tavdishvili"); empty for a purely Georgian name. */
export function asciiName(fullName: string): string {
  return fullName
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/** ASCII-only name for the plain `filename=` parameter (a Georgian name in a header value would make Node throw). */
export function vcardFileName(fullName: string): string {
  return `${asciiName(fullName) || 'Contact'}_CDC.vcf`;
}

/** Full Content-Disposition value: inline (opens the contacts sheet) + an RFC 5987 UTF-8 name for the real name. */
export function vcardContentDisposition(fullName: string): string {
  const utf8 = `${fullName.trim().replace(/\s+/g, '_') || 'Contact'}_CDC.vcf`;
  // RFC 5987 attr-char excludes ' ( ) * which encodeURIComponent leaves alone
  const encoded = encodeURIComponent(utf8).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `inline; filename="${vcardFileName(fullName)}"; filename*=UTF-8''${encoded}`;
}
