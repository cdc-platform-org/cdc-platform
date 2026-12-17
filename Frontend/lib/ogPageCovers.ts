// Server-only: the admin-set banner of a static share card's page (lib/ogPages.ts `cover`), read from the same public
// site-content API the pages themselves use - a tool's cover photo from /admin/tools (SiteContent "tool-catalog", shown on the
// tool page by src/components/tools/ToolMediaBanner.tsx) or the AIA main banner (SiteContent "aia-banner", src/utils/aiaBanner.ts).
// Language rule = the site's: Georgian -> the Georgian image, every other language -> the English one, an empty one falls back to
// the other. No banner (or an unreachable API) = null, and pages/api/og/page/[key].tsx draws the brand card instead.
import { getJson } from './ogEntityMeta';
import type { OgPageCover } from './ogPages';
import { localeImage } from '../src/utils/courseImages';
import { bannerCandidates, isBannerActive, normalizeBanner } from '../src/utils/aiaBanner';

function toolEntry(content: unknown, slug: string): Record<string, unknown> | undefined {
  const tools = content && typeof content === 'object' ? (content as { tools?: unknown }).tools : undefined;
  if (!Array.isArray(tools)) return undefined;
  return tools.find((t): t is Record<string, unknown> => !!t && typeof t === 'object' && (t as { slug?: unknown }).slug === slug);
}

const text = (v: unknown) => (typeof v === 'string' ? v : undefined);

/** URL of the page's own banner for this language, or null. */
export async function pageCoverUrl(cover: OgPageCover, lang: 'ka' | 'en', now = new Date()): Promise<string | null> {
  if (cover.kind === 'aia-banner') {
    const banner = normalizeBanner((await getJson('/site-content/aia-banner'))?.content);
    if (!isBannerActive(banner, now)) return null;
    return bannerCandidates(banner, lang)[0]?.slot.imageUrl.trim() || null;
  }
  const entry = toolEntry((await getJson('/site-content/tool-catalog'))?.content, cover.slug);
  return entry ? localeImage(text(entry.imageUrl), text(entry.imageUrlEn), lang) ?? null : null;
}
