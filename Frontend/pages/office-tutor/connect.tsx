/**
 * "Connect the CDC Office Tutor extension" — the extension's side panel opens this page; the signed-in
 * learner presses Connect, the page gets an extension-only token (POST /office-tutor/device-token) and
 * hands it to the extension with window.postMessage. The extension's content script for this page
 * (extension/src/connect/index.ts) stores it and answers 'cdc-office-tutor-connected'.
 * The token is opaque and works only for /api/office-tutor (Backend services/officeTutor/deviceTokens.ts).
 * Nothing is sent before the button press; "Sign out everywhere" revokes every extension token.
 */
import { useEffect, useRef, useState } from 'react';
import Head from 'next/head';
import { GetStaticProps } from 'next';
import { useTranslation } from 'next-i18next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import { CircleAlert, CircleCheck, LogOut, PlugZap, ShieldCheck } from 'lucide-react';
import ProtectedRoute from '../../src/components/auth/ProtectedRoute';
import { API_BASE_URL } from '../../src/services/apiClient';
import { issueExtensionToken, revokeExtensionTokens } from '../../src/services/officeTutorAdminService';

type View = 'idle' | 'connecting' | 'connected' | 'noExtension' | 'error' | 'signedOut';
const TOKEN_MESSAGE = 'cdc-office-tutor-token';
const ACK_MESSAGE = 'cdc-office-tutor-connected';

function ConnectCard() {
  const { t } = useTranslation('officeTutor');
  const [view, setView] = useState<View>('idle');
  const timer = useRef<number | null>(null);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source !== window || e.origin !== window.location.origin) return;
      if ((e.data as { type?: string } | null)?.type === ACK_MESSAGE) {
        if (timer.current) window.clearTimeout(timer.current);
        setView('connected');
      }
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, []);

  const connect = async () => {
    setView('connecting');
    try {
      const token = await issueExtensionToken();
      // Same-origin only: the extension's content script listens on this page and checks the origin too.
      window.postMessage({ type: TOKEN_MESSAGE, token, apiBaseUrl: API_BASE_URL }, window.location.origin);
      timer.current = window.setTimeout(() => setView((v) => (v === 'connecting' ? 'noExtension' : v)), 3000);
    } catch {
      setView('error');
    }
  };

  const signOutAll = async () => {
    try {
      await revokeExtensionTokens();
      setView('signedOut');
    } catch {
      setView('error');
    }
  };

  return (
    <div className="mx-auto max-w-lg rounded-2xl border border-gray-200 bg-white p-8 shadow-sm dark:border-gray-700 dark:bg-gray-900">
      <div className="mb-5 inline-flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950">
        <PlugZap className="h-6 w-6" aria-hidden />
      </div>
      <h1 className="text-xl font-semibold text-gray-900 dark:text-white">{t('connect.title')}</h1>
      <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">{t('connect.intro')}</p>

      <p className="mt-4 flex items-start gap-2 text-xs text-gray-500 dark:text-gray-400">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden />
        {t('connect.privacy')}
      </p>

      {view === 'connected' && (
        <p className="mt-5 flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
          <CircleCheck className="h-4 w-4" aria-hidden />
          {t('connect.connected')}
        </p>
      )}
      {view === 'noExtension' && (
        <p className="mt-5 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-200">
          <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          {t('connect.noExtension')}
        </p>
      )}
      {view === 'error' && (
        <p className="mt-5 flex items-center gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-200">
          <CircleAlert className="h-4 w-4" aria-hidden />
          {t('connect.error')}
        </p>
      )}
      {view === 'signedOut' && <p className="mt-5 text-sm text-gray-700 dark:text-gray-200">{t('connect.signedOut')}</p>}

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => void connect()}
          disabled={view === 'connecting'}
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
        >
          <PlugZap className="h-4 w-4" aria-hidden />
          {view === 'connecting' ? t('connect.connecting') : t('connect.button')}
        </button>
        <button type="button" onClick={() => void signOutAll()} className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800">
          <LogOut className="h-4 w-4" aria-hidden />
          {t('connect.signOutAll')}
        </button>
      </div>
    </div>
  );
}

export default function OfficeTutorConnectPage() {
  const { t } = useTranslation('officeTutor');
  return (
    <ProtectedRoute>
      <Head>
        <title>{`${t('connect.title')} | CDC`}</title>
        <meta name="robots" content="noindex" />
      </Head>
      <main className="min-h-[70vh] px-4 py-16">
        <ConnectCard />
      </main>
    </ProtectedRoute>
  );
}

export const getStaticProps: GetStaticProps = async ({ locale }) => ({
  props: { ...(await serverSideTranslations(locale || 'ka', ['common', 'officeTutor'])) },
});
