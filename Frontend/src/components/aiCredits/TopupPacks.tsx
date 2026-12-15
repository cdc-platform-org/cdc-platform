// The one-time top-up packs (BOG checkout, packs priced server-side in Backend creditCosts.ts). Lives on the
// usage page only, so buying is something the user chooses to look at, never a banner pushed at them.
import { useState } from 'react';
import { useTranslation } from 'next-i18next';
import { Loader2 } from 'lucide-react';
import { startCreditTopup } from '../../services/aiCreditsService';
import { TOPUP_PACKS } from './aiCreditCosts';

export default function TopupPacks() {
  const { t } = useTranslation('aiCredits');
  const [busyPack, setBusyPack] = useState<string | null>(null);
  const [error, setError] = useState(false);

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
    <div>
      <div className="grid gap-3 sm:grid-cols-3">
        {TOPUP_PACKS.map((pack) => (
          <button key={pack.id} type="button" disabled={busyPack !== null} onClick={() => topUp(pack.id)}
            className="flex flex-col items-start rounded-xl border border-cdc-border bg-cdc-surface p-4 text-left transition hover:border-cdc-primary disabled:opacity-60">
            <span className="text-xs font-semibold uppercase tracking-wide text-cdc-primary">{t(`packNames.${pack.id}`)}</span>
            <span className="text-lg font-bold text-cdc-ink">+{pack.credits}</span>
            <span className="text-xs text-cdc-muted">{t('packCredits')}</span>
            <span className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-cdc-primary">
              {busyPack === pack.id && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}
              {pack.priceGel} ₾
            </span>
          </button>
        ))}
      </div>
      {error && <p role="alert" className="mt-2 text-xs text-red-600">{t('topupError')}</p>}
    </div>
  );
}
