/**
 * Express router mounted at `/q` (see server.ts): the public short link inside a QR code made from an uploaded file.
 *   GET /q/:publicId   302 to the file on the CDN, after counting the open against the owner's monthly traffic cap
 *                      429 small page when the owner's month is used up, 404 page when the file is unknown or taken down
 * HEAD is answered the same way but not counted. 600 requests a minute per IP: a lecture hall or event behind one NAT scans one code
 * at once (repeat opens from one IP are not counted again, see qrTraffic.ts). No sign-in: whoever scans the code opens it. Logic: services/qrUploads/qrTraffic.ts.
 */
import { Router, Request, Response } from 'express';
import { rateLimit } from '../middleware/rateLimit';
import { openQrFile, visitorKey } from '../services/qrUploads/qrTraffic';

const router = Router();

const PAGES = {
  limit: {
    ka: 'QR კოდის მფლობელის თვიური ტრაფიკის ლიმიტი ამოიწურა. ფაილი ისევ გაიხსნება მომდევნო თვის დასაწყისიდან.',
    en: "The monthly traffic limit of this QR code's owner is used up. The file opens again from the start of next month.",
  },
  missing: {
    ka: 'ფაილი ვერ მოიძებნა ან წაშლილია.',
    en: 'The file was not found or has been removed.',
  },
} as const;

const page = (kind: keyof typeof PAGES) => `<!DOCTYPE html><html lang="ka"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`
  + `<meta name="robots" content="noindex"><title>CDC QR</title></head>`
  + `<body style="font-family:system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1rem;text-align:center;color:#0f172a">`
  + `<p style="font-size:1.1rem;font-weight:700">${PAGES[kind].ka}</p><p style="color:#475569">${PAGES[kind].en}</p></body></html>`;

router.get('/:publicId', rateLimit({ windowMs: 60 * 1000, max: 600, message: 'Too many requests. Please try again in a minute.', keyGenerator: (req) => visitorKey(req.ip) }), async (req: Request, res: Response) => {
  const result = await openQrFile(req.params.publicId, visitorKey(req.ip), { count: req.method !== 'HEAD' });
  res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' });
  if (result.status === 'ok') return res.redirect(302, result.url);
  return res.status(result.status === 'limit' ? 429 : 404).type('html').send(page(result.status));
});

export default router;
