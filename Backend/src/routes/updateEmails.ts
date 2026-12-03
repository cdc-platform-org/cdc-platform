/**
 * Express router mounted at `/api/notifications` BEFORE routes/notifications.ts (see server.ts) — that router puts
 * `authenticate` in front of every path, so these public unsubscribe endpoints must be matched first. Unmatched
 * requests fall through to it. Nothing here uses router.use(authenticate): each route lists its own guards.
 * Endpoints:
 *   GET   /email-preferences        (login) current update-mail setting of the caller
 *   PATCH /email-preferences        (login) switch update e-mails on/off for the caller
 *   GET   /unsubscribe?token=       (no login) validates the link only — NEVER changes anything
 *   POST  /unsubscribe?token=       (no login) RFC 8058 one-click: switches update e-mails off
 *   POST  /resubscribe?token=       (no login) "I clicked by mistake": switches them on again (15 minutes only)
 *   GET   /confirm-updates?token=   (no login) double opt-in link: validates only — NEVER changes anything
 *   POST  /confirm-updates?token=   (no login) double opt-in: switches updates on (the page's button)
 *
 * Switching ON never happens directly from a request that only proves a login (registration does not verify the
 * address): PATCH with emailUpdatesOptIn=true sends a confirmation mail instead (services/updateNotifications/confirmation.ts).
 *
 * Why GET must not unsubscribe: antivirus and link-protection systems (Outlook SafeLinks, corporate gateways)
 * open every link in a mail. Only a POST — from the mail client's one-click button or from the confirmation page's
 * button — changes state. The signed token carries only the user id and the purpose; the form body that mail clients
 * send ("List-Unsubscribe=One-Click") is ignored.
 */
import { Router, Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { authenticate, requireNotBannedOrDeleted } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { emailPreferencesSchema } from '../schemas/updateEmailSchemas';
import { verifyConfirmToken, verifyUnsubscribeToken } from '../services/updateNotifications/unsubscribeToken';
import { confirmUpdates, requestUpdatesConfirmation } from '../services/updateNotifications/confirmation';
import { getEmailUpdatesState, maskEmail, setEmailUpdates } from '../services/updateNotifications/preferences';
import { confirmPageUrl, unsubscribePageUrl } from '../services/updateNotifications/config';

const router = Router();
// How long after an unsubscribe the "changed my mind" button on the confirmation page may undo it with the mail token.
const RESUBSCRIBE_WINDOW_MS = 15 * 60 * 1000;

// Public write endpoints get a limiter like the other unauthenticated routes. The ceiling is high on purpose: big
// mailbox providers send one-click requests for many different users from the same few addresses.
const unsubscribeRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 600,
  message: 'Too many requests. Please try again shortly.',
});

// Same token lookup for all three public routes: 400 for a missing/garbled token, 403 for one that is not valid.
function readToken(req: Request, res: Response): string | null {
  const result = verifyUnsubscribeToken(req.query.token);
  if (!result.ok) {
    if (result.reason === 'malformed') res.status(400).json({ code: 'TOKEN_MALFORMED', message: 'The link is incomplete or damaged.' });
    else res.status(403).json({ code: result.reason === 'expired' ? 'TOKEN_EXPIRED' : 'TOKEN_INVALID', message: 'This link is not valid.' });
    return null;
  }
  return result.userId;
}

router.get('/email-preferences', authenticate, requireNotBannedOrDeleted, async (req: Request, res: Response) => {
  const state = await getEmailUpdatesState(req.user!.id);
  if (!state) return res.status(404).json({ message: 'Account not found.' });
  res.json({ data: state });
});

// The user id comes from the login token only; a userId in the body or URL is never read.
router.patch('/email-preferences', authenticate, requireNotBannedOrDeleted, async (req: Request, res: Response) => {
  const result = emailPreferencesSchema.safeParse(req.body);
  if (!result.success) return res.status(400).json({ errors: result.error.errors });
  const userId = req.user!.id;
  if (result.data.emailUpdatesOptIn) {
    // Double opt-in: ON is only requested here. The mail goes to the account's address; updates switch on when its
    // link is confirmed. `confirmation` tells the page what happened (sent / throttled / unavailable / already_on).
    const current = await getEmailUpdatesState(userId);
    if (!current) return res.status(404).json({ message: 'Account not found.' });
    if (current.subscribed) return res.json({ data: current, confirmation: 'already_on' });
    const confirmation = await requestUpdatesConfirmation(userId, result.data.locale);
    if (confirmation === 'not_found') return res.status(404).json({ message: 'Account not found.' });
    return res.json({ data: current, confirmation });
  }
  const state = await setEmailUpdates(userId, false, result.data.locale);
  if (!state) return res.status(404).json({ message: 'Account not found.' });
  res.json({ data: state });
});

router.get('/unsubscribe', unsubscribeRateLimit, async (req: Request, res: Response) => {
  const userId = readToken(req, res);
  if (!userId) return;
  // A person who opens the link straight from a mail client's "unsubscribe" entry lands in a browser: send them to
  // the confirmation page. Still read-only, so a scanner following the redirect changes nothing either.
  if (req.accepts(['json', 'html']) === 'html') return res.redirect(302, unsubscribePageUrl(String(req.query.token)));
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, emailUpdatesOptIn: true } });
  if (!user) return res.status(403).json({ code: 'TOKEN_INVALID', message: 'This link is not valid.' });
  res.json({ data: { subscribed: user.emailUpdatesOptIn, email: maskEmail(user.email) } });
});

router.post('/unsubscribe', unsubscribeRateLimit, async (req: Request, res: Response) => {
  const userId = readToken(req, res);
  if (!userId) return;
  // An account that no longer exists has nothing left to unsubscribe: report success so the mail client is satisfied.
  await setEmailUpdates(userId, false);
  res.json({ data: { subscribed: false } });
});

router.post('/resubscribe', unsubscribeRateLimit, async (req: Request, res: Response) => {
  const userId = readToken(req, res);
  if (!userId) return;
  // The token is in every mail ever sent and valid for ~400 days, so it must not be a standing "opt me back in" key
  // (a forwarded or logged mail would let anyone re-subscribe the user). It only undoes an unsubscribe made in the
  // last few minutes. Later the user turns updates on after logging in (PATCH /email-preferences).
  const current = await getEmailUpdatesState(userId);
  if (!current) return res.status(403).json({ code: 'TOKEN_INVALID', message: 'This link is not valid.' });
  if (!current.subscribed) {
    const since = current.unsubscribedAt ? Date.now() - current.unsubscribedAt.getTime() : Infinity;
    if (since > RESUBSCRIBE_WINDOW_MS) {
      return res.status(403).json({ code: 'RESUBSCRIBE_EXPIRED', message: 'Log in and turn updates on in your settings.' });
    }
  }
  const state = await setEmailUpdates(userId, true);
  if (!state) return res.status(403).json({ code: 'TOKEN_INVALID', message: 'This link is not valid.' });
  res.json({ data: { subscribed: true } });
});

// Double opt-in link. Same rules as the unsubscribe link: GET only reads (mail scanners open every link), and only
// the page's button (POST) switches updates on.
function readConfirmToken(req: Request, res: Response): { userId: string; issuedAtMs: number } | null {
  const result = verifyConfirmToken(req.query.token);
  if (!result.ok) {
    if (result.reason === 'malformed') res.status(400).json({ code: 'TOKEN_MALFORMED', message: 'The link is incomplete or damaged.' });
    else res.status(403).json({ code: result.reason === 'expired' ? 'TOKEN_EXPIRED' : 'TOKEN_INVALID', message: 'This link is not valid.' });
    return null;
  }
  return { userId: result.userId, issuedAtMs: result.issuedAtMs };
}

router.get('/confirm-updates', unsubscribeRateLimit, async (req: Request, res: Response) => {
  const token = readConfirmToken(req, res);
  if (!token) return;
  if (req.accepts(['json', 'html']) === 'html') return res.redirect(302, confirmPageUrl(String(req.query.token)));
  const user = await prisma.user.findUnique({ where: { id: token.userId }, select: { email: true, emailUpdatesOptIn: true } });
  if (!user) return res.status(403).json({ code: 'TOKEN_INVALID', message: 'This link is not valid.' });
  res.json({ data: { subscribed: user.emailUpdatesOptIn, email: maskEmail(user.email) } });
});

router.post('/confirm-updates', unsubscribeRateLimit, async (req: Request, res: Response) => {
  const token = readConfirmToken(req, res);
  if (!token) return;
  const outcome = await confirmUpdates(token.userId, token.issuedAtMs);
  if (!outcome.ok) {
    if (outcome.reason === 'superseded') return res.status(403).json({ code: 'TOKEN_SUPERSEDED', message: 'This link is older than your last unsubscribe.' });
    return res.status(403).json({ code: 'TOKEN_INVALID', message: 'This link is not valid.' });
  }
  res.json({ data: { subscribed: true } });
});

export default router;
