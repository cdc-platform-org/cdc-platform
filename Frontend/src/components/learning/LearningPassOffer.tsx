/**
 * The two learning passes as an offer card pair: 7 days for ONE course (79 GEL) and 30 days for every course (199 GEL).
 * Used on the lesson page and the trial banner (the course is known), on a course page, and on the pricing page /learning-passes, where the 7-day
 * pass first asks which course it is for (`pickCourse`). A visitor without an account is asked to register first; then the BOG payment page opens.
 * Texts: namespace `learningPass` (9 languages). Prices and periods are read from the server (services/learningPassService.ts), never hard-coded here.
 */
import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { Loader2 } from 'lucide-react';
import { useTranslation } from 'next-i18next';
import { useAuth } from '../../context/AuthContext';
import { useAuthModal } from '../../context/AuthModalContext';
import { getCourses } from '../../services/courseService';
import { isPublishedCourse } from '../../utils/courseCatalog';
import { LearningPassKind, LearningPassOfferData, getLearningPassOffers, startLearningPassCheckout } from '../../services/learningPassService';

interface Props {
  /** The course the 7-day pass would be for. Without it (and with pickCourse) the learner chooses one first. */
  courseId?: string | null;
  pickCourse?: boolean;
  /** Where the sign-up wizard returns to, when the buyer has to register first. */
  returnPath?: string;
  /** One column (a narrow side panel) instead of two cards next to each other. */
  stacked?: boolean;
}

interface CourseChoice {
  id: string;
  title: string;
}

export default function LearningPassOffer({ courseId = null, pickCourse = false, returnPath, stacked = false }: Props) {
  const { t } = useTranslation('learningPass');
  const router = useRouter();
  const { user } = useAuth();
  const { openAuthModal } = useAuthModal();
  const [offers, setOffers] = useState<LearningPassOfferData[]>([]);
  const [choices, setChoices] = useState<CourseChoice[]>([]);
  const [selected, setSelected] = useState<string>(courseId ?? '');
  const [busy, setBusy] = useState<LearningPassKind | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getLearningPassOffers().then(setOffers).catch(() => setError(t('errorLoad')));
  }, [t]);

  useEffect(() => {
    setSelected(courseId ?? '');
  }, [courseId]);

  useEffect(() => {
    if (!pickCourse || courseId) return;
    const lang = router.locale === 'ka' ? 'ka' : 'en';
    getCourses()
      .then((all) => setChoices(all.filter(isPublishedCourse).map((c) => ({ id: c.id, title: lang === 'en' && c.titleEn ? c.titleEn : c.title }))))
      .catch(() => setChoices([]));
  }, [pickCourse, courseId, router.locale]);

  const buy = async (kind: LearningPassKind) => {
    const forCourse = kind === 'PAYG_7_DAY' ? selected || null : null;
    if (kind === 'PAYG_7_DAY' && !forCourse) {
      setError(t('chooseCourseFirst'));
      return;
    }
    const start = async () => {
      setBusy(kind);
      setError(null);
      try {
        const result = await startLearningPassCheckout({ kind, courseId: forCourse });
        if (result.included) await router.push(forCourse ? `/courses/${forCourse}/learn` : '/courses');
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
  const payg = offer('PAYG_7_DAY');
  const monthly = offer('MONTHLY_30_DAY');
  if (offers.length === 0) return error ? <p role="alert" className="text-sm text-rose-700">{error}</p> : null;

  const card = 'flex flex-col rounded-xl border border-cdc-border bg-cdc-surface p-5';
  const button = 'mt-4 inline-flex items-center justify-center gap-2 rounded-lg bg-cdc-primary px-5 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-60';
  return (
    <section aria-label={t('title')} data-testid="learning-pass-offer">
      <div className={`grid gap-4 ${stacked ? '' : 'sm:grid-cols-2'}`}>
        {payg && (
          <div className={card}>
            <h3 className="text-base font-bold text-cdc-ink">{t('payg.title')}</h3>
            <p className="mt-1 text-2xl font-bold text-cdc-ink">{t('price', { price: payg.priceGel })}<span className="ml-1 text-sm font-medium text-cdc-muted">{t('perDays', { days: payg.days })}</span></p>
            <p className="mt-2 flex-1 text-sm text-cdc-muted">{t('payg.desc')}</p>
            {pickCourse && !courseId && (
              <label className="mt-3 block text-xs font-semibold text-cdc-muted">
                {t('chooseCourse')}
                <select value={selected} onChange={(e) => setSelected(e.target.value)} className="mt-1 w-full rounded-lg border border-cdc-border bg-white px-3 py-2 text-sm text-cdc-ink">
                  <option value="">{t('pickCourse')}</option>
                  {choices.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
                </select>
              </label>
            )}
            <button type="button" disabled={busy !== null} onClick={() => buy('PAYG_7_DAY')} className={button} data-testid="buy-payg">
              {busy === 'PAYG_7_DAY' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{t('payg.cta', { price: payg.priceGel })}
            </button>
          </div>
        )}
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
