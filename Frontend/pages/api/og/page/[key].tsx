// Static share images of the home/default, AIA, AI Tutor, diagnostics and tool pages. A page with its own admin-set banner
// (lib/ogPages.ts `cover`, read by lib/ogPageCovers.ts) is shared as that banner - the full 1200x630 frame, object-cover; every
// other page gets the dark brand card (copy and logo from lib/ogPages.ts, drawing in lib/ogCard.tsx). ?lang=en switches to the
// English banner / text. Unknown keys fall back to the default card.
import type { NextApiRequest, NextApiResponse } from 'next';
import { publicImageDataUrl, renderCard, renderCoverImage, sendOgImage } from '../../../../lib/ogCard';
import { fetchCoverBytes } from '../../../../lib/ogEntityMeta';
import { OG_PAGES, resolveOgPage } from '../../../../lib/ogPages';
import { pageCoverUrl } from '../../../../lib/ogPageCovers';

// A page that can carry an admin banner stays short-lived at the CDN, so a new or removed banner shows within the hour.
const BANNER_CACHE = 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400';
const CARD_CACHE = 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const card = resolveOgPage(req.query.key) ?? OG_PAGES.default;
  const en = req.query.lang === 'en';
  const cache = card.cover ? BANNER_CACHE : CARD_CACHE;
  const bytes = card.cover ? await fetchCoverBytes(await pageCoverUrl(card.cover, en ? 'en' : 'ka')) : null;
  const photo = bytes ? await renderCoverImage(bytes) : null;
  if (photo) return sendOgImage(res, photo, 'image/jpeg', cache);
  const copy = en ? card.en : card.ka;
  const png = await renderCard({ ...copy, logo: await publicImageDataUrl(card.logo, 700), accent: card.accent, background: card.background });
  return sendOgImage(res, png, 'image/png', cache);
}
