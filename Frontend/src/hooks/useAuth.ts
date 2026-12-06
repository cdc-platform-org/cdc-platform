import { useState, useEffect, useCallback } from 'react';
import {
  login as loginRequest,
  register as registerRequest,
  loginWithGoogle as loginWithGoogleRequest,
  getMe as getMeRequest,
} from '../services/authService';
import { User, LoginPayload, RegisterPayload } from '../types/auth';
import {
  getAuthToken,
  getStoredUserJson,
  saveAuthSession,
  saveStoredUser,
  clearAuthSession,
  syncSharedSession,
} from '../utils/authStorage';
// Token/user storage (localStorage vs sessionStorage for "remember me", plus
// the mirrored 'token' cookie) lives in utils/authStorage.ts.

export function useAuthState() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  // Reads the cached session and silently revalidates it against the
  // server — factored out of the mount effect so it can also run on a
  // bfcache restore (see the pageshow listener below), not just first load.
  const hydrateFromStorage = useCallback(() => {
    // Single sign-in across the CDC domains (opt-in; a no-op unless NEXT_PUBLIC_AUTH_COOKIE_DOMAIN is set): may adopt
    // a session another domain published (then there is a token but no cached user yet) or end one signed out elsewhere.
    const adopted = syncSharedSession();
    const token = getAuthToken();
    const storedUser = getStoredUserJson();

    if (token && (storedUser || adopted)) {
      if (storedUser) {
        try {
          setUser(JSON.parse(storedUser));
        } catch {
          clearAuthSession();
        }
      }
      // The cached user can go stale (e.g. role/adminRole/status changed
      // server-side since last login) — silently revalidate against the
      // server so permission checks (like AdminGuard) never act on outdated
      // data without requiring a manual re-login. `silent401: true` keeps a
      // rejected/expired token from triggering apiClient's hard
      // window.location redirect — that behavior is for a genuinely
      // in-session action failing auth, not a background check on every
      // single page load; here we just clear the stale local session instead.
      getMeRequest({ silent401: true })
        .then((freshUser) => {
          saveStoredUser(freshUser);
          setUser(freshUser);
        })
        .catch(() => {
          clearAuthSession();
          setUser(null);
        });
    } else {
      setUser(null);
    }
  }, []);

  useEffect(() => {
    hydrateFromStorage();
    setLoading(false);

    // Chrome/Safari (desktop and mobile) restore a page from the
    // back-forward cache on Back/Forward navigation without re-running any
    // JS — this component's state is a frozen snapshot from whenever the
    // user navigated away, so a session that expired/changed in the
    // meantime (or a login/logout that happened in another tab) would
    // otherwise render as stale until the next full reload. `pageshow`'s
    // `persisted` flag is the one reliable signal a bfcache restore
    // actually happened (a normal first load never sets it), so this
    // re-runs the exact same revalidation the mount effect does instead of
    // trusting the frozen snapshot.
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) hydrateFromStorage();
    };
    window.addEventListener('pageshow', handlePageShow);
    return () => window.removeEventListener('pageshow', handlePageShow);
  }, [hydrateFromStorage]);

  // `remember` = false keeps the session in sessionStorage (and a
  // browser-session cookie), so it ends when the browser/tab is closed.
  const login = useCallback(async (payload: LoginPayload, remember: boolean = true) => {
    const { user: loggedInUser, token } = await loginRequest(payload);
    saveAuthSession(token, loggedInUser, remember);
    setUser(loggedInUser);
    return loggedInUser;
  }, []);

  const register = useCallback(async (payload: RegisterPayload) => {
    const { user: newUser, token } = await registerRequest(payload);
    saveAuthSession(token, newUser, true);
    setUser(newUser);
    return newUser;
  }, []);

  const loginWithGoogle = useCallback(async (idToken: string, role?: 'Student' | 'Client') => {
    const { user: loggedInUser, token } = await loginWithGoogleRequest(idToken, role);
    saveAuthSession(token, loggedInUser, true);
    setUser(loggedInUser);
    return loggedInUser;
  }, []);

  // GitHub/Facebook's redirect-based OAuth flow ends with the backend
  // redirecting to /auth/oauth-callback?token=<jwt> — that page calls this
  // to finish the same storage+cookie+state setup as login()/register()
  // above, just starting from a bare token instead of a {user,token} bundle
  // (the backend redirect can't hand back the parsed user object too).
  const loginWithToken = useCallback(async (token: string) => {
    saveAuthSession(token, undefined, true);
    const freshUser = await getMeRequest();
    saveStoredUser(freshUser);
    setUser(freshUser);
    return freshUser;
  }, []);

  const logout = useCallback(() => {
    clearAuthSession();
    setUser(null);
  }, []);

  // Writes a known-fresh user straight into context + auth storage — no
  // network round-trip. `updateProfile()`'s PUT /auth/me response already
  // *is* the fresh user, so callers (settings.tsx, client.tsx, onboarding.tsx)
  // pass that response here directly instead of following up with a second
  // GET just to get the same data back; this is what makes the header
  // name/avatar update the instant a save succeeds rather than after a
  // second request resolves.
  const syncUser = useCallback((freshUser: User) => {
    saveStoredUser(freshUser);
    setUser(freshUser);
  }, []);

  // Re-fetches the cached user from the server — for call sites that don't
  // already have a fresh User object in hand (e.g. after a webhook-driven
  // change, or just to revalidate).
  const refreshUser = useCallback(async () => {
    const freshUser = await getMeRequest();
    syncUser(freshUser);
    return freshUser;
  }, [syncUser]);

  return {
    user,
    isAuthenticated: !!user,
    loading,
    login,
    register,
    loginWithGoogle,
    loginWithToken,
    logout,
    refreshUser,
    setUser: syncUser,
  };
}
