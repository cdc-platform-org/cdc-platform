/**
 * "Lego Aia" - what the learner's trial / pass allows, in one banner, plus the way to get access:
 *   no plan  -> "Start the free 7-day trial" (POST /api/learning-trial/activate; the server allows it once per account) or a hint that it was used;
 *   one-course plan (trial / 7-day pass) -> an invitation to the 30-day pass for parallel learning, with the price the server sends.
 * Online payment for passes is not built yet (owner decision pending): the upgrade link goes to the contact page, it never pretends to charge.
 */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useTranslation } from 'next-i18next';
import { Offers, PlanInfo, activateTrial, getTrialStatus } from '../../services/personalCourseService';
import { CARD_CLASS } from '../dashboard/home/dashboardShared';
import { errorText } from './shared';

interface Props {
  plan: PlanInfo;
  offers: Offers;
  /** Called after the trial was started so the board reloads with the new plan. */
  onTrialStarted: () => void;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export default function PlanBanner({ plan, offers, onTrialStarted }: Props) {
  const { t } = useTranslation('personalCourses');
  const [canActivate, setCanActivate] = useState<boolean | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (plan.tier !== 'NONE') return;
    let cancelled = false;
    getTrialStatus()
      .then((s) => !cancelled && setCanActivate(s.canActivate))
      .catch(() => !cancelled && setCanActivate(null));
    return () => {
      cancelled = true;
    };
  }, [plan.tier]);

  const days = plan.endsAt ? Math.max(0, Math.ceil((new Date(plan.endsAt).getTime() - Date.now()) / DAY_MS)) : 0;
  const label = plan.basis === 'TRIAL' ? t('plan.trial', { days }) : plan.basis === 'PAYG_PASS' ? t('plan.payg', { days }) : plan.basis === 'MONTHLY_PASS' ? t('plan.monthly', { days }) : t('plan.none');
  const hint = plan.tier === 'MONTHLY' ? t('plan.monthlyHint') : plan.tier === 'SINGLE' ? t('plan.singleHint') : t('plan.noneHint');

  async function startTrial() {
    setStarting(true);
    setError(null);
    try {
      await activateTrial();
      onTrialStarted();
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setStarting(false);
    }
  }

  return (
    <div className={`${CARD_CLASS} flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between`}>
      <div className="min-w-0">
        <p className="text-sm font-bold text-cdc-ink">{label}</p>
        <p className="mt-0.5 text-sm text-cdc-muted">{hint}</p>
        {error && <p role="alert" className="mt-1 text-sm text-red-600">{error}</p>}
        {plan.tier === 'SINGLE' && <p className="mt-1 text-xs text-cdc-muted">{t('plan.upgradeNote')}</p>}
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        {plan.tier === 'NONE' && canActivate && (
          <button type="button" onClick={startTrial} disabled={starting} className="vip-btn-primary cursor-pointer disabled:opacity-60">
            {starting ? t('plan.trialStarting') : t('plan.startTrial')}
          </button>
        )}
        {plan.tier === 'NONE' && canActivate === false && <span className="text-sm text-cdc-muted">{t('plan.trialUsed')}</span>}
        {plan.tier !== 'MONTHLY' && (
          <Link href="/contact" className="vip-btn-secondary no-underline">
            {plan.tier === 'NONE' ? t('plan.contact') : t('plan.upgrade', { price: offers.monthlyGel })}
          </Link>
        )}
      </div>
    </div>
  );
}
