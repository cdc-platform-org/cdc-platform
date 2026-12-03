/**
 * Express router mounted at `/api/public/nfc-cards` (see server.ts). PUBLIC but unlisted: every endpoint needs the
 * exact secret token of an ACTIVE card; an unknown, malformed or switched-off token all answer the same 404.
 * Endpoints:
 *   GET  /:token         card data for the page /c/<token> (no ids, no counters)
 *   POST /:token/tap     +1 tapCount (sent by the browser, so link-preview bots are not counted)
 *   GET  /:token/vcard   the .vcf file (vCard 3.0 + photo) -> "Save to Contacts"
 * Admin management lives in routes/admin/adminNfcCards.ts; logic in services/nfcCards/.
 * 0 AI cost: nothing here calls a model.
 * Rate limiting: only /tap and /vcard (called by the visitor's own browser, so req.ip is the visitor) are limited per IP.
 * GET /:token is called by the Next server (getServerSideProps), so there req.ip is the frontend's egress address, shared by
 * every visitor: a per-IP limit would let one attacker lock all cards out. It is protected by the token's entropy instead.
 */
import { Router, Request, Response } from 'express';
import { rateLimit } from '../middleware/rateLimit';
import { buildVCard, vcardContentDisposition } from '../services/nfcCards/vcard';
import { normalizeToken } from '../services/nfcCards/token';
import { parseSocialLinks } from '../services/nfcCards/socialLinks';
import { findActiveCardByToken, findActiveCardWithPhotoByToken, recordContactSave, recordTap, toPublicCard } from '../services/nfcCards/cardService';

const router = Router();

export const NFC_ROBOTS_HEADER = 'noindex, nofollow, noarchive, nosnippet';

// Never indexed, never cached: switching a card off must take effect on the very next tap.
router.use((_req: Request, res: Response, next) => {
  res.setHeader('X-Robots-Tag', NFC_ROBOTS_HEADER);
  res.setHeader('Cache-Control', 'no-store');
  next();
});

// Per visitor IP, generous on purpose (a stand at a conference shares one NAT address). NOT applied to GET /:token, see the header.
// Guessing is hopeless regardless: 12 random characters from a 31-letter alphabet are ~7.9e17 combinations.
const browserCallLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 300, message: 'Too many requests. Please try again in a few minutes.' });

// One identical answer for "no such token", "malformed token" and "card switched off", so the response never confirms a guess.
const notFound = (res: Response) => res.status(404).json({ message: 'Not found.' });

router.get('/:token', async (req: Request, res: Response) => {
  const token = normalizeToken(req.params.token);
  if (!token) return notFound(res);
  const card = await findActiveCardByToken(token);
  if (!card) return notFound(res);
  res.json({ data: await toPublicCard(card) });
});

router.post('/:token/tap', browserCallLimit, async (req: Request, res: Response) => {
  const token = normalizeToken(req.params.token);
  if (!token) return notFound(res);
  // A counter failing must never show the visitor an error: the card itself is already on screen.
  const found = await recordTap(token).catch((err) => {
    console.error('[nfc-cards] tap counter failed:', err instanceof Error ? err.message : err);
    return true;
  });
  if (!found) return notFound(res);
  res.status(204).end();
});

router.get('/:token/vcard', browserCallLimit, async (req: Request, res: Response) => {
  const token = normalizeToken(req.params.token);
  if (!token) return notFound(res);
  const card = await findActiveCardWithPhotoByToken(token);
  if (!card) return notFound(res);

  const vcf = buildVCard({
    fullName: card.fullName,
    jobTitle: card.jobTitle,
    organization: card.organization,
    bio: card.bio,
    phone: card.phone,
    whatsapp: card.whatsapp,
    email: card.email,
    websiteUrl: card.websiteUrl,
    socialLinks: parseSocialLinks(card.socialLinks),
    photoJpeg: card.vcardPhoto,
  });

  // HEAD requests (a browser probing the link) are not a "save".
  if (req.method === 'GET') {
    await recordContactSave(card.id).catch((err) => console.error('[nfc-cards] save counter failed:', err instanceof Error ? err.message : err));
  }

  // text/vcard + inline is what makes iPhone Safari and Android open the "add contact" sheet instead of showing text.
  res.setHeader('Content-Type', 'text/vcard; charset=utf-8');
  res.setHeader('Content-Disposition', vcardContentDisposition(card.fullName));
  res.status(200).send(vcf);
});

export default router;
