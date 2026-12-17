// Copy + visual identity of the static share cards served by pages/api/og/page/[key].tsx. One entry per public
// section/tool; a page points its og:image at /api/og/page/<key> (src/utils/seo.ts ogImagePath). Dynamic cards (products,
// courses, articles, books) live in their own routes. `logo` is a path under /public; `en` is the English copy used for
// non-Georgian locales. `cover` names the page's own admin-set banner (lib/ogPageCovers.ts): when one is set it IS the share
// image (full 1200x630, object-cover); the dark brand card below is only drawn when there is none.

export type OgPageCover = { kind: 'tool'; slug: string } | { kind: 'aia-banner' };

export interface OgPageCard {
  logo: string;
  accent: string;
  /** Card background; omitted = the dark CDC brand gradient (lib/ogCard.tsx BRAND_BACKGROUND). */
  background?: string;
  cover?: OgPageCover;
  ka: { title: string; subtitle: string };
  en: { title: string; subtitle: string };
}

const AIA_BG = 'linear-gradient(135deg,#050816 0%,#1e1b4b 55%,#4c1d95 100%)';

export const OG_PAGES: Record<string, OgPageCard> = {
  default: {
    logo: 'images/cdc-logo.png',
    accent: '#8b5cf6',
    ka: { title: 'ციფრული პროფესიების ცენტრი', subtitle: 'ციფრული უნარები და AI ინსტრუმენტები ერთ პლატფორმაზე' },
    en: { title: 'Digital Careers Center', subtitle: 'Digital skills and AI tools on one platform' },
  },
  aia: {
    logo: 'aia/aia-logo.webp',
    accent: '#7c3aed',
    background: AIA_BG,
    cover: { kind: 'aia-banner' },
    ka: { title: 'აია — შენი AI მენტორი', subtitle: 'პირადი გეგმა, პრაქტიკა და კარიერული მიმართულება' },
    en: { title: 'AIA — Your AI Mentor', subtitle: 'A personal plan, practice and career direction' },
  },
  'ai-tutor': {
    logo: 'aia/aia-logo.webp',
    accent: '#7c3aed',
    background: AIA_BG,
    ka: { title: 'AI რეპეტიტორი', subtitle: 'ადაპტიური პრაქტიკა და ტესტები 24/7' },
    en: { title: 'AI Tutor', subtitle: 'Adaptive practice and tests, 24/7' },
  },
  diagnostics: {
    logo: 'aia/aia-logo.webp',
    accent: '#7c3aed',
    background: AIA_BG,
    ka: { title: 'აია — უნარების დიაგნოსტიკა', subtitle: 'გაიგე შენი დონე და შემდეგი ნაბიჯი' },
    en: { title: 'AIA — Skill Diagnostics', subtitle: 'Find your level and your next step' },
  },
  dxf: {
    logo: 'dxf/icon-512.png',
    accent: '#f97316',
    cover: { kind: 'tool', slug: 'cnc-dxf' },
    ka: { title: 'CNC DXF სტუდია', subtitle: 'ფოტოდან და ესკიზიდან მზა DXF ფაილი CNC-სთვის' },
    en: { title: 'CNC DXF Studio', subtitle: 'From a photo or sketch to a CNC-ready DXF file' },
  },
  tools: {
    logo: 'images/cdc-logo.png',
    accent: '#06b6d4',
    ka: { title: 'AI ინსტრუმენტები', subtitle: 'დიზაინი, ვიდეო, წიგნი, აუდიო — ერთ სივრცეში' },
    en: { title: 'AI Tools', subtitle: 'Design, video, books and audio in one place' },
  },
  'qr-generator': {
    logo: 'images/cdc-logo.png',
    accent: '#14b8a6',
    cover: { kind: 'tool', slug: 'qr-generator' },
    ka: { title: 'QR კოდის გენერატორი', subtitle: 'შექმენი QR კოდი წამებში' },
    en: { title: 'QR Code Generator', subtitle: 'Create a QR code in seconds' },
  },
};

export function resolveOgPage(key: unknown): OgPageCard | null {
  return typeof key === 'string' && Object.prototype.hasOwnProperty.call(OG_PAGES, key) ? OG_PAGES[key] : null;
}

