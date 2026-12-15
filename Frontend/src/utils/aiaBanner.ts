// Aia main banner: content shape (stored as SiteContent page "aia-banner", validated by Backend/src/services/cms/aiaBannerSchema.ts)
// and the rule that picks what a visitor sees. Georgian site -> the `ka` slot; every other language -> the `en` slot; an empty or
// broken slot falls back to the other one, so a visitor never gets a broken image. Used by components/aia/AiaBanner.tsx and by the
// admin preview (components/admin/banners/), so the preview shows exactly what the site shows.
export interface AiaBannerSlot {
  imageUrl: string;
  showText: boolean;
  title: string;
  slogan: string;
  /** Optional button; shown only when both are filled. */
  ctaLabel: string;
  ctaUrl: string;
}
export interface AiaBannerContent {
  schemaVersion: 1;
  ka: AiaBannerSlot;
  en: AiaBannerSlot;
  /** Active window, UTC calendar days inclusive, '' = open ended. */
  activeFrom: string;
  activeTo: string;
}
export type AiaBannerLang = 'ka' | 'en';

export const EMPTY_BANNER_SLOT: AiaBannerSlot = { imageUrl: '', showText: false, title: '', slogan: '', ctaLabel: '', ctaUrl: '' };
export const EMPTY_BANNER: AiaBannerContent = { schemaVersion: 1, ka: EMPTY_BANNER_SLOT, en: EMPTY_BANNER_SLOT, activeFrom: '', activeTo: '' };

/** Accepts whatever the API returned (null, partial, old shape) and always yields a complete, safe object. */
export function normalizeBanner(raw: unknown): AiaBannerContent {
  const slot = (value: unknown): AiaBannerSlot => {
    const v = (value && typeof value === 'object' ? value : {}) as Partial<AiaBannerSlot>;
    return {
      imageUrl: typeof v.imageUrl === 'string' ? v.imageUrl : '',
      showText: v.showText === true,
      title: typeof v.title === 'string' ? v.title : '',
      slogan: typeof v.slogan === 'string' ? v.slogan : '',
      ctaLabel: typeof v.ctaLabel === 'string' ? v.ctaLabel : '',
      ctaUrl: typeof v.ctaUrl === 'string' ? v.ctaUrl : '',
    };
  };
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<AiaBannerContent>;
  return { schemaVersion: 1, ka: slot(r.ka), en: slot(r.en), activeFrom: typeof r.activeFrom === 'string' ? r.activeFrom : '', activeTo: typeof r.activeTo === 'string' ? r.activeTo : '' };
}

/** Inside the admin-set window (UTC days, inclusive)? Empty bounds are open. Compared as YYYY-MM-DD strings, which sort correctly. */
export function isBannerActive(content: AiaBannerContent, now: Date = new Date()): boolean {
  const today = now.toISOString().slice(0, 10);
  return (!content.activeFrom || today >= content.activeFrom) && (!content.activeTo || today <= content.activeTo);
}

/** Which slots to try, in order, for a site language. Slots without an image are skipped. */
export function bannerCandidates(content: AiaBannerContent, locale: string | undefined): { lang: AiaBannerLang; slot: AiaBannerSlot }[] {
  const order: AiaBannerLang[] = locale === 'ka' ? ['ka', 'en'] : ['en', 'ka'];
  return order.map((lang) => ({ lang, slot: content[lang] })).filter((c) => c.slot.imageUrl.trim() !== '');
}
