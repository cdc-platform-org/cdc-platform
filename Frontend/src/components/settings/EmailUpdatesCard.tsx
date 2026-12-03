/**
 * "Notifications and updates" block of /dashboard/settings: one toggle for e-mails about new courses, workshops
 * and platform updates. Saves on every switch (PATCH /notifications/email-preferences, own account only — the user
 * is identified by the login token, never by an id sent from here). Transactional mail (payment confirmations,
 * certificates, password reset) is not affected by this switch; the note under the toggle says so.
 * Switching ON is a double opt-in: the API only mails a confirmation link, so the toggle stays off and a note says
 * to check the inbox (updates switch on from the link). Switching OFF takes effect at once.
 * Translations: namespace `emailUpdates` (settings.*). The settings page must load that namespace.
 */
import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import { Mail } from 'lucide-react';
import { getEmailPreferences, setEmailPreferences } from '../../services/updateEmailService';

export default function EmailUpdatesCard() {
  const { t } = useTranslation('emailUpdates');
  const router = useRouter();
  const [subscribed, setSubscribed] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<'idle' | 'saved' | 'error'>('idle');
  const [pending, setPending] = useState<'sent' | 'throttled' | 'unavailable' | null>(null);

  useEffect(() => {
    let cancelled = false;
    getEmailPreferences()
      .then((state) => { if (!cancelled) setSubscribed(state.subscribed); })
      .catch(() => { if (!cancelled) setStatus('error'); });
    return () => { cancelled = true; };
  }, []);

  const toggle = async (next: boolean) => {
    setSaving(true);
    setStatus('idle');
    setPending(null);
    try {
      // The current site language is stored too, so the e-mails come in the language the user reads the site in.
      const { state, confirmation } = await setEmailPreferences(next, router.locale);
      setSubscribed(state.subscribed);
      if (next && confirmation && confirmation !== 'already_on') setPending(confirmation);
      else setStatus('saved');
    } catch {
      setStatus('error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm" aria-labelledby="email-updates-title">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 inline-flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-50 text-cyan-600 dark:bg-cyan-500/10 dark:text-cyan-400">
          <Mail className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="email-updates-title" className="text-lg font-bold text-slate-900 dark:text-white">{t('settings.title')}</h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{t('settings.description')}</p>

          <label className="mt-4 flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              role="switch"
              checked={subscribed === true}
              disabled={subscribed === null || saving}
              onChange={(e) => toggle(e.target.checked)}
              className="mt-1 h-4 w-4 shrink-0 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 dark:border-slate-600"
            />
            <span className="text-sm leading-6 text-slate-700 dark:text-slate-200">{t('settings.toggleLabel')}</span>
          </label>

          <p className="mt-2 text-xs font-semibold text-slate-500 dark:text-slate-400" aria-live="polite">
            {subscribed === null && status !== 'error' ? t('settings.loading') : subscribed ? t('settings.stateOn') : t('settings.stateOff')}
            {status === 'saved' && <span className="ml-2 text-emerald-600 dark:text-emerald-400">{t('settings.saved')}</span>}
            {status === 'error' && <span className="ml-2 text-red-600 dark:text-red-400">{t('settings.error')}</span>}
          </p>
          {pending && (
            <p
              className={`mt-3 rounded-lg px-3 py-2 text-xs leading-5 ${pending === 'unavailable' ? 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300' : 'bg-cyan-50 text-cyan-800 dark:bg-cyan-500/10 dark:text-cyan-200'}`}
              role="status"
            >
              {pending === 'sent' ? t('settings.confirmSent') : pending === 'throttled' ? t('settings.confirmThrottled') : t('settings.confirmUnavailable')}
            </p>
          )}
          <p className="mt-3 text-xs leading-5 text-slate-500 dark:text-slate-400">{t('settings.systemNote')}</p>
        </div>
      </div>
    </section>
  );
}
