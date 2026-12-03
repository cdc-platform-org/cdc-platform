/**
 * Public "confirm your subscription to updates" page (double opt-in), opened from the link in the confirmation mail
 * that is sent when someone ticks "send me updates" at registration or in settings. Works without a login: the signed
 * token identifies the account (and nothing else).
 *
 * Opening this page NEVER subscribes anyone: mail scanners open every link, so the page only reads the state (GET)
 * and subscribing happens when the person presses the button (POST). Lives elsewhere: the API is
 * Backend/src/routes/updateEmails.ts (/confirm-updates), the mail Backend/src/services/updateNotifications/confirmation.ts.
 */
import { useEffect, useState } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { GetStaticProps } from 'next';
import { useTranslation } from 'next-i18next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import { AxiosError } from 'axios';
import LanguageSwitcher from '../src/components/layout/LanguageSwitcher';
import { confirmSubscription, getConfirmStatus } from '../src/services/updateEmailService';

type View = 'loading' | 'invalid' | 'superseded' | 'confirm' | 'done';

export default function ConfirmUpdatesPage() {
  const { t } = useTranslation('emailUpdates');
  const router = useRouter();
  const [view, setView] = useState<View>('loading');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const token = typeof router.query.token === 'string' ? router.query.token : '';

  useEffect(() => {
    if (!router.isReady) return;
    if (!token) { setView('invalid'); return; }
    let cancelled = false;
    getConfirmStatus(token)
      .then((status) => {
        if (cancelled) return;
        setEmail(status.email);
        setView(status.subscribed ? 'done' : 'confirm');
      })
      .catch(() => { if (!cancelled) setView('invalid'); });
    return () => { cancelled = true; };
  }, [router.isReady, token]);

  const confirm = async () => {
    setBusy(true);
    setError(false);
    try {
      await confirmSubscription(token);
      setView('done');
    } catch (err) {
      const response = (err as AxiosError<{ code?: string }>).response;
      if (response?.data?.code === 'TOKEN_SUPERSEDED') setView('superseded');
      else if (response?.status === 400 || response?.status === 403) setView('invalid');
      else setError(true);
    } finally {
      setBusy(false);
    }
  };

  const primaryButton = 'w-full rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 disabled:opacity-60 disabled:cursor-not-allowed transition-colors';
  const heading = 'text-xl font-black text-slate-950 dark:text-white';
  const body = 'mt-3 text-sm leading-6 text-slate-600 dark:text-slate-400';

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-100 dark:bg-[#0b0f19] -mx-4 sm:-mx-6 px-4 sm:px-6">
      <Head>
        <title>{t('confirm.metaTitle')}</title>
        {/* A private, one-person link: keep it out of search results and out of Referer headers. */}
        <meta name="robots" content="noindex,nofollow" />
        <meta name="referrer" content="no-referrer" />
      </Head>
      <div className="w-full max-w-md bg-white/90 dark:bg-slate-900/70 backdrop-blur-md rounded-2xl shadow-lg shadow-slate-200/40 dark:shadow-none border border-slate-200/80 dark:border-white/10 p-8">
        <div className="mb-6 flex items-center justify-between">
          <span className="text-lg font-black tracking-wide text-slate-900 dark:text-white">CDC</span>
          <LanguageSwitcher />
        </div>

        {view === 'loading' && <p className="text-sm text-slate-500 dark:text-slate-400" role="status">{t('settings.loading')}</p>}

        {view === 'invalid' && (
          <div>
            <h1 className={heading}>{t('confirm.invalidTitle')}</h1>
            <p className={body}>{t('confirm.invalidBody')}</p>
          </div>
        )}

        {view === 'superseded' && (
          <div>
            <h1 className={heading}>{t('confirm.invalidTitle')}</h1>
            <p className={body}>{t('confirm.supersededBody')}</p>
          </div>
        )}

        {view === 'confirm' && (
          <div>
            <h1 className={heading}>{t('confirm.title')}</h1>
            <p className={body}>{t('confirm.intro', { email })}</p>
            <p className="mt-3 text-xs leading-5 text-slate-500 dark:text-slate-400">{t('settings.systemNote')}</p>
            <button type="button" disabled={busy} onClick={confirm} className={`mt-6 ${primaryButton}`}>
              {busy ? t('confirm.confirming') : t('confirm.button')}
            </button>
          </div>
        )}

        {view === 'done' && (
          <div>
            <h1 className={heading}>{t('confirm.doneTitle')}</h1>
            <p className={body}>{t('confirm.doneBody')}</p>
          </div>
        )}

        {error && <p className="mt-4 text-sm font-medium text-red-600 dark:text-red-400" role="alert">{t('unsubscribe.error')}</p>}

        <p className="mt-8 text-center text-xs">
          <Link href="/" className="font-medium text-indigo-600 hover:text-indigo-500">{t('unsubscribe.home')}</Link>
        </p>
      </div>
    </div>
  );
}

export const getStaticProps: GetStaticProps = async ({ locale }) => ({
  props: { ...(await serverSideTranslations(locale ?? 'ka', ['emailUpdates'])) },
});
