/**
 * Marketplaces a studio download page (EtsyAccessPage kind STUDIO) can be
 * made for. Exports: PLATFORMS, PlatformKey, platformLabel, isEtsyPage,
 * normalizeOrderRef. Etsy keeps its strict digits-only order numbers (and the
 * imported-orders CSV check); other shops get a free-form order reference.
 */
export const PLATFORMS = {
  ETSY: 'Etsy',
  GUMROAD: 'Gumroad',
  CREATIVE_MARKET: 'Creative Market',
  SHOPIFY: 'Shopify',
  PAYHIP: 'Payhip',
  OTHER: 'Other',
} as const;
export type PlatformKey = keyof typeof PLATFORMS;

/** null/undefined platform = the Etsy publisher's page (rows made before platforms existed). */
export const isEtsyPage = (page: { platform?: string | null }) => !page.platform || page.platform === 'ETSY';

/** Name shown to the buyer (portal, PDF). */
export function platformLabel(page: { platform?: string | null; platformName?: string | null }): string {
  if (isEtsyPage(page)) return 'Etsy';
  if (page.platform === 'OTHER') return page.platformName?.trim() || 'our shop';
  return PLATFORMS[page.platform as PlatformKey] ?? page.platformName ?? 'our shop';
}

/** Non-Etsy order reference: letters, digits and # . _ - (3–64 chars), case kept as typed but compared upper-case. */
export function normalizeOrderRef(raw: unknown): string | null {
  const v = String(raw ?? '').trim().replace(/\s+/g, '').toUpperCase();
  return /^[A-Z0-9#._-]{3,64}$/.test(v) ? v : null;
}
