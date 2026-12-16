/**
 * The learning pass offer card: 30 days for every course. The 7-day / 79 GEL pass is no longer offered (owner decision 2026-12-16); the server
 * still honours passes already bought. Used on the lesson page, the trial banner, a course page and /learning-passes.
 * A visitor without an account is asked to register first; then the BOG payment page opens.
 * Texts: namespace `learningPass` (9 languages). Prices and periods are read from the server (services/learningPassService.ts), never hard-coded here.
 */
import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { Loader2 } from 'lucide-react';
import { useTranslation } from 'next-i18next';
import { useAuth } from '../../context/AuthContext';
import { useAuthModal } from '../../context/AuthModalContext';
import { LearningPassKind, LearningPassOfferData, getLearningPassOffers, startLearningPassCheckout } from '../../services/learningPassService';

interface Props {
  /** Kept so existing call sites compile; the monthly pass covers every course, so it is not needed. */
  courseId?: string | null;
  pickCourse?: boolean;
  /** Where the sign-up wizard returns to, when the buyer has to register first. */
  returnPath?: string;
  /** One column (a narrow side panel) instead of two cards next to each other. */
  stacked?: boolean;
}

export default function LearningPassOffer({ returnPath }: Props) {
  const { t } = useTranslation('learningPass');
  const router = useRouter();
  const { user } = useAuth();
  const { openAuthModal } = useAuthModal();
  const [offers, setOffers] = useState<LearningPassOfferData[]>([]);
  const [busy, setBusy] = useState<LearningPassKind | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getLearningPassOffers().then(setOffers).catch(() => setError(t('errorLoad')));
  }, [t]);

  const buy = async (kind: LearningPassKind) => {
    const forCourse = null;
    const start = async () => {
      setBusy(kind);
      setError(null);
      try {
        const result = await startLearningPassCheckout({ kind, courseId: forCourse });
        if (result.included) await router.push('/courses');
        else window.location.assign(result.redirectUrl);
      } catch {
        setError(t('errorPay'));
        setBusy(null);
      }
    };
    if (!user) {
      openAuthModal({ mode: 'register', onSuccess: () => void start(), redirectPath: returnPath ?? router.asPath });
      return;
    }
    await start();
  };

  const offer = (kind: LearningPassKind) => offers.find((o) => o.kind === kind);
  const monthly = offer('MONTHLY_30_DAY');
  if (offers.length === 0) return error ? <p role="alert" className="text-sm text-rose-700">{error}</p> : null;

  const card = 'flex flex-col rounded-xl border border-cdc-border bg-cdc-surface p-5';
  const button = 'mt-4 inline-flex items-center justify-center gap-2 rounded-lg bg-cdc-primary px-5 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-60';
  return (
    <section aria-label={t('title')} data-testid="learning-pass-offer">
      <div className="grid gap-4">
        {monthly && (
          <div className={`${card} border-cdc-primary`}>
            <h3 className="text-base font-bold text-cdc-ink">{t('monthly.title')}</h3>
            <p className="mt-1 text-2xl font-bold text-cdc-ink">{t('price', { price: monthly.priceGel })}<span className="ml-1 text-sm font-medium text-cdc-muted">{t('perDays', { days: monthly.days })}</span></p>
            <p className="mt-2 flex-1 text-sm text-cdc-muted">{t('monthly.desc')}</p>
            <button type="button" disabled={busy !== null} onClick={() => buy('MONTHLY_30_DAY')} className={button} data-testid="buy-monthly">
              {busy === 'MONTHLY_30_DAY' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{t('monthly.cta', { price: monthly.priceGel })}
            </button>
          </div>
        )}
      </div>
      {error && <p role="alert" className="mt-3 text-sm font-medium text-rose-700">{error}</p>}
      <p className="mt-3 text-xs text-cdc-muted">{t('manualNote')}</p>
    </section>
  );
}
