/**
 * Helpers shared by the auth routers: rate limits, OAuth state signing,
 * JWT issuing, login tracking and toUserResponse() (the single shape every
 * endpoint returns a user in). Admin rights are NEVER granted by anything in
 * here — see the note above signToken.
 */
import { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { OAuth2Client } from 'google-auth-library';
import { rateLimit } from '../../middleware/rateLimit';
import { issueSessionId } from '../../services/educator/educatorVipService';
import { currentSessionVersion } from '../../services/account/sessionRevocation';
import { JWT_SECRET, GOOGLE_CLIENT_ID } from '../../utils/env';
import { SESSION_TOKEN_PURPOSE } from '../../services/account/sessionClaims';
import { recordLoginEvent } from '../../services/account/sessionAnomalyService';

export const googleClient = new OAuth2Client(GOOGLE_CLIENT_ID);

// Same fallback pattern as payments.ts/emailService.ts/certificateService.ts.
export const FRONTEND_URL = process.env.FRONTEND_URL || 'https://cdc.org.ge';

// Tighter, dedicated budget for /login specifically — the one endpoint an
// actual credential-stuffing/brute-force script would hit directly, as
// opposed to authRateLimit below which just needs to stop casual abuse of
// the other unauthenticated endpoints.
//
// Keyed by IP + email, not IP alone: a whole class (or office) logs in from
// one shared NAT IP, and an IP-only budget of 10 locked the 11th student out
// for 15 minutes. Guessing one account's password is still capped at 10 per
// window; loginIpRateLimit below stops one IP from spraying many accounts.
export const loginRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyGenerator: (req) => `login:${req.ip}:${String(req.body?.email ?? '').trim().toLowerCase().slice(0, 254)}`,
  message: 'Too many login attempts. Please wait before trying again.',
});

// Per-IP ceiling across all accounts — sized for a classroom of ~40 people
// who mistype a few times, far below what credential stuffing needs.
export const loginIpRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 150,
  message: 'Too many login attempts. Please wait before trying again.',
});

// Shared budget for the other unauthenticated, credential-adjacent
// endpoints (registration, password reset, email verification, OAuth token
// exchange) — same in-memory/IP-keyed limiter as everywhere else in this
// app (see middleware/rateLimit.ts), just a looser cap than loginRateLimit
// since none of these is a single guessable secret to brute-force.
// 120 per IP: a class registering together (register + verify + Google
// sign-in per student) behind one NAT IP needs ~3 calls each.
export const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 120,
  message: 'Too many attempts. Please try again shortly.',
});
// GitHub/Facebook redirect_uri construction lives in utils/env.ts
// (GITHUB_CALLBACK_URL/FACEBOOK_CALLBACK_URL) so it shares BACKEND_URL's
// single source of truth and https-forcing safety net with the rest of the
// app, instead of redeclaring the same fallback logic here.

// GitHub/Facebook's redirect-based OAuth flow round-trips through the
// provider, so the CSRF "state" param can't be verified against anything
// held in server memory across that gap without a session store. Instead
// it's a short-lived, self-verifying signed token (reusing JWT_SECRET) —
// forging one requires the same secret that protects every session token,
// and it expires in 10 minutes. Also carries the student/business role
// choice through the round trip, since GitHub/Facebook have no equivalent
// of the request-body `role` field Google's client-side flow gets to use.
// `returnOrigin` (validated by pickReturnOrigin before it is signed in) lets a sign-in that started on a standalone
// app domain (dxf.cdc.org.ge) come back there instead of the main site; the state is signed, so it cannot be swapped.
// The state is signed with a key DERIVED from JWT_SECRET (nothing new to configure or rotate) instead of JWT_SECRET
// itself: anyone can request a state token (GET /auth/github), so it must never verify as a login token even if a
// claim check regressed (security audit F1). In-flight sign-ins started before this deploy fail once (10-minute TTL).
const OAUTH_STATE_KEY = crypto.createHmac('sha256', JWT_SECRET).update('cdc-oauth-state-v1').digest();
export function signOauthState(role?: 'Student' | 'Client', returnOrigin?: string, nonce?: string, challenge?: string): string {
  // `nb` = SHA-256 of the browser nonce kept in a cookie (see beginOauthFlow): the state alone is not enough to finish a
  // sign-in, the same browser that started it has to present the cookie too.
  const nb = nonce ? hashOauthNonce(nonce) : undefined;
  return jwt.sign({ role, returnOrigin, nb, cc: challenge, purpose: 'oauth-state' }, OAUTH_STATE_KEY, { algorithm: 'HS256', expiresIn: '10m' });
}
export function verifyOauthState(state: string): { role?: 'Student' | 'Client'; returnOrigin?: string; nonceHash?: string; challenge?: string } {
  const payload = jwt.verify(state, OAUTH_STATE_KEY, { algorithms: ['HS256'] }) as { role?: string; returnOrigin?: string; nb?: string; cc?: string; purpose?: string };
  if (payload.purpose !== 'oauth-state') throw new Error('Invalid state token.');
  return {
    role: payload.role === 'Client' || payload.role === 'Student' ? payload.role : undefined,
    returnOrigin: typeof payload.returnOrigin === 'string' ? payload.returnOrigin : undefined,
    nonceHash: typeof payload.nb === 'string' ? payload.nb : undefined,
    challenge: typeof payload.cc === 'string' ? payload.cc : undefined,
  };
}

// ---- Browser binding of the redirect flow (security audit F9, 2026-12-05) -------------------------------------------
// Without it anyone can start /auth/github themselves, get a valid state, and trick a victim's browser into finishing
// THEIR sign-in ("login CSRF"): the victim ends up signed in as the attacker. The start of the flow therefore drops a
// short-lived httpOnly cookie holding a random nonce, the state carries only its hash, and the callback accepts the
// state only when the browser presents the matching cookie. SameSite=Lax is enough: the provider's redirect back is a
// top-level GET navigation, which carries Lax cookies.
export const OAUTH_NONCE_COOKIE = 'cdc_oauth_nonce';
/** A challenge is a SHA-256 hex digest. */
export const isOauthChallenge = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
const hashOauthNonce = (nonce: string): string => crypto.createHash('sha256').update(nonce).digest('hex');

export function beginOauthFlow(res: Response, role?: 'Student' | 'Client', returnOrigin?: string, challenge?: string): string {
  const nonce = crypto.randomBytes(24).toString('hex');
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.append('Set-Cookie', `${OAUTH_NONCE_COOKIE}=${nonce}; Max-Age=600; Path=/api/auth; HttpOnly; SameSite=Lax${secure}`);
  return signOauthState(role, returnOrigin, nonce, challenge);
}

function readCookie(req: Request, name: string): string | null {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return null;
}

/** True only when this browser holds the nonce the state was issued for. Also clears the cookie (single use). */
export function consumeOauthBrowserBinding(req: Request, res: Response, nonceHash: string | undefined): boolean {
  const nonce = readCookie(req, OAUTH_NONCE_COOKIE);
  res.append('Set-Cookie', `${OAUTH_NONCE_COOKIE}=; Max-Age=0; Path=/api/auth; HttpOnly; SameSite=Lax`);
  if (!nonce || !nonceHash) return false;
  const a = Buffer.from(hashOauthNonce(nonce));
  const b = Buffer.from(nonceHash);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ---- One-time sign-in code (security audit F9) -----------------------------------------------------------------------
// GitHub/Facebook sign-in used to redirect the browser to /auth/oauth-callback?token=<7-day session JWT>, leaving a
// full session in the address bar, browser history, proxy/CDN logs and any Referer. It now carries a code that is only
// good for 60 seconds, once, and that the frontend swaps for the real session via POST /auth/oauth/exchange. The code
// is a signed token (valid on any instance); "once" is enforced by remembering its id in memory, which is exact on the
// single API instance this app runs on and best-effort (still 60 s) if it is ever scaled out.
const OAUTH_CODE_TTL_SECONDS = 60;
const usedLoginCodes = new Map<string, number>();

/** `challenge` = SHA-256 (hex) of a secret the starting page kept in sessionStorage; exchanging needs the secret itself. */
export function signOauthLoginCode(userId: string, challenge: string): string {
  return jwt.sign({ userId, cc: challenge, jti: crypto.randomUUID(), purpose: 'oauth-login-code' }, OAUTH_STATE_KEY, { algorithm: 'HS256', expiresIn: OAUTH_CODE_TTL_SECONDS });
}

/** Returns the user id the code was issued for and burns the code; null when invalid, expired or already used. */
export function consumeOauthLoginCode(code: string, verifier: string): string | null {
  const now = Date.now();
  for (const [id, expires] of usedLoginCodes) if (expires <= now) usedLoginCodes.delete(id);
  try {
    const payload = jwt.verify(code, OAUTH_STATE_KEY, { algorithms: ['HS256'] }) as { userId?: unknown; cc?: unknown; jti?: unknown; purpose?: unknown };
    if (payload.purpose !== 'oauth-login-code' || typeof payload.userId !== 'string' || typeof payload.jti !== 'string' || typeof payload.cc !== 'string') return null;
    // Browser binding (PKCE style): only the page that started the sign-in holds the verifier, so a code planted in
    // someone else's browser (login CSRF) cannot be redeemed there. A wrong verifier does not burn the code.
    if (!isOauthChallenge(payload.cc) || hashOauthNonce(verifier) !== payload.cc) return null;
    if (usedLoginCodes.has(payload.jti)) return null;
    usedLoginCodes.set(payload.jti, now + OAUTH_CODE_TTL_SECONDS * 1000 + 5000);
    return payload.userId;
  } catch {
    return null;
  }
}

// Only the SHA-256 hash of a password-reset token is ever persisted — the
// raw token exists only in the emailed link and the requester's browser.
// A DB read (backup leak, injection, etc.) on its own can't be turned into
// a working reset link this way, the same defense-in-depth pattern as
// storing bcrypt hashes of passwords rather than the passwords themselves.
export function hashResetToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export const EMAIL_VERIFICATION_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

// Admin rights are never granted from here (security audit F2, 2026-12-05). This file used to auto-promote any
// account whose e-mail was on the SUPER_ADMIN_EMAILS list on register, login and social sign-in — but registration
// accepts any address without proving ownership, so whoever registered a listed, not-yet-registered address first
// became SUPER_ADMIN. SUPER_ADMIN_EMAILS now only decides who is NOTIFIED (services/integrations/emailService.ts).
// Admin tiers are granted by an existing SUPER_ADMIN (POST /api/admin/team in routes/admin/adminPanel.ts) or, for
// the very first account, by the owner running prisma/seed.ts.

// Rotates the caller's currentSessionId (services/educatorVipService.ts's
// issueSessionId) and embeds it as the `sid` claim — see
// middleware/auth.ts's requireCurrentEducatorSession for what this
// actually enforces (Educator VIP Hub routes only, not sitewide).
//
// `sv` is the session version (services/account/sessionRevocation.ts): read
// AFTER any password update has been written, so the token a password change
// hands back carries the new version and every older token stops working.
// A password login passes the version of the row whose password it just checked
// (`sessionVersion`): bcrypt takes ~200 ms, and a revocation committed in that
// window (the F3 wipe, a reset) must not hand the old password a token that
// carries the NEW version.
export async function signToken(user: { id: string; role: string; email: string }, sessionVersion?: number) {
  const sid = await issueSessionId(user.id);
  const sv = sessionVersion ?? (await currentSessionVersion(user.id));
  return jwt.sign({ userId: user.id, role: user.role, email: user.email, sid, sv, purpose: SESSION_TOKEN_PURPOSE }, JWT_SECRET, { expiresIn: '7d' });
}

// Called at every one of this file's five successful-authentication points
// (register, login, google, github/callback, facebook/callback) — builds
// the history sessionAnomalyService.detectSessionAnomaly later compares a
// financial action's IP/device against. Fire-and-forget: a login must
// never fail (or even slow down) because this insert is momentarily slow,
// same posture as every notification email send elsewhere in this file —
// worst case, one login's history entry is missing, which only ever makes
// a later risk check MORE cautious (see detectSessionAnomaly's fail-safe
// default), never less.
export function trackLoginEvent(userId: string, req: Request): void {
  recordLoginEvent(userId, req.ip ?? 'unknown', req.headers['user-agent']).catch((err) =>
    console.error(`[auth] recordLoginEvent failed for user ${userId}:`, err)
  );
}

export function toUserResponse(user: {
  id: string;
  name: string;
  email: string;
  role: string;
  status: string;
  isVerifiedGraduate: boolean;
  isHrSpecialist: boolean;
  emailVerifiedAt: Date | null;
  adminRole: string | null;
  legalFirstNameKa?: string | null;
  legalLastNameKa?: string | null;
  legalFirstNameEn?: string | null;
  legalLastNameEn?: string | null;
  nationalId?: string | null;
  personalNumber?: string | null;
  phone?: string | null;
  payoutIban?: string | null;
  avatarUrl?: string | null;
  cvUrl?: string | null;
  bio?: string | null;
  companyName?: string | null;
  industry?: string | null;
  websiteUrl?: string | null;
  companyDescription?: string | null;
  verificationDocUrl?: string | null;
  verificationLevel?: string | null;
  isVerified?: boolean;
  verificationStatus?: string | null;
  primaryIntent?: string | null;
  taxId?: string | null;
  termsAcceptedAt?: Date | null;
  trialStartDate?: Date | null;
  aiTrialEndsAt?: Date | null;
  aiSubscriptionActive?: boolean;
  freelancerSkills?: string[];
  emailUpdatesOptIn?: boolean;
  emailUpdatesOptInAt?: Date | null;
  emailUpdatesUnsubscribedAt?: Date | null;
}) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    status: user.status,
    isVerifiedGraduate: user.isVerifiedGraduate,
    isHrSpecialist: user.isHrSpecialist,
    emailVerifiedAt: user.emailVerifiedAt,
    adminRole: user.adminRole,
    legalFirstNameKa: user.legalFirstNameKa ?? null,
    legalLastNameKa: user.legalLastNameKa ?? null,
    legalFirstNameEn: user.legalFirstNameEn ?? null,
    legalLastNameEn: user.legalLastNameEn ?? null,
    nationalId: user.nationalId ?? null,
    personalNumber: user.personalNumber ?? null,
    phone: user.phone ?? null,
    payoutIban: user.payoutIban ?? null,
    avatarUrl: user.avatarUrl ?? null,
    cvUrl: user.cvUrl ?? null,
    bio: user.bio ?? null,
    companyName: user.companyName ?? null,
    industry: user.industry ?? null,
    websiteUrl: user.websiteUrl ?? null,
    companyDescription: user.companyDescription ?? null,
    taxId: user.taxId ?? null,
    verificationDocUrl: user.verificationDocUrl ?? null,
    verificationLevel: user.verificationLevel ?? 'NONE',
    isVerified: user.isVerified ?? false,
    verificationStatus: user.verificationStatus ?? 'UNVERIFIED',
    primaryIntent: user.primaryIntent ?? null,
    termsAcceptedAt: user.termsAcceptedAt ?? null,
    trialStartDate: user.trialStartDate ?? null,
    aiTrialEndsAt: user.aiTrialEndsAt ?? null,
    aiSubscriptionActive: user.aiSubscriptionActive ?? false,
    freelancerSkills: user.freelancerSkills ?? [],
    emailUpdatesOptIn: user.emailUpdatesOptIn ?? false,
    emailUpdatesOptInAt: user.emailUpdatesOptInAt ?? null,
    emailUpdatesUnsubscribedAt: user.emailUpdatesUnsubscribedAt ?? null,
  };
}
