export interface HomepageStat {
  valueKa: string;
  labelKa: string;
  valueEn: string;
  labelEn: string;
}

export interface HomepageFaqItem {
  questionKa: string;
  answerKa: string;
  questionEn: string;
  answerEn: string;
}

// --- Photo Gallery (page: "gallery") ---

export interface GalleryImage {
  url: string; // absolute URL or a server-relative /uploads/... path
  captionKa?: string;
  captionEn?: string;
}

export interface GalleryContent {
  images?: GalleryImage[];
}

export interface HeksCardConfig {
  // Absolute URL or a server-relative /uploads/... path (see uploadCmsImage).
  // Falls back to the bundled /images/heks-eper.jpg when unset.
  imageUrl?: string;
  imageUrlEn?: string;
  objectPosition?: 'top' | 'center' | 'bottom';
  heightPreset?: 'normal' | 'tall';
}

export interface HomepageContent {
  heroTitleKa?: string;
  heroTitleEn?: string;
  // Lighter line right under the headline (the headline stays the short platform name); empty = the built-in translation (aiaHome hero.subtitle).
  heroTaglineKa?: string;
  heroTaglineEn?: string;
  heroSubtitleKa?: string;
  heroSubtitleEn?: string;
  // Small label above the hero headline (e.g. the platform name).
  heroKickerKa?: string;
  heroKickerEn?: string;
  stats?: HomepageStat[];
  faq?: HomepageFaqItem[];
  heksCard?: HeksCardConfig;
}

// --- CDC Studio Portfolio (page: "agency") ---

export interface AgencyPortfolioItem {
  badgeKa: string;
  badgeEn: string;
  titleKa: string;
  titleEn: string;
  subtitleKa: string;
  subtitleEn: string;
  descKa: string;
  descEn: string;
  statusKa: string;
  statusEn: string;
  // Optional card cover image — CSS object-fit: cover, object-position
  // keyword, and a 100-200% zoom applied via transform: scale(). Cards
  // without an imageUrl render exactly as before (text-only).
  imageUrl?: string;
  imageUrlEn?: string;
  imagePosition?: 'top' | 'center' | 'bottom' | 'left' | 'right';
  imageZoom?: number;
  // Optional outbound link to the live project/client site. When set, the
  // whole card becomes a clickable link (target="_blank") with an
  // ExternalLink affordance; cards without one stay non-interactive.
  externalLink?: string;
}

export interface AgencyContent {
  portfolio?: AgencyPortfolioItem[];
}

// --- Tool Catalog CMS (page: "tool-catalog") ---
// Admin-editable overrides for the SaaS tool cards on /tools and
// /marketplace (pages/admin/tools.tsx). `slug` matches each tool's own
// stable id (see marketplace/index.tsx's SAAS_TOOLS and tools.tsx's own
// card keys) — the public pages look up by slug and only override a field
// when its value here is a non-empty string, otherwise falling back to
// that page's existing static/i18n copy. Same ka/en-pair convention as
// AgencyPortfolioItem above; features are longer so they're an array
// rather than one field.
// ADMIN_ONLY = hidden from everyone except the admin team, who still see and
// use it (the tool's API also refuses non-admin writes — Backend
// middleware/toolVisibility.ts).
export type ToolCatalogStatus = 'ACTIVE' | 'COMING_SOON' | 'DISABLED' | 'ADMIN_ONLY';

export interface ToolCatalogEntry {
  slug: string;
  status: ToolCatalogStatus;
  // Name shown on this tool's card header in the admin Tool Catalog CMS
  // (admin/tools.tsx) only — never rendered on the public site. Empty/
  // undefined falls back to the built-in name for a known slug.
  adminLabel?: string;
  titleKa?: string;
  titleEn?: string;
  subtitleKa?: string;
  subtitleEn?: string;
  badgeKa?: string;
  badgeEn?: string;
  pricingLabelKa?: string;
  pricingLabelEn?: string;
  descriptionKa?: string;
  descriptionEn?: string;
  featuresKa?: string[];
  featuresEn?: string[];
  // Cover/banner image for this tool's card — absolute URL or a path
  // relative to the API origin (see blogService.ts's resolveBlogImageUrl).
  // Empty/undefined means the reading page falls back to its own default
  // gradient/icon header.
  imageUrl?: string;
  imageUrlEn?: string;
  // Button link for an admin-added tool that has no hard-coded card (a
  // slug not in BUILT_IN_TOOL_SLUGS): /tools renders it as a generic card
  // whose button opens this URL (site path like /dashboard/... or https://...).
  linkUrl?: string;
  // Optional video (YouTube / Vimeo / direct .mp4 link). When it is a valid
  // link it is shown instead of the cover photo, on the /tools card and at
  // the top of the tool's own page (ToolMediaBanner).
  videoUrl?: string;
  // "How to use" video for an AI tool (https YouTube / Vimeo / Bunny Stream
  // link). Shown as a "Watch video instruction" button on the tool's paywall
  // and next to its input (ToolUsageRules); hidden when empty. Validated as
  // https by the admin CMS route (Backend routes/admin/adminCms.ts).
  instructionVideoUrl?: string;
  // Store flag (BESTSELLER | POPULAR | RECOMMENDED | NEW, see
  // src/data/productCategories.ts): flagged tools are listed first in the
  // Digital Store's AI tools section and get a badge. Empty = none.
  highlight?: string;
  // Position in the Digital Store's AI tools section: a lower number comes first; empty counts as 0 and keeps the built-in order.
  sortOrder?: number;
}

export interface ToolCatalogContent {
  tools?: ToolCatalogEntry[];
}
