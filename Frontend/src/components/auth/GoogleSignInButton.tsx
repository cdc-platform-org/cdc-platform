import { useState, useEffect, useRef } from 'react';
import { useTranslation } from 'next-i18next';
import type { SupportedLocale } from '../../utils/locale';
import InAppBrowserHint from './InAppBrowserHint';

interface GoogleSignInButtonProps {
  mode: 'login' | 'register';
  // Only used if this Google identity is creating a brand-new account —
  // ignored for an existing one (see Backend's POST /auth/google).
  role?: 'Student' | 'Client';
  // Google's own GSI widget supports all 6 of our locale codes natively via
  // its `locale` init option — no ka/en collapse needed here.
  lang: SupportedLocale;
  onCredential: (idToken: string) => void;
  // Shown as the visible label on the disabled placeholder when Google
  // Sign-In isn't configured (NEXT_PUBLIC_GOOGLE_CLIENT_ID unset).
  disabledLabel: string;
  // Tooltip on that same placeholder — separate from disabledLabel so
  // callers can show "Continue with Google" as the label and a more
  // explanatory "not configured yet" string as the hover title, matching
  // AuthModal's existing wording split.
  disabledTitle?: string;
}

// Renders Google's own GSI button once its script (loaded globally in
// _app.tsx) is ready. Same init/render pattern as AuthModal's inline Google
// button, extracted here so the dedicated /auth/login and /auth/register
// pages can offer it too, not just the shared modal.
export default function GoogleSignInButton({ mode, role, lang, onCredential, disabledLabel, disabledTitle }: GoogleSignInButtonProps) {
  const buttonRef = useRef<HTMLDivElement>(null);
  const [googleReady, setGoogleReady] = useState(
    () => typeof window !== 'undefined' && !!window.google?.accounts?.id
  );
  const [failed, setFailed] = useState(false);
  const { t } = useTranslation('auth');
  const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;

  useEffect(() => {
    if (googleReady) return;
    const handleReady = () => setGoogleReady(true);
    // _app.tsx fires this when accounts.google.com/gsi/client could not load
    // (ad-blocker, offline, network policy) — without it the button area
    // would stay silently empty.
    const handleFailed = () => setFailed(true);
    window.addEventListener('google-gsi-ready', handleReady);
    window.addEventListener('google-gsi-failed', handleFailed);
    return () => {
      window.removeEventListener('google-gsi-ready', handleReady);
      window.removeEventListener('google-gsi-failed', handleFailed);
    };
  }, [googleReady]);

  useEffect(() => {
    if (!clientId && process.env.NODE_ENV !== 'production') {
      // eslint-disable-next-line no-console
      console.warn(
        'NEXT_PUBLIC_GOOGLE_CLIENT_ID is not set — the "Continue with Google" button will render disabled. ' +
          'Set it in Frontend/.env.local (see .env.example) and restart the dev server to pick it up.'
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!clientId || typeof window === 'undefined' || !window.google?.accounts?.id || !buttonRef.current) {
      return;
    }
    try {
      window.google.accounts.id.initialize({
        client_id: clientId,
        locale: lang,
        callback: (response) => onCredential(response.credential),
        // Covers sign-in-flow errors (e.g. FedCM). An origin_mismatch is a
        // separate case — Google's script detects and logs it itself
        // (`[GSI_LOGGER]: The given origin is not allowed for the given
        // client ID.`) before either callback here would ever fire, so
        // there's nothing for this handler to add for that specific error;
        // this is for the failure modes that don't self-report.
        // The popup that Google shows for an origin_mismatch is simply closed
        // by the user afterwards, which lands here as `popup_closed` — so this
        // is also where the user gets told to retry / use e-mail instead of
        // being left staring at an unchanged login page.
        error_callback: (error) => {
          console.error('[GoogleSignIn] GIS sign-in flow error:', error);
          setFailed(true);
        },
      });
      window.google.accounts.id.renderButton(buttonRef.current, {
        theme: 'outline',
        size: 'large',
        width: 320,
        text: mode === 'register' ? 'signup_with' : 'signin_with',
      });
    } catch (err) {
      console.error('[GoogleSignIn] Failed to initialize/render the Google Sign-In button:', err);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId, mode, role, googleReady, lang]);

  if (!clientId) {
    return (
      <div
        title={disabledTitle ?? disabledLabel}
        className="w-full flex items-center justify-center gap-2 rounded-lg border border-gray-200 px-4 py-2.5 text-sm font-medium text-gray-400 cursor-not-allowed select-none"
      >
        {disabledLabel}
      </div>
    );
  }

  return (
    <div>
      <div ref={buttonRef} className="flex justify-center" />
      {failed && (
        <p role="alert" className="mt-2 text-center text-xs text-red-600 dark:text-red-400">
          {t('googleSignInError')}
        </p>
      )}
      {/* Renders nothing outside the Facebook/Messenger in-app browser. */}
      <InAppBrowserHint />
    </div>
  );
}
