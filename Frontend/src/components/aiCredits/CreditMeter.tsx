// Live AI-credit meter (Claude-style progress bar): the paid 30-day period's 80-credit allowance used, the
// top-up balance, the exact day (and days left) when the allowance renews, and the one-time top-up packs for
// those who cannot wait. Compact meters (the mentor panel) show the packs only when credits run low (<= 20%)
// or out. Shown only for holders of the paid pass.
// `note` adds an explanation under the bar (the mentor panel says credits are spent only on the chat).
import { useState } from 'react';
import { useTranslation } from 'next-i18next';
import { Coins, Loader2 } from 'lucide-react';
import type { CreditStatus } from '../../services/aiCreditsService';
import { startCreditTopup } from '../../services/aiCreditsService';
import { MONTHLY_CREDITS, TOPUP_PACKS, formatCreditDate } from './aiCreditCosts';

interface Props {
  status: CreditStatus | null;
  note?: string;
  /** Hides the top-up buttons (used in tight spaces). */
  compact?: boolean;
}

export default function CreditMeter({ status, note, compact = false }: Props) {
  const { t, i18n } = useTranslation('aiCredits');
  const [busyPack, setBusyPack] = useState<string | null>(null);
  const [error, setError] = useState(false);
  if (!status || !status.metered) return null;

  const limit = Math.max(1, status.monthlyLimit);
  const usedPercent = Math.min(100, Math.round((status.monthlyUsed / limit) * 100));
  const outOfPeriod = status.monthlyLeft <= 0;
  const date = status.periodEndsAt ? formatCreditDate(status.periodEndsAt, i18n.language) : null;
  const outOfEverything = status.totalAvailable <= 0;
  const daysLeft = status.periodEndsInSeconds != null ? Math.max(1, Math.ceil(status.periodEndsInSeconds / 86_400)) : null;
  // "Running low": at most 20% of the period's allowance left (16 of 80).
  const low = status.totalAvailable <= Math.ceil(status.monthlyLimit * 0.2);
  const showPacks = !compact || low;

  const topUp = async (packId: string) => {
    setBusyPack(packId);
    setError(false);
    try {
      const { redirectUrl } = await startCreditTopup(packId);
      if (redirectUrl) window.location.href = redirectUrl;
    } catch {
      setError(true);
    } finally {
      setBusyPack(null);
    }
  };

  return (
    <div className="rounded-xl border border-cdc-border bg-cdc-surface p-3 text-sm" data-testid="credit-meter">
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
      {showPacks && (
        <div className="mt-3">
          <p className="text-xs font-semibold text-cdc-ink">{low ? t('topupOffer') : t('topupTitle')}</p>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {TOPUP_PACKS.map((pack) => (
              <button key={pack.id} type="button" disabled={busyPack !== null} onClick={() => topUp(pack.id)}
                className="inline-flex items-center gap-1 rounded-lg border border-cdc-border bg-cdc-bg px-2.5 py-1 text-xs font-semibold text-cdc-ink disabled:opacity-60">
                {busyPack === pack.id && <Loader2 className="h-3 w-3 animate-spin" aria-hidden />}
                {t('topupPack', { price: pack.priceGel, credits: pack.credits })}
              </button>
            ))}
          </div>
          {error && <p role="alert" className="mt-1.5 text-xs text-red-600">{t('topupError')}</p>}
        </div>
      )}
    </div>
  );
}
