// Shared shapes of the NFC business card: what the public page draws, what the admin panel edits, the on-screen labels.
// The backend twin of these types is Backend/src/services/nfcCards/cardService.ts (keep the two in step).

export const NFC_THEMES = ['cdc-neon', 'dark', 'light'] as const;
export type NfcTheme = (typeof NFC_THEMES)[number];

export const SOCIAL_KINDS = ['facebook', 'linkedin', 'instagram', 'telegram', 'youtube', 'github', 'custom'] as const;
export type SocialKind = (typeof SOCIAL_KINDS)[number];

export interface NfcSocialLink {
  id: string;
  kind: SocialKind;
  url: string;
  title: string | null;
  order: number;
}

/** Everything the card face needs. Both the public page and the admin live preview feed the same view with this. */
export interface NfcCardContent {
  fullName: string;
  fullNameKa: string | null;
  jobTitle: string;
  jobTitleKa: string | null;
  organization: string;
  bio: string | null;
  bioKa: string | null;
  avatarUrl: string | null;
  theme: string;
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  websiteUrl: string | null;
  socialLinks: NfcSocialLink[];
}

/** GET /api/public/nfc-cards/:token */
export interface PublicNfcCard extends NfcCardContent {
  qrSvg: string;
}

/** GET /api/admin/nfc-cards */
export interface AdminNfcCard extends NfcCardContent {
  id: string;
  secretToken: string;
  nfcUrl: string;
  isActive: boolean;
  tapCount: number;
  contactSaveCount: number;
  lastTapAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Text on the card face (from public/locales/<lang>/nfcCard.json). */
export interface NfcCardLabels {
  saveToContacts: string;
  saveToContactsAlt: string;
  whatsapp: string;
  showQr: string;
  qrTitle: string;
  qrHint: string;
  close: string;
  digitalCard: string;
}

export const DEFAULT_ORGANIZATION = 'Center of Digital Careers (CDC)';
