/**
 * Express router mounted at `/api/integrations/etsy` (see server.ts).
 *   GET /callback   Etsy's OAuth redirect (?code&state, or ?error) -> back to /admin/studio-pipeline
 *
 * Public on purpose: the browser arrives from etsy.com without our admin
 * JWT. It is protected by the one-time PKCE state created when an admin
 * pressed "Connect Etsy Shop" (services/etsy/oauth.ts) — an unknown or
 * expired state is rejected. Register this URL in the Etsy app settings.
 */
import { Router, Request, Response } from 'express';
import { rateLimit } from '../middleware/rateLimit';
import { completeEtsyConnect } from '../services/etsy';

const router = Router();
const ADMIN_PAGE = `${(process.env.FRONTEND_URL || 'https://cdc.org.ge').replace(/\/+$/, '')}/admin/studio-pipeline`;

router.get('/callback', rateLimit({ windowMs: 60_000, max: 20 }), async (req: Request, res: Response) => {
  const back = (params: Record<string, string>) => res.redirect(302, `${ADMIN_PAGE}?${new URLSearchParams(params)}`);
  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const state = typeof req.query.state === 'string' ? req.query.state : '';
  if (req.query.error || !code || !state) {
    return back({ etsy: 'error', message: String(req.query.error_description || req.query.error || 'Missing code or state').slice(0, 200) });
  }
  try {
    const { shopName } = await completeEtsyConnect(code, state);
    back({ etsy: 'connected', shop: shopName ?? '' });
  } catch (err) {
    console.error('[etsy] OAuth callback failed:', err instanceof Error ? err.message : err);
    back({ etsy: 'error', message: (err instanceof Error ? err.message : 'Connection failed').slice(0, 200) });
  }
});

export default router;
