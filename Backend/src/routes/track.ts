/**
 * Public, anonymous-friendly site analytics ingest, mounted at `/api/track`
 * (see server.ts). Endpoint:
 *   POST /   body: { consent, visitorId?, sessionId?, referrer?, locale?, events[] }
 * Always answers 204 for well-formed input — the tracker must never surface
 * errors to a visitor — and silently drops bots. Privacy rules live in
 * services/analytics/ingest.ts.
 */
import { Router, Request, Response } from 'express';
import { optionalAuthenticate } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { trackBatchSchema } from '../schemas/analyticsSchemas';
import { recordTrackBatch } from '../services/analytics/ingest';

const router = Router();

router.post(
  '/',
  rateLimit({ windowMs: 60_000, max: 60, message: 'Too many tracking requests.' }),
  optionalAuthenticate,
  async (req: Request, res: Response) => {
    const parsed = trackBatchSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid tracking payload.' });
    try {
      await recordTrackBatch(parsed.data, {
        ip: req.ip ?? 'unknown',
        userAgent: req.get('user-agent'),
        userId: req.user?.id,
      });
    } catch (err) {
      // Analytics must never break a page — log without payload data.
      console.error('[track] write failed:', err instanceof Error ? err.message : 'unknown error');
    }
    return res.status(204).end();
  },
);

export default router;
