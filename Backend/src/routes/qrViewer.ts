/**
 * Express router mounted at `/api/qr-view` (see server.ts): the data of the public photo viewer (Frontend pages/qr/[id].tsx), the
 * page a QR made from a photo or from Photos -> PDF opens.
 *   GET /api/qr-view/:publicId  200 { data: { title, pages: [{ url, width, height }], pdfUrl, showCdcButton } }
 *                               404 { code: 'NOT_FOUND' }  unknown, taken down, or a document / video (those have no viewer)
 *                               429 { code: 'TRAFFIC_LIMIT' }  the owner's monthly traffic is used up
 * No sign-in: whoever scans the code sees it, and it is not tool-gated (printed codes keep working). Called by the visitor's own
 * browser, so the traffic count sees the visitor's address. 600 requests a minute per IP, like the /q short link (a hall full of
 * phones behind one NAT scans one code at once). Logic: services/qrUploads/qrViewer.ts.
 */
import { Router, Request, Response } from 'express';
import { rateLimit } from '../middleware/rateLimit';
import { visitorKey } from '../services/qrUploads/qrTraffic';
import { openQrViewer } from '../services/qrUploads/qrViewer';

const router = Router();

router.get('/:publicId', rateLimit({ windowMs: 60 * 1000, max: 600, message: 'Too many requests. Please try again in a minute.', keyGenerator: (req) => visitorKey(req.ip) }), async (req: Request, res: Response) => {
  res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' });
  const result = await openQrViewer(req.params.publicId, visitorKey(req.ip));
  if (result.status === 'ok') return res.json({ data: result.view });
  if (result.status === 'limit') {
    return res.status(429).json({ code: 'TRAFFIC_LIMIT', message: "The monthly traffic limit of this QR code's owner is used up." });
  }
  return res.status(404).json({ code: 'NOT_FOUND', message: 'The photos were not found or have been removed.' });
});

export default router;
