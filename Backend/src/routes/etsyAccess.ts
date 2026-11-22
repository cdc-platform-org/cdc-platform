/**
 * Express router mounted at `/api/etsy-access` (see server.ts) — public side
 * of the hidden Etsy buyer pages. Logic: services/marketplace/etsyAccessService.ts.
 * The device token travels in the `X-Etsy-Access-Token` header (kept in the
 * buyer's localStorage, never in the URL, so it can't leak via a shared link).
 * Endpoints:
 *   GET  /:slug
 *   POST /:slug/unlock
 *   GET  /:slug/products/:productId/download
 */
import { Router, Request, Response } from 'express';
import { rateLimit } from '../middleware/rateLimit';
import {
  EtsyAccessError,
  getPageForVisitor,
  unlockPage,
  listPageProducts,
  productDownloadLinks,
  parseExtraLinks,
} from '../services/marketplace/etsyAccessService';

const router = Router();

// Guessing order numbers is the only brute-force angle — keep it slow.
const unlockLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: 10, message: 'Too many attempts. Please wait 15 minutes.' });
const readLimit = rateLimit({ windowMs: 60 * 1000, max: 60 });

function tokenOf(req: Request): string | undefined {
  const value = req.header('x-etsy-access-token');
  return value && value.length <= 100 ? value : undefined;
}

// Search engines must never index these pages, whatever the frontend does.
router.use((_req, res, next) => {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Cache-Control', 'no-store');
  next();
});

function sendError(res: Response, err: unknown) {
  if (err instanceof EtsyAccessError) return res.status(err.status).json({ code: err.code });
  throw err;
}

router.get('/:slug', readLimit, async (req: Request, res: Response) => {
  try {
    const { page, unlocked } = await getPageForVisitor(req.params.slug, tokenOf(req));
    if (!unlocked) return res.json({ data: { locked: true, title: page.title } });
    res.json({
      data: {
        locked: false,
        title: page.title,
        intro: page.intro,
        products: await listPageProducts(page.productIds),
        extraLinks: parseExtraLinks(page.extraLinks),
      },
    });
  } catch (err) {
    sendError(res, err);
  }
});

router.post('/:slug/unlock', unlockLimit, async (req: Request, res: Response) => {
  try {
    const { token } = await unlockPage({
      slug: req.params.slug,
      orderNumber: req.body?.orderNumber,
      email: req.body?.email,
      ip: req.ip,
      userAgent: req.header('user-agent'),
    });
    res.status(201).json({ data: { token } });
  } catch (err) {
    sendError(res, err);
  }
});

router.get('/:slug/products/:productId/download', readLimit, async (req: Request, res: Response) => {
  try {
    const { page, unlocked } = await getPageForVisitor(req.params.slug, tokenOf(req));
    if (!unlocked) return res.status(403).json({ code: 'LOCKED' });
    const files = await productDownloadLinks(page.productIds, req.params.productId);
    res.json({ data: { files } });
  } catch (err) {
    sendError(res, err);
  }
});

export default router;
