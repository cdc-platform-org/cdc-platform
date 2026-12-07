// Where a visitor goes right after signing in or registering: one set of rules for the login page, the sign-in dialog
// (AuthModal), the register page, GuestRoute and the OAuth callback, so they cannot drift apart again.
//   1. a pending-approval account -> /auth/pending-approval (a hard gate, it cannot use the rest yet)
//   2. an explicit ?redirect= (a protected page that bounced the visitor, a quiz, a checkout) -> there, but only a same-site path
//   3. the admin team (login only) -> /admin; a new employer (register only) -> /onboarding
//   4. everyone else -> the home page "/": on aia.cdc.org.ge that is the Aia landing (middleware.ts), on the main site the CDC home.
// No intermediate page (dashboard, course catalog) in between. Pure functions, covered by postAuthRedirect.test.mts.

export const POST_AUTH_HOME = '/';

/**
 * The ?redirect= value is untrusted input: an absolute URL, "//host" or a backslash trick would turn the sign-in into an open
 * redirect (router.push happily leaves the site). Only a same-site path is returned, anything else is undefined.
 */
export function safeRedirectPath(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return undefined;
  if (/[\u0000-\u001f\u007f]/.test(value)) return undefined; // control characters (header/URL smuggling)
  return value;
}

export interface PostAuthContext {
  redirect?: unknown; // router.query.redirect, as it came
  pendingApproval?: boolean;
  adminTeam?: boolean; // login flows: the account has an admin role
  onboarding?: boolean; // register flow: a new employer account
}

export function postAuthPath({ redirect, pendingApproval, adminTeam, onboarding }: PostAuthContext): string {
  if (pendingApproval) return '/auth/pending-approval';
  const explicit = safeRedirectPath(redirect);
  if (explicit) return explicit;
  if (adminTeam) return '/admin';
  if (onboarding) return '/onboarding';
  return POST_AUTH_HOME;
}
