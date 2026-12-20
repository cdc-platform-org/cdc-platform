// "Buy" button of TopupModal for someone without the tool's paid 30-day pass: starts that pass's BOG checkout
// (checkoutAiToolSubscription -> Backend routes/payments/aiToolCheckout.ts; price and period are set server-side)
// and sends the browser straight to the payment page. What to do with the answer lives in passCheckout.ts.
// Closing the modal unmounts this button, so an answer that arrives after the close no longer redirects.
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import { Loader2, ShoppingCart } from 'lucide-react';
import { checkoutAiToolSubscription } from '../../services/aiToolSubscriptionService';
import { passCheckoutError, passCheckoutStep } from './passCheckout';

type Outcome = 'included' | 'error' | 'notAvailable';

export default function BuyPassButton({ toolKey }: { toolKey: string }) {
  const { t } = useTranslation('aiCredits');
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    // Set on every mount (StrictMode mounts twice in dev), cleared when the modal closes.
    alive.current = true;
    // Back from the BOG page without paying: the browser may restore this page from its cache with the button
    // still spinning, so make it clickable again.
    const onPageShow = (event: PageTransitionEvent) => { if (event.persisted) setBusy(false); };
    window.addEventListener('pageshow', onPageShow);
    return () => {
      alive.current = false;
      window.removeEventListener('pageshow', onPageShow);
    };
  }, []);

  const buy = async () => {
    setBusy(true);
    setOutcome(null);
    let next: Outcome;
    try {
      const step = passCheckoutStep(await checkoutAiToolSubscription(toolKey, router.locale || 'ka'));
      if (!alive.current) return;
      // Stays busy until the browser leaves for the payment page.
      if (step.kind === 'redirect') { window.location.assign(step.url); return; }
      next = step.kind;
    } catch (err) {
      next = passCheckoutError(err);
    }
    if (!alive.current) return;
    setBusy(false);
    setOutcome(next);
  };

  return (
    <div className="mt-3">
      <button type="button" onClick={buy} disabled={busy} data-track="ai-credits-buy-pass" data-testid="credit-buy-pass"
        className="inline-flex items-center gap-1.5 rounded-full bg-cdc-primary px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <ShoppingCart className="h-4 w-4" aria-hidden />}
        {t('buy')}
      </button>
      {outcome === 'error' && <p role="alert" className="mt-2 text-xs text-red-600">{t('topupError')}</p>}
      {outcome === 'notAvailable' && <p role="alert" className="mt-2 text-xs text-red-600">{t('buyNotAvailable')}</p>}
      {outcome === 'included' && <p role="status" className="mt-2 text-xs text-cdc-muted">{t('buyIncluded')}</p>}
    </div>
  );
}
