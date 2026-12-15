/**
 * Service (CMS). Exports: aiaBannerSchema, AiaBannerContent, AIA_BANNER_PAGE.
 * Validation of the Aia main-banner content stored in SiteContent (page "aia-banner", no migration needed).
 * Two independent slots: `ka` (shown when the site language is Georgian) and `en` (shown in every other language,
 * and used as the fallback when the Georgian slot is empty). The optional text overlay is switched per slot.
 * Read by the public page through GET /api/site-content/aia-banner; written by the admin through PUT /api/admin/cms/aia-banner.
 */
import { z } from 'zod';

export const AIA_BANNER_PAGE = 'aia-banner';

// Images come from our own upload endpoint (https CDN) or a site-relative path; no javascript:/data: URLs ever reach an <img>.
const imageUrl = z.string().max(2048).refine((value) => {
  if (!value) return true;
  if (value.includes('\\') || /[\x00-\x20]/.test(value)) return false;
  if (/^\/(?!\/)/.test(value)) return true;
  try { const parsed = new URL(value); return parsed.protocol === 'https:' && !!parsed.hostname; } catch { return false; }
}, 'Use an https:// image URL or a site-relative path.');

// Call-to-action link: https or a site-relative path, never javascript:/data:.
const ctaUrl = imageUrl; // same rules: https:// or a site-relative path, never javascript: / data:

const slot = z.object({
  imageUrl,
  showText: z.boolean(),
  title: z.string().trim().max(120),
  slogan: z.string().trim().max(200),
  // Optional button on the banner; shown only when both label and link are filled.
  ctaLabel: z.string().trim().max(40).default(''),
  ctaUrl: ctaUrl.default(''),
}).strict();

const isoDay = z.string().refine((v) => v === '' || (/^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v), 'Use a valid date (YYYY-MM-DD).');

export const aiaBannerSchema = z.object({
  schemaVersion: z.literal(1),
  ka: slot,
  en: slot,
  // Active window (UTC calendar days, both inclusive, '' = open ended). Outside it the banner is hidden everywhere.
  activeFrom: isoDay.default(''),
  activeTo: isoDay.default(''),
}).strict().refine((v) => !v.activeFrom || !v.activeTo || v.activeTo >= v.activeFrom, { message: 'The end date must not precede the start date.', path: ['activeTo'] });

export type AiaBannerContent = z.infer<typeof aiaBannerSchema>;
