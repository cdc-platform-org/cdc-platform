// "Add credits" dialog, opened from a tool header (CreditBalanceBar). A holder of the paid 30-day pass sees the
// one-time top-up packs (TopupPacks, BOG checkout); without a pass it explains the monthly subscription (29 GEL /
// 30 days with its monthly credits) and its "Buy" button (BuyPassButton) goes straight to the BOG checkout of
// this tool's pass, because top-ups only stack on top of a pass.
// The packs and prices are server-side (Backend creditCosts.ts, aiToolSubscriptions.ts); nothing is charged here.
import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { useTranslation } from 'next-i18next';
import { CalendarClock, Coins, X } from 'lucide-react';
import type { CreditStatus } from '../../services/aiCreditsService';
import TopupPacks from './TopupPacks';
import BuyPassButton from './BuyPassButton';
import { AI_CREDITS_USAGE_PATH, MONTHLY_CREDITS } from './aiCreditCosts';

interface Props {
  open: boolean;
  onClose: () => void;
  status: CreditStatus | null;
  /** The tool whose 30-day pass "Buy" checks out (a key of Backend AI_SUBSCRIPTION_TOOLS, e.g. 'cnc-dxf'). */
  toolKey: string;
}

export default function TopupModal({ open, onClose, status, toolKey }: Props) {
  const { t } = useTranslation('aiCredits');
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  const metered = !!status?.metered;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-4 sm:items-center" onClick={onClose} data-testid="topup-modal">
      <div role="dialog" aria-modal="true" aria-labelledby="topup-modal-title" onClick={(event) => event.stopPropagation()}
        className="w-full max-w-lg rounded-2xl border border-cdc-border bg-cdc-surface p-5 shadow-xl">
        <div className="mb-3 flex items-start justify-between gap-3">
          <h2 id="topup-modal-title" className="inline-flex items-center gap-2 text-lg font-bold text-cdc-ink">
            <Coins className="h-5 w-5 text-cdc-primary" aria-hidden />{t('topupTitle')}
          </h2>
          <button ref={closeRef} type="button" onClick={onClose} aria-label={t('offerDismiss')} className="rounded-lg p-1 text-cdc-muted hover:text-cdc-ink">
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>

        {metered ? (
          <>
            <p className="mb-4 text-sm text-cdc-muted">{t('topupNote')}</p>
            <TopupPacks />
            <p className="mt-4 text-xs text-cdc-muted">
              <Link href={AI_CREDITS_USAGE_PATH} className="font-semibold text-cdc-primary hover:underline">{t('usageLink')}</Link>
            </p>
          </>
        ) : (
          <div className="rounded-xl border border-cdc-border p-4">
            <p className="inline-flex items-center gap-2 text-sm font-bold text-cdc-ink">
              <CalendarClock className="h-4 w-4 text-cdc-primary" aria-hidden />{t('subscriptionTitle')}
            </p>
            <p className="mt-1 text-sm text-cdc-muted">{t('subscriptionBody', { credits: MONTHLY_CREDITS })}</p>
            <BuyPassButton toolKey={toolKey} />
          </div>
        )}
      </div>
    </div>
  );
}
