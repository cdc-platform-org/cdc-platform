// A polite, one-time offer of extra AI credits. It appears only when at most 20% of the period's allowance
// is left (or it is used up), and only ONCE per paid period: the first time it is shown it is remembered in
// localStorage under the period's end date, so later visits and other screens never show it again.
// It links to the usage page, where the packs can be bought (TopupPacks); it never opens a payment by itself.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useTranslation } from 'next-i18next';
import { X } from 'lucide-react';
import type { CreditStatus } from '../../services/aiCreditsService';
import { AI_CREDITS_USAGE_PATH } from './aiCreditCosts';

const OFFER_KEY_PREFIX = 'cdc.aiCredits.offerShown.';

function lowOnCredits(status: CreditStatus): boolean {
  return status.monthlyLimit > 0 && status.totalAvailable <= Math.ceil(status.monthlyLimit * 0.2);
}

export default function CreditOffer({ status, date }: { status: CreditStatus; date: string | null }) {
  const { t } = useTranslation('aiCredits');
  const [visible, setVisible] = useState(false);
  const periodKey = status.periodEndsAt;
  const low = lowOnCredits(status);

  useEffect(() => {
    if (!low || !periodKey) return;
    const key = OFFER_KEY_PREFIX + periodKey;
    try {
      if (window.localStorage.getItem(key)) return;
      window.localStorage.setItem(key, new Date().toISOString());
    } catch {
      return; // storage blocked: better to never offer than to offer on every visit
    }
    setVisible(true);
  }, [low, periodKey]);

  if (!visible) return null;
  return (
    <div className="mt-3 flex items-start gap-2 rounded-lg border border-cdc-border bg-cdc-bg p-2.5 text-xs" role="status">
      <div className="flex-1">
        <p className="leading-relaxed text-cdc-ink">{date ? t('offerBody', { date }) : t('offerBodyNoDate')}</p>
        <Link href={AI_CREDITS_USAGE_PATH} className="mt-1 inline-block font-semibold text-cdc-primary hover:underline">{t('offerAction')}</Link>
      </div>
      <button type="button" onClick={() => setVisible(false)} aria-label={t('offerDismiss')} className="rounded p-0.5 text-cdc-muted hover:text-cdc-ink">
        <X className="h-3.5 w-3.5" aria-hidden />
      </button>
    </div>
  );
}
