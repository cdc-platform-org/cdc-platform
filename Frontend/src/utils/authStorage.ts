// Where the login token and cached user live in the browser.
// "Remember me" ON  -> localStorage (survives closing the browser).
// "Remember me" OFF -> sessionStorage (gone when the tab/browser closes).
// With single sign-in across CDC domains switched on (utils/sharedSession.ts) a "remember me OFF" session is also shared through a browser-session
// cookie: it then ends when the whole browser quits, and a new tab (not only the original one) picks it up.
// Every read checks both storages and every clear wipes both, so a switch
// between the two modes never leaves an old token behind. Used by
// hooks/useAuth.ts, services/apiClient.ts and services/authService.ts.
import { setCookie, removeCookie } from './cookies';
import { markSharedParticipation, publishSharedSession, readSharedSession, revokeSharedSession } from './sharedSession';

export const TOKEN_KEY = 'cdc_access_token';
export const USER_KEY = 'cdc_user';
// Mirror of the token in a 'token' cookie for server-side/middleware code.
// Browser-session cookie when not remembered, 7 days otherwise.
const TOKEN_COOKIE = 'token';
const REMEMBER_DAYS = 7;

function stores(): Storage[] {
  if (typeof window === 'undefined') return [];
  return [window.sessionStorage, window.localStorage];
}

/** The storage that currently holds the token (sessionStorage wins), or null. */
function activeStore(): Storage | null {
  return stores().find((s) => s.getItem(TOKEN_KEY)) ?? null;
}

export function getAuthToken(): string | null {
  return activeStore()?.getItem(TOKEN_KEY) ?? null;
}

export function getStoredUserJson(): string | null {
  return activeStore()?.getItem(USER_KEY) ?? null;
}

/** Saves a fresh login. `remember` picks localStorage vs sessionStorage. */
export function saveAuthSession(token: string, user: unknown | undefined, remember: boolean): void {
  if (typeof window === 'undefined') return;
  clearAuthSession();
  const store = remember ? window.localStorage : window.sessionStorage;
  store.setItem(TOKEN_KEY, token);
  if (user !== undefined) store.setItem(USER_KEY, JSON.stringify(user));
  setCookie(TOKEN_COOKIE, token, remember ? REMEMBER_DAYS : undefined);
  publishSharedSession(token, remember);
}

/** Replaces the token (e.g. after a password change) in the storage it already lives in. */
export function replaceAuthToken(token: string): void {
  if (typeof window === 'undefined') return;
  const current = activeStore();
  const remember = current !== window.sessionStorage;
  (current ?? window.localStorage).setItem(TOKEN_KEY, token);
  setCookie(TOKEN_COOKIE, token, remember ? REMEMBER_DAYS : undefined);
  publishSharedSession(token, remember);
}

/** Updates the cached user next to the token. */
export function saveStoredUser(user: unknown): void {
  if (typeof window === 'undefined') return;
  (activeStore() ?? window.localStorage).setItem(USER_KEY, JSON.stringify(user));
}

/**
 * Logout / 401: removes token and user from both storages and the cookie, and the shared sign-in cookie.
 * `rejectedToken` is passed when the session ended because a SERVER REFUSED a token (401, failed check) and not because the user chose to
 * sign out: then the shared cookie is only removed if it still holds that same token. If another tab or domain has meanwhile replaced it
 * (a password change publishes a new token), the refusal concerned the old token and must not sign the new one out everywhere.
 */
export function clearAuthSession(rejectedToken?: string | null): void {
  for (const s of stores()) {
    s.removeItem(TOKEN_KEY);
    s.removeItem(USER_KEY);
  }
  removeCookie(TOKEN_COOKIE);
  revokeSharedSession(rejectedToken);
}

/**
 * Single sign-in across the CDC domains (opt-in, see utils/sharedSession.ts): call before reading the token on page load.
 * Adopts a session another CDC domain published (returns true: the token is new here, the cached user is not), or ends
 * this domain's session when the user signed out elsewhere. Does nothing when NEXT_PUBLIC_AUTH_COOKIE_DOMAIN is unset.
 */
export function syncSharedSession(): boolean {
  const action = readSharedSession(getAuthToken());
  if (action.kind === 'adopt') {
    clearLocalOnly();
    (action.remember ? window.localStorage : window.sessionStorage).setItem(TOKEN_KEY, action.token);
    setCookie(TOKEN_COOKIE, action.token, action.remember ? REMEMBER_DAYS : undefined);
    // From now on this domain follows the cookie: when it disappears (logout elsewhere) this domain signs out instead of re-publishing.
    markSharedParticipation();
    return true;
  }
  if (action.kind === 'signOut') clearLocalOnly();
  // A session that existed before single sign-in was switched on: share it (localStorage = "remember me" was on).
  if (action.kind === 'publish') {
    const token = getAuthToken();
    if (token) publishSharedSession(token, window.localStorage.getItem(TOKEN_KEY) === token);
  }
  return false;
}

/** Like clearAuthSession but leaves the shared cookie alone: used when this domain follows what another one did, or when a check failed for a reason that says nothing about the session (network). */
export function clearLocalOnly(): void {
  for (const s of stores()) {
    s.removeItem(TOKEN_KEY);
    s.removeItem(USER_KEY);
  }
  removeCookie(TOKEN_COOKIE);
}
