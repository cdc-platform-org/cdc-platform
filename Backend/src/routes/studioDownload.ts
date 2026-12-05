/**
 * Express router mounted at `/api/studio-download` (see server.ts) — public
 * API of the English buyer download portal (/en/studio-download/<token>).
 * Logic: services/etsy/portal.ts; unlock rules: services/marketplace/etsyAccessService.ts.
 * Endpoints (always noindex):
 *   GET  /:token                      product + file list (or just title/image + "locked")
 *   POST /:token/unlock               { orderNumber, email } -> { token } (device token)
 *   GET  /:token/files/:index         -> { url } short-lived signed link (unlocked only)
 *   POST /:token/bundle-ticket        -> { url } of the ZIP (10-min ticket)
 *   GET  /:token/bundle?ticket=…      original files as one uncompressed ZIP (streamed)
 * Unknown token = 404 (never 500). Device token: `X-Etsy-Access-Token` header.
 */
import { Router, Request, Response, NextFunction } from 'express';
import { Readable } from 'stream';
import { rateLimit } from '../middleware/rateLimit';
import { EtsyAccessError, unlockPage } from '../services/marketplace/etsyAccessService';
import { resolveProductFileDeliveryUrl } from '../services/marketplace/productFileDelivery';
import { countDownload, findPortal, portalFiles, portalView, signBundleTicket, signedFileUrl, verifyBundleTicket } from '../services/etsy/portal';
import { streamZip } from '../services/etsy/zipStream';

const router = Router();
router.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  res.setHeader('Cache-Control', 'no-store');
  next();
});
router.use(rateLimit({ windowMs: 60_000, max: 60 }));

const deviceToken = (req: Request) => (typeof req.headers['x-etsy-access-token'] === 'string' ? (req.headers['x-etsy-access-token'] as string) : undefined);

async function unlockedPage(req: Request, res: Response) {
  const r = await portalView(req.params.token, deviceToken(req));
  if (!r) {
    res.status(404).json({ message: 'Not found.' });
    return null;
  }
  if (!r.view.unlocked) {
    res.status(403).json({ message: 'Enter your order number and email first.' });
    return null;
  }
  return r.page;
}

router.get('/:token', async (req: Request, res: Response) => {
  const r = await portalView(req.params.token, deviceToken(req));
  if (!r) return res.status(404).json({ message: 'Not found.' });
  res.json({ data: r.view });
});

router.post('/:token/unlock', rateLimit({ windowMs: 15 * 60_000, max: 10 }), async (req: Request, res: Response) => {
  const page = await findPortal(req.params.token);
  if (!page) return res.status(404).json({ message: 'Not found.' });
  try {
    const r = await unlockPage({ slug: page.slug, orderNumber: req.body?.orderNumber, email: req.body?.email, ip: req.ip, userAgent: req.headers['user-agent'] });
    res.json({ data: r });
  } catch (err) {
    if (err instanceof EtsyAccessError) return res.status(err.status).json({ code: err.code, message: err.message });
    throw err;
  }
});

router.get('/:token/files/:index', async (req: Request, res: Response) => {
  const page = await unlockedPage(req, res);
  if (!page?.studioProductId) return;
  const f = await signedFileUrl(page.studioProductId, Number(req.params.index));
  if (!f) return res.status(404).json({ message: 'Not found.' });
  void countDownload(page.id);
  res.json({ data: f });
});

router.post('/:token/bundle-ticket', async (req: Request, res: Response) => {
  const page = await unlockedPage(req, res);
  if (!page) return;
  res.json({ data: { url: `/api/studio-download/${encodeURIComponent(req.params.token)}/bundle?ticket=${encodeURIComponent(signBundleTicket(page.id))}` } });
});

router.get('/:token/bundle', async (req: Request, res: Response) => {
  const page = await findPortal(req.params.token);
  if (!page?.studioProductId) return res.status(404).json({ message: 'Not found.' });
  if (!verifyBundleTicket(String(req.query.ticket ?? ''), page.id)) return res.status(403).json({ message: 'Link expired — press Download again.' });
  const files = await portalFiles(page.studioProductId);
  void countDownload(page.id);
  const name = `${(page.title || 'cdc-studio').replace(/[^A-Za-z0-9 _-]+/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'cdc-studio'}-complete-bundle.zip`;
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  try {
    await streamZip(
      res,
      files.map((f) => ({
        name: f.name,
        open: async () => {
          const r = await fetch(await resolveProductFileDeliveryUrl(f.url));
          if (!r.ok || !r.body) throw new Error(`File download failed (HTTP ${r.status})`);
          return Readable.fromWeb(r.body as never) as AsyncIterable<Uint8Array>;
        },
      }))
    );
    res.end();
  } catch (err) {
    console.error('[studio-download] bundle failed:', err instanceof Error ? err.message : err);
    if (!res.headersSent) res.status(500).json({ message: 'Bundle failed.' });
    else res.destroy();
  }
});

export default router;
