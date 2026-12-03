// Live AI-credit meter (Claude-style usage bar): the paid 30-day period's 80-credit allowance used, the
// top-up balance and the exact day (and days left) when the allowance renews. It never pushes a purchase:
// buying extra credits lives on the usage page (/dashboard/ai-credits, TopupPacks), reached by a quiet link,
// and a polite one-time offer (CreditOffer) appears once per period when credits run low.
// Shown only for holders of the paid pass. `note` adds an explanation under the bar (the mentor panel says
// credits are spent only on the chat). `hideUsageLink` is for the usage page itself.
import Link from 'next/link';
import { useTranslation } from 'next-i18next';
import { Coins } from 'lucide-react';
import type { CreditStatus } from '../../services/aiCreditsService';
import { AI_CREDITS_USAGE_PATH, MONTHLY_CREDITS, formatCreditDate } from './aiCreditCosts';
import CreditOffer from './CreditOffer';

interface Props {
  status: CreditStatus | null;
  note?: string;
  /** Tighter layout for side panels. */
  compact?: boolean;
  hideUsageLink?: boolean;
}

export default function CreditMeter({ status, note, compact = false, hideUsageLink = false }: Props) {
  const { t, i18n } = useTranslation('aiCredits');
  if (!status || !status.metered) return null;

  const limit = Math.max(1, status.monthlyLimit);
  const usedPercent = Math.min(100, Math.round((status.monthlyUsed / limit) * 100));
  const outOfPeriod = status.monthlyLeft <= 0;
  const date = status.periodEndsAt ? formatCreditDate(status.periodEndsAt, i18n.language) : null;
  const daysLeft = status.periodEndsInSeconds != null ? Math.max(1, Math.ceil(status.periodEndsInSeconds / 86_400)) : null;
  const outOfEverything = status.totalAvailable <= 0;

  return (
    <div className={`rounded-xl border border-cdc-border bg-cdc-surface text-sm ${compact ? 'p-3' : 'p-4'}`} data-testid="credit-meter">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-semibold text-cdc-ink"><Coins className="h-4 w-4 text-cdc-primary" aria-hidden />{t('title')}</span>
        <span className="text-xs text-cdc-muted">{t('used', { used: status.monthlyUsed, limit: status.monthlyLimit })}</span>
      </div>
      <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-cdc-bg" role="progressbar" aria-label={t('periodLabel')} aria-valuemin={0} aria-valuemax={status.monthlyLimit} aria-valuenow={status.monthlyUsed}>
        <div className={`h-full rounded-full transition-all ${outOfPeriod ? 'bg-red-500' : usedPercent >= 75 ? 'bg-amber-500' : 'bg-cdc-primary'}`} style={{ width: `${usedPercent}%` }} />
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-cdc-muted">
        <span>{date && t(status.renewsAtPeriodEnd ? 'renews' : 'periodEnds', { date, days: daysLeft, limit: MONTHLY_CREDITS })}</span>
        {status.topupBalance > 0 && <span>{t('walletLabel')}: <strong className="text-cdc-ink">{status.topupBalance}</strong></span>}
      </div>
      {outOfEverything && <p role="alert" className="mt-2 text-xs font-semibold text-red-600">{t('exhausted', { limit: MONTHLY_CREDITS })}</p>}
      {note && <p className="mt-2 text-xs leading-relaxed text-cdc-muted">{note}</p>}
      <CreditOffer status={status} date={date} />
      {!hideUsageLink && (
        <Link href={AI_CREDITS_USAGE_PATH} className="mt-2 inline-block text-xs font-semibold text-cdc-primary hover:underline">
          {t('usageLink')}
        </Link>
      )}
    </div>
  );
}
