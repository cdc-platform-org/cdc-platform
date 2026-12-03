/**
 * Public "unsubscribe from update e-mails" page, opened from the link in the footer of every update e-mail.
 * Works without a login: the signed token in the query string identifies the person (and nothing else).
 *
 * Opening this page NEVER changes anything — mail scanners and link-protection services open every link in a
 * mail, so the page only reads the state (GET) and shows a confirmation screen. Unsubscribing happens only when the
 * person presses the button (POST). After that a "clicked by mistake" button turns the updates back on.
 * Transactional mail (payment confirmations, certificates) is unaffected, and the page says so.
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
import {
  confirmUnsubscribe,
  getUnsubscribeStatus,
  resubscribeWithToken,
} from '../src/services/updateEmailService';

type View = 'loading' | 'invalid' | 'confirm' | 'done' | 'resubscribed';

export default function UnsubscribePage() {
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
    // Read-only check: shows the masked address and whether updates are currently on.
    getUnsubscribeStatus(token)
      .then((status) => {
        if (cancelled) return;
        setEmail(status.email);
        setView(status.subscribed ? 'confirm' : 'done');
      })
      .catch(() => { if (!cancelled) setView('invalid'); });
    return () => { cancelled = true; };
  }, [router.isReady, token]);

  const run = async (action: () => Promise<void>, next: View) => {
    setBusy(true);
    setError(false);
    try {
      await action();
      setView(next);
    } catch (err) {
      const status = (err as AxiosError).response?.status;
      if (status === 400 || status === 403) setView('invalid');
      else setError(true);
    } finally {
      setBusy(false);
    }
  };

  const primaryButton = 'w-full rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 disabled:opacity-60 disabled:cursor-not-allowed transition-colors';
  const secondaryButton = 'w-full rounded-lg border border-slate-300 dark:border-slate-600 px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 disabled:opacity-60 disabled:cursor-not-allowed transition-colors';

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-100 dark:bg-[#0b0f19] -mx-4 sm:-mx-6 px-4 sm:px-6">
      <Head>
        <title>{t('unsubscribe.metaTitle')}</title>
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
            <h1 className="text-xl font-black text-slate-950 dark:text-white">{t('unsubscribe.invalidTitle')}</h1>
            <p className="mt-3 text-sm leading-6 text-slate-600 dark:text-slate-400">{t('unsubscribe.invalidBody')}</p>
          </div>
        )}

        {view === 'confirm' && (
          <div>
            <h1 className="text-xl font-black text-slate-950 dark:text-white">{t('unsubscribe.title')}</h1>
            <p className="mt-3 text-sm leading-6 text-slate-600 dark:text-slate-400">{t('unsubscribe.intro', { email })}</p>
            <p className="mt-3 text-xs leading-5 text-slate-500 dark:text-slate-400">{t('unsubscribe.doneBody')}</p>
            <button type="button" disabled={busy} onClick={() => run(() => confirmUnsubscribe(token), 'done')} className={`mt-6 ${primaryButton}`}>
              {busy ? t('unsubscribe.confirming') : t('unsubscribe.confirm')}
            </button>
          </div>
        )}

        {view === 'done' && (
          <div>
            <h1 className="text-xl font-black text-slate-950 dark:text-white">{t('unsubscribe.doneTitle')}</h1>
            <p className="mt-3 text-sm leading-6 text-slate-600 dark:text-slate-400">{t('unsubscribe.doneBody')}</p>
            <button type="button" disabled={busy} onClick={() => run(() => resubscribeWithToken(token), 'resubscribed')} className={`mt-6 ${secondaryButton}`}>
              {busy ? t('unsubscribe.resubscribing') : t('unsubscribe.resubscribe')}
            </button>
          </div>
        )}

        {view === 'resubscribed' && (
          <div>
            <h1 className="text-xl font-black text-slate-950 dark:text-white">{t('unsubscribe.resubscribedTitle')}</h1>
            <p className="mt-3 text-sm leading-6 text-slate-600 dark:text-slate-400">{t('unsubscribe.resubscribedBody')}</p>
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
