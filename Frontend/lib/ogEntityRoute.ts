// One handler for every entity share image (/api/og/product|course|blog|live-training/<id>): the entity's own cover / banner
// IS the image - the whole 1200x630 frame, object-cover - and only an entity without one (or with an unreadable one) gets the
// dark brand card with its title and a "<kind> on CDC" pill. A missing, unpublished or private entity redirects to the generic
// site card, so nothing private leaks into a share preview. ?lang=en picks the English title / image when there is one.
// Lives elsewhere: data in lib/ogEntityMeta.ts, drawing in lib/ogCard.tsx.
import type { NextApiRequest, NextApiResponse } from 'next';
import { publicImageDataUrl, renderCard, renderCoverImage, sendOgImage } from './ogCard';
import { EntityMeta, fetchCoverBytes } from './ogEntityMeta';

const FALLBACK = '/api/og/page/default';
// Short-lived at the CDN: an admin can replace a cover or unpublish the entity.
const CACHE = 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400';

export function entityOgHandler(
  param: string,
  load: (id: string, en: boolean) => Promise<EntityMeta | null>,
  badge: { ka: string; en: string },
) {
  return async function handler(req: NextApiRequest, res: NextApiResponse) {
    const id = req.query[param];
    const en = req.query.lang === 'en';
    const meta = typeof id === 'string' ? await load(id, en) : null;
    if (!meta) {
      res.setHeader('Cache-Control', 'no-store');
      return res.redirect(302, `${FALLBACK}${en ? '?lang=en' : ''}`);
    }
    const bytes = await fetchCoverBytes(meta.imageUrl);
    const photo = bytes ? await renderCoverImage(bytes) : null;
    if (photo) return sendOgImage(res, photo, 'image/jpeg', CACHE);
    const card = await renderCard({ title: meta.title, logo: await publicImageDataUrl('images/cdc-logo.png', 700), badge: en ? badge.en : badge.ka });
    return sendOgImage(res, card, 'image/png', CACHE);
  };
}
