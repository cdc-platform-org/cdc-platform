// Compact credit balance for a tool header: the paid period's monthly credits and the bought (never-expiring)
// extra credits shown apart, plus an "Add credits" button that opens TopupModal. Monthly credits are spent
// first, extra credits after them (Backend aiCredits/creditService.ts); this only reads the status.
// Rendered for everyone signed in: without a pass the button explains the monthly subscription and offers to buy
// `toolKey`'s 30-day pass instead.
import { useState } from 'react';
import { useTranslation } from 'next-i18next';
import { CalendarClock, Plus, Wallet } from 'lucide-react';
import type { CreditStatus } from '../../services/aiCreditsService';
import TopupModal from './TopupModal';

export default function CreditBalanceBar({ status, toolKey }: { status: CreditStatus | null; toolKey: string }) {
  const { t } = useTranslation('aiCredits');
  const [open, setOpen] = useState(false);
  if (!status) return null;

  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="credit-balance-bar">
      {status.metered && (
        <>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-cdc-border bg-cdc-surface px-3 py-1.5 text-xs text-cdc-ink" data-testid="credit-monthly">
            <CalendarClock className="h-3.5 w-3.5 text-cdc-primary" aria-hidden />
            {t('monthlyCredits')}: <strong className="tabular-nums">{status.monthlyLeft}</strong>
            <span className="text-cdc-muted tabular-nums">/ {status.monthlyLimit}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-cdc-border bg-cdc-surface px-3 py-1.5 text-xs text-cdc-ink" data-testid="credit-extra">
            <Wallet className="h-3.5 w-3.5 text-cdc-primary" aria-hidden />
            {t('extraCredits')}: <strong className="tabular-nums">{status.topupBalance}</strong>
          </span>
        </>
      )}
      {/* Without a paid pass (e.g. a tool's free trial, which credits the wallet) only the wallet balance applies. */}
      {!status.metered && (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-cdc-border bg-cdc-surface px-3 py-1.5 text-xs font-semibold text-cdc-ink" data-testid="credit-balance">
          <Wallet className="h-3.5 w-3.5 text-cdc-primary" aria-hidden />
          <span className="tabular-nums">{t('balance', { n: status.topupBalance })}</span>
        </span>
      )}
      <button type="button" onClick={() => setOpen(true)} data-testid="credit-add"
        className="inline-flex items-center gap-1 rounded-full bg-cdc-primary px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90">
        <Plus className="h-3.5 w-3.5" aria-hidden />{t('addCredits')}
      </button>
      <TopupModal open={open} onClose={() => setOpen(false)} status={status} toolKey={toolKey} />
    </div>
  );
}

