import { useTranslation } from 'next-i18next';
import { Mail, UserRound, Send, CalendarHeart } from 'lucide-react';

// "How should it arrive?": either the recipient's inbox (now or on a chosen
// day) or the buyer's own inbox to hand the card over personally. The
// parent owns the state; the backend gets recipientEmail = null for "to me".
export type DeliveryMode = 'recipient' | 'me';

interface Props {
  mode: DeliveryMode;
  onModeChange: (mode: DeliveryMode) => void;
  buyerEmail: string | null;
  recipientEmail: string;
  onRecipientEmailChange: (value: string) => void;
  sendLater: boolean;
  onSendLaterChange: (later: boolean) => void;
  deliverDate: string;
  onDeliverDateChange: (value: string) => void;
  minDate: string;
  maxDate: string;
}

const inputClass =
  'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500';

const choiceClass = (active: boolean) =>
  `flex min-h-[44px] items-center gap-2 rounded-xl border px-3.5 py-3 text-left text-sm font-semibold transition ${
    active
      ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-500/10 text-indigo-800 dark:text-indigo-200'
      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-indigo-400'
  }`;

export default function GiftDeliveryFields(props: Props) {
  const { t } = useTranslation('giftCards');
  const { mode, buyerEmail } = props;

  return (
    <section className="space-y-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5">
      <h2 className="text-sm font-bold text-slate-900 dark:text-white">{t('delivery.title')}</h2>
      <div className="grid gap-2 sm:grid-cols-2">
        <button type="button" aria-pressed={mode === 'recipient'} onClick={() => props.onModeChange('recipient')} className={choiceClass(mode === 'recipient')}>
          <Mail className="h-4 w-4 shrink-0" aria-hidden="true" /> {t('delivery.toRecipient')}
        </button>
        <button type="button" aria-pressed={mode === 'me'} onClick={() => props.onModeChange('me')} className={choiceClass(mode === 'me')}>
          <UserRound className="h-4 w-4 shrink-0" aria-hidden="true" /> {t('delivery.toMe')}
        </button>
      </div>

      {mode === 'me' && (
        <p className="rounded-xl bg-slate-50 dark:bg-slate-800/50 px-3.5 py-2.5 text-xs text-slate-600 dark:text-slate-400">
          {buyerEmail ? t('delivery.toMeHint', { email: buyerEmail }) : t('delivery.toMeHintNoEmail')}
        </p>
      )}

      {mode === 'recipient' && (
        <>
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400">
            {t('delivery.recipientEmail')}
            <input type="email" autoComplete="off" className={`${inputClass} mt-1`} maxLength={200} value={props.recipientEmail} onChange={(e) => props.onRecipientEmailChange(e.target.value)} />
          </label>
          <div>
            <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">{t('delivery.when')}</p>
            <div className="mt-1 grid gap-2 sm:grid-cols-2">
              <button type="button" aria-pressed={!props.sendLater} onClick={() => props.onSendLaterChange(false)} className={choiceClass(!props.sendLater)}>
                <Send className="h-4 w-4 shrink-0" aria-hidden="true" /> {t('delivery.now')}
              </button>
              <button type="button" aria-pressed={props.sendLater} onClick={() => props.onSendLaterChange(true)} className={choiceClass(props.sendLater)}>
                <CalendarHeart className="h-4 w-4 shrink-0" aria-hidden="true" /> {t('delivery.later')}
              </button>
            </div>
            {props.sendLater && (
              <div className="mt-2">
                <input type="date" className={inputClass} min={props.minDate} max={props.maxDate} value={props.deliverDate} onChange={(e) => props.onDeliverDateChange(e.target.value)} />
                <p className="mt-1 text-[11px] text-slate-500">{t('delivery.laterHint')}</p>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
