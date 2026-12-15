// Copy + visual identity of the static share cards served by pages/api/og/page/[key].tsx. One entry per public
// section/tool; a page points its og:image at /api/og/page/<key>. Dynamic cards (products, courses, books) live in
// their own routes. `logo` is a path under /public; `en` is the English copy used for non-Georgian locales.

export interface OgPageCard {
  logo: string;
  accent: string;
  background?: string;
  dark?: boolean;
  ka: { title: string; subtitle: string };
  en: { title: string; subtitle: string };
}

const CDC_BG = 'linear-gradient(135deg,#f4f0ff 0%,#e6f7fb 100%)';
const AIA_BG = 'linear-gradient(135deg,#0f172a 0%,#312e81 100%)';

export const OG_PAGES: Record<string, OgPageCard> = {
  default: {
    logo: 'images/cdc-logo.png',
    accent: '#6d28d9',
    background: CDC_BG,
    ka: { title: 'ციფრული პროფესიების ცენტრი', subtitle: 'ციფრული უნარები და AI ინსტრუმენტები ერთ პლატფორმაზე' },
    en: { title: 'Digital Careers Center', subtitle: 'Digital skills and AI tools on one platform' },
  },
  aia: {
    logo: 'aia/aia-logo.webp',
    accent: '#7c3aed',
    background: AIA_BG,
    dark: true,
    ka: { title: 'აია — შენი AI მენტორი', subtitle: 'პირადი გეგმა, პრაქტიკა და კარიერული მიმართულება' },
    en: { title: 'AIA — Your AI Mentor', subtitle: 'A personal plan, practice and career direction' },
  },
  'ai-tutor': {
    logo: 'aia/aia-logo.webp',
    accent: '#7c3aed',
    background: AIA_BG,
    dark: true,
    ka: { title: 'AI რეპეტიტორი', subtitle: 'ადაპტიური პრაქტიკა და ტესტები 24/7' },
    en: { title: 'AI Tutor', subtitle: 'Adaptive practice and tests, 24/7' },
  },
  diagnostics: {
    logo: 'aia/aia-logo.webp',
    accent: '#7c3aed',
    background: AIA_BG,
    dark: true,
    ka: { title: 'აია — უნარების დიაგნოსტიკა', subtitle: 'გაიგე შენი დონე და შემდეგი ნაბიჯი' },
    en: { title: 'AIA — Skill Diagnostics', subtitle: 'Find your level and your next step' },
  },
  dxf: {
    logo: 'dxf/icon-512.png',
    accent: '#ea580c',
    background: 'linear-gradient(135deg,#fff7ed 0%,#ffedd5 100%)',
    ka: { title: 'CNC DXF სტუდია', subtitle: 'ფოტოდან და ესკიზიდან მზა DXF ფაილი CNC-სთვის' },
    en: { title: 'CNC DXF Studio', subtitle: 'From a photo or sketch to a CNC-ready DXF file' },
  },
  tools: {
    logo: 'images/cdc-logo.png',
    accent: '#0891b2',
    background: CDC_BG,
    ka: { title: 'AI ინსტრუმენტები', subtitle: 'დიზაინი, ვიდეო, წიგნი, აუდიო — ერთ სივრცეში' },
    en: { title: 'AI Tools', subtitle: 'Design, video, books and audio in one place' },
  },
  'qr-generator': {
    logo: 'images/cdc-logo.png',
    accent: '#0f766e',
    background: CDC_BG,
    ka: { title: 'QR კოდის გენერატორი', subtitle: 'შექმენი QR კოდი წამებში' },
    en: { title: 'QR Code Generator', subtitle: 'Create a QR code in seconds' },
  },
};

export function resolveOgPage(key: unknown): OgPageCard | null {
  return typeof key === 'string' && Object.prototype.hasOwnProperty.call(OG_PAGES, key) ? OG_PAGES[key] : null;
}

/** Root-relative og:image path of a static card, for SEOHead's `ogImage`. */
export function ogPagePath(key: keyof typeof OG_PAGES, lang: 'ka' | 'en' = 'ka'): string {
  return `/api/og/page/${key}${lang === 'en' ? '?lang=en' : ''}`;
}
