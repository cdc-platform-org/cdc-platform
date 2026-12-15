// 1200x630 share card of a public product (cover in a framed box, object-contain, title below, all inside the 580px
// center safe zone so mobile square crops cut nothing). Data comes from the public API (lib/ogEntityMeta.ts); a missing,
// unpublished or private id redirects to the generic site card. ?lang=en picks the English title when one exists.
import type { NextApiRequest, NextApiResponse } from 'next';
import { publicImageDataUrl, renderCard, toPngDataUrl } from '../../../../lib/ogCard';
import { fetchProductMeta, fetchCoverBytes } from '../../../../lib/ogEntityMeta';

const FALLBACK = '/api/og/page/default';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const id = req.query.id;
  const meta = typeof id === 'string' ? await fetchProductMeta(id) : null;
  if (!meta) {
    res.setHeader('Cache-Control', 'no-store');
    return res.redirect(302, FALLBACK);
  }
  const bytes = await fetchCoverBytes(meta.imageUrl);
  const cover = bytes ? await toPngDataUrl(bytes) : null;
  const en = req.query.lang === 'en';
  const png = await renderCard({
    title: (en && meta.titleEn) || meta.title,
    cover,
    logo: cover ? null : await publicImageDataUrl('images/cdc-logo.png', 700),
    badge: en ? 'Product on CDC' : 'პროდუქტი CDC-ზე',
    accent: '#6d28d9',
  });
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400');
  return res.status(200).send(png);
}
