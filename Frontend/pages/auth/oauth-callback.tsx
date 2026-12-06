import { useEffect, useRef } from 'react';
import { useRouter } from 'next/router';
import { useAuth } from '../../src/context/AuthContext';
import { exchangeOauthCode } from '../../src/services/authService';
import { takeOauthVerifier } from '../../src/utils/oauthChallenge';
import { configuredCncDxfHosts, isCncDxfHost } from '../../src/utils/standaloneHosts';
import { configuredAiaHosts, isAiaHost } from '../../src/utils/aiaHosts';

// Landing point for the GitHub/Facebook redirect-based OAuth flow —
// routes/auth's /github/callback and /facebook/callback redirect the
// browser here with ?code=<one-time code> once sign-in succeeds server-side (unlike
// Google's client-side flow, which never leaves the login page). The code (60 s, single use) is swapped for the
// session via POST /auth/oauth/exchange and removed from the address bar at once, so no session token ever sits in
// the URL, the history or a Referer (security audit F9). This page then finishes the same localStorage/cookie session setup login() does,
// then hands off to the dashboard (on a standalone app domain such as dxf.cdc.org.ge or aia.cdc.org.ge: to that app's home, "/").
export default function OAuthCallbackPage() {
  const router = useRouter();
  const { loginWithToken } = useAuth();
  const ranOnce = useRef(false);

  useEffect(() => {
    if (!router.isReady || ranOnce.current) return;
    ranOnce.current = true;

    const code = typeof router.query.code === 'string' ? router.query.code : null;
    // Only the tab that started the sign-in holds the verifier; anywhere else the code is useless (login CSRF).
    const verifier = takeOauthVerifier();
    if (!code || !verifier) {
      router.replace('/auth/login?error=oauth');
      return;
    }
    // Drop the code from the address bar before anything else (history, screenshots, shoulder-surfing).
    window.history.replaceState(null, '', window.location.pathname);

    exchangeOauthCode(code, verifier)
      .then(({ token }) => loginWithToken(token))
      .then(() => {
        const host = window.location.host;
        return router.replace(isCncDxfHost(host, configuredCncDxfHosts()) || isAiaHost(host, configuredAiaHosts()) ? '/' : '/dashboard');
      })
      .catch(() => router.replace('/auth/login?error=oauth'));
  }, [router.isReady, router.query.code, loginWithToken, router]);

  return (
    <div className="-mx-4 sm:-mx-6 px-4 sm:px-6 min-h-screen flex items-center justify-center bg-slate-100 dark:bg-[#0b0f19]">
      <div className="flex flex-col items-center gap-4">
        <div className="w-10 h-10 rounded-full border-2 border-cyan-500 border-t-transparent animate-spin" />
        <p className="text-sm text-slate-500 dark:text-slate-400">Signing you in…</p>
      </div>
    </div>
  );
}
