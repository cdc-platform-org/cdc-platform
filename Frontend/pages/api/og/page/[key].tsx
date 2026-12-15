// Static 1200x630 share cards (580px center safe zone) for the home/default, AIA, AI Tutor, diagnostics and tool pages.
// Copy and logo come from lib/ogPages.ts; ?lang=en switches to the English text. Unknown keys fall back to the default card.
import type { NextApiRequest, NextApiResponse } from 'next';
import { publicImageDataUrl, renderCard } from '../../../../lib/ogCard';
import { OG_PAGES, resolveOgPage } from '../../../../lib/ogPages';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const card = resolveOgPage(req.query.key) ?? OG_PAGES.default;
  const copy = req.query.lang === 'en' ? card.en : card.ka;
  const png = await renderCard({ ...copy, logo: await publicImageDataUrl(card.logo, 700), accent: card.accent, background: card.background, dark: card.dark });
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800');
  return res.status(200).send(png);
}
