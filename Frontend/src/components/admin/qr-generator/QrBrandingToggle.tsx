// The CDC corner button of a photo QR (QrGeneratorView.tsx, under a photo or Photos -> PDF upload): the photo page a scan opens
// (pages/qr/[id].tsx) shows a small "make your own QR" button linking to CDC. Removing it is Premium (a QR plan) from day one, also
// during the free promo. The switch always asks the server (Backend routes/qrUploads.ts PATCH /:publicId/branding, which checks the
// paid entitlement): a 402 opens the plan dialog (onPremiumRequired -> QrPaywall reason 'branding'), so a stale billing status can
// never unlock it and a fresh payment works at once. Showing the button again is always allowed. Texts: ka / en, like QrPlanPanel.tsx.
// useBrandingAfterPlan (below) finishes a removal that was paid for through the plan dialog (qrBrandingAfterPlan.ts says why).
import { useEffect, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import { Crown, Loader2 } from 'lucide-react';
import { setQrBranding, type QrBillingStatus } from '../../../services/qrBillingService';
import { browserKeyStore, clearBrandingAfterPlan, pendingBrandingAfterPlan } from './qrBrandingAfterPlan';

const AFTER_PLAN_NOTE = {
  ka: 'გადახდა მიღებულია: CDC ღილაკი შენი ფოტოების გვერდიდან მოიხსნა.',
  en: 'Payment received: the CDC button is removed from your photo page.',
} as const;

/**
 * After the BOG checkout: once the billing status shows a paying account (plan or admin), sends the removal for the QR kept by
 * rememberBrandingAfterPlan, once. Returns the note to show, or null. 'premium' (the payment is not active yet) keeps the id for the
 * next status; a 404 (deleted or not this owner's) drops it; a network error keeps it.
 */
export function useBrandingAfterPlan(billing: QrBillingStatus | null, enabled: boolean, lang: 'ka' | 'en'): string | null {
  const [done, setDone] = useState(false);
  const sending = useRef(false);
  const paying = Boolean(billing?.isAdmin || billing?.plan.active);
  useEffect(() => {
    if (!enabled || !paying || sending.current) return;
    const store = browserKeyStore();
    const publicId = store && pendingBrandingAfterPlan(store);
    if (!store || !publicId) return;
    sending.current = true;
    setQrBranding(publicId, true)
      .then((result) => {
        if (result === 'ok') { clearBrandingAfterPlan(store); setDone(true); } else sending.current = false;
      })
      .catch((err) => {
        if (isAxiosError(err) && err.response?.status === 404) clearBrandingAfterPlan(store);
        sending.current = false;
      });
  }, [enabled, paying]);
  return done ? AFTER_PLAN_NOTE[lang] : null;
}

const T = {
  ka: {
    title: 'CDC ღილაკი ფოტოების გვერდზე',
    shown: 'სკანირებისას გახსნილ გვერდზე კუთხეში ჩანს CDC-ის პატარა ღილაკი.',
    hidden: 'CDC ღილაკი მოხსნილია: გვერდზე მხოლოდ შენი ფოტოებია (სანამ Premium გეგმა აქტიურია).',
    remove: 'CDC ღილაკის მოხსნა',
    restore: 'CDC ღილაკის დაბრუნება',
    failed: 'ცვლილება ვერ შეინახა. სცადე თავიდან.',
  },
  en: {
    title: 'CDC button on the photo page',
    shown: 'The page a scan opens shows a small CDC button in the corner.',
    hidden: 'The CDC button is removed: the page shows only your photos (while your Premium plan is active).',
    remove: 'Remove CDC corner button',
    restore: 'Show the CDC button again',
    failed: 'The change could not be saved. Please try again.',
  },
} as const;

interface Props {
  lang: 'ka' | 'en';
  publicId: string;
  removed: boolean;
  /** Known to pay (plan or admin): no Premium mark on the button. The server decides either way. */
  premium: boolean;
  onChange: (removed: boolean) => void;
  onPremiumRequired: () => void;
}

export default function QrBrandingToggle({ lang, publicId, removed, premium, onChange, onPremiumRequired }: Props) {
  const t = T[lang];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggle = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await setQrBranding(publicId, !removed);
      if (result === 'premium') onPremiumRequired();
      else onChange(!removed);
    } catch {
      setError(t.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-3 rounded-xl border border-slate-700 bg-slate-950 p-3 text-sm" data-testid="qr-branding" data-removed={removed ? 'true' : 'false'}>
      <p className="font-bold text-slate-100">{t.title}</p>
      <p className="mt-1 text-xs text-slate-400">{removed ? t.hidden : t.shown}</p>
      <button type="button" onClick={toggle} disabled={busy} data-testid="qr-branding-toggle"
        className="mt-2 inline-flex items-center gap-2 rounded-lg border border-slate-600 px-3 py-1.5 text-xs font-bold text-slate-100 hover:border-cyan-400 disabled:opacity-50">
        {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}
        {removed ? t.restore : t.remove}
        {!removed && !premium && (
          <span className="inline-flex items-center gap-1 rounded bg-amber-400/15 px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wide text-amber-200" data-testid="qr-branding-premium">
            <Crown className="h-3 w-3" aria-hidden />Premium
          </span>
        )}
      </button>
      {error && <p role="alert" className="mt-2 text-xs text-red-300">{error}</p>}
    </div>
  );
}
