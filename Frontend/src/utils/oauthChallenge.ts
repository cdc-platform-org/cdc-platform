/**
 * Browser binding for the GitHub/Facebook redirect sign-in (security audit F9, login CSRF).
 * Exports: OAUTH_VERIFIER_KEY, oauthChallenge, takeOauthVerifier.
 *
 * The page that starts a sign-in keeps a random secret (the verifier) in sessionStorage and sends only its SHA-256 (the
 * challenge) to the API. The one-time code the API later puts in the redirect URL can be redeemed only together with
 * that secret, so a code planted in a different browser by an attacker is useless there. sessionStorage is per
 * browser tab and origin, which matches the round trip (the flow returns to the origin that started it).
 */
export const OAUTH_VERIFIER_KEY = 'cdc_oauth_verifier';

const toHex = (bytes: ArrayBuffer | Uint8Array): string => Array.from(new Uint8Array(bytes as ArrayBuffer), (b) => b.toString(16).padStart(2, '0')).join('');

/** SHA-256 hex of the stored verifier; creates and stores a new verifier when none exists yet. */
export async function oauthChallenge(): Promise<string> {
  let verifier = window.sessionStorage.getItem(OAUTH_VERIFIER_KEY);
  if (!verifier) {
    verifier = toHex(window.crypto.getRandomValues(new Uint8Array(32)));
    window.sessionStorage.setItem(OAUTH_VERIFIER_KEY, verifier);
  }
  return toHex(await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
}

/** Returns the stored verifier and forgets it (one sign-in, one verifier). */
export function takeOauthVerifier(): string | null {
  const verifier = window.sessionStorage.getItem(OAUTH_VERIFIER_KEY);
  window.sessionStorage.removeItem(OAUTH_VERIFIER_KEY);
  return verifier;
}
