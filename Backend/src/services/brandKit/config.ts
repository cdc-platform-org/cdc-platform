/**
 * CDC Studio brand kit: the single source for every marketing visual
 * (carousel slides, stories, pins, reel overlays). Templates live in
 * ./templates/, text outlining in ./typography.ts, the reel normaliser in ./reel.ts.
 *
 * No settings table exists for marketing visuals, so the brand kit is a typed
 * config with optional BRAND_KIT_* env overrides (colours as #RRGGBB, the
 * watermark opacity 0.05-0.2, the short URL shown on CTA slides).
 */
export interface BrandKit {
  name: string;
  wordmark: string;
  palette: { background: string; surface: string; ink: string; accent: string; muted: string; rule: string };
  fonts: { display: FontFamily; text: FontFamily };
  watermark: { opacity: number; scale: number };
  shortUrl: { ka: string; en: string };
}

export type FontFamily = 'noto-serif-georgian' | 'noto-sans-georgian';

const HEX = /^#[0-9a-f]{6}$/i;
const color = (env: string, fallback: string) => {
  const v = (process.env[env] || '').trim();
  return HEX.test(v) ? v : fallback;
};

/** Read at call time so tests and env changes apply without a restart. */
export function brandKit(): BrandKit {
  const opacity = Number(process.env.BRAND_KIT_WATERMARK_OPACITY);
  return {
    name: 'CDC Studio',
    wordmark: 'CDC STUDIO',
    palette: {
      // Warm paper + deep green ink + brass accent: the editorial palette PR 88 introduced, kept for continuity.
      background: color('BRAND_KIT_BACKGROUND', '#F5F2E9'),
      surface: color('BRAND_KIT_SURFACE', '#FBF9F4'),
      ink: color('BRAND_KIT_INK', '#17332F'),
      accent: color('BRAND_KIT_ACCENT', '#B99A66'),
      muted: color('BRAND_KIT_MUTED', '#6E7A74'),
      rule: color('BRAND_KIT_RULE', '#CFC6B3'),
    },
    // Both families ship Georgian + Latin subsets (bundled @fontsource WOFFs), so no system font is ever used.
    fonts: { display: 'noto-serif-georgian', text: 'noto-sans-georgian' },
    watermark: { opacity: Number.isFinite(opacity) && opacity >= 0.05 && opacity <= 0.2 ? opacity : 0.1, scale: 1 },
    shortUrl: {
      ka: (process.env.BRAND_KIT_SHORT_URL_KA || 'cdc.org.ge/store').trim(),
      en: (process.env.BRAND_KIT_SHORT_URL_EN || 'cdc.org.ge/store').trim(),
    },
  };
}

export type Locale = 'ka' | 'en';

/** Fixed marketing copy per locale. No emoji anywhere (brand rule). */
export const COPY: Record<Locale, Record<string, string>> = {
  ka: {
    newCollection: 'ახალი კოლექცია',
    detail: 'დეტალი ახლოდან',
    sizesTitle: 'ბეჭდვის ზომები',
    sizesLead: 'ერთი შეძენა — ყველა პოპულარული ჩარჩო. ფაილები 300 DPI.',
    sizesNote: 'პროპორციები მასშტაბშია. ზუსტი ფაილები აღწერაშია.',
    inRoom: 'ინტერიერში',
    shopCta: 'CDC მაღაზია',
    shopEtsy: 'CDC მაღაზია',
    priceFrom: 'ფასი',
    newDrop: 'ახალი',
    storyCta: 'ბმული პროფილშია',
    pinCta: 'ნახეთ კოლექცია',
    instantDownload: 'ციფრული ფაილი, მყისიერი ჩამოტვირთვა',
  },
  en: {
    newCollection: 'New collection',
    detail: 'A closer look',
    sizesTitle: 'Print sizes',
    sizesLead: 'One purchase, every popular frame. 300 DPI files.',
    sizesNote: 'Proportions drawn to scale. Exact files listed in the description.',
    inRoom: 'In the room',
    shopCta: 'Shop on Etsy',
    shopEtsy: 'Shop on Etsy',
    priceFrom: 'Price',
    newDrop: 'New drop',
    storyCta: 'Link in bio',
    pinCta: 'See the collection',
    instantDownload: 'Digital file, instant download',
  },
};
