import { useEffect, useMemo, useRef, useState, FormEvent } from 'react';
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import { Gift, ShieldCheck } from 'lucide-react';
import GiftCardVisual, { GIFT_THEMES } from './GiftCardVisual';
import AmountPicker from './AmountPicker';
import GiftDeliveryFields, { DeliveryMode } from './GiftDeliveryFields';
import { GIFT_DESIGNS, GIFT_MAX_GEL, GIFT_MIN_GEL, GIFT_PRESETS_GEL, formatGiftAmount, parseGiftAmount } from './giftCardLimits';
import { useAuth } from '../../context/AuthContext';
import { useAuthModal } from '../../context/AuthModalContext';
import { checkoutGiftCard, GiftCardDesign } from '../../services/giftCardService';
import { checkoutGiftCardStripe, stripeWithBogFallback } from '../../services/stripePaymentService';
import CheckoutGatewayPicker, { useCheckoutGateway } from '../payments/CheckoutGatewayPicker';
import { resolveLocale } from '../../utils/locale';

// The public purchase form on /gift-cards: amount, design, names, message and
// delivery on the left, a live card preview + pay button on the right.
// Paying goes through the existing BOG checkout (POST /payments/checkout/gift-card);
// the callback mints the GIFT-XXXX-XXXX code and the buyer lands on
// /dashboard/gift-cards?new=<id>, which shows the card and its code.
// A guest can fill everything in; sign-in is asked only when pressing "pay".

const inputClass =
  'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500';
const cardClass = 'rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5';

function todayInTbilisi(): string {
  return new Date(Date.now() + 4 * 3600 * 1000).toISOString().slice(0, 10);
}

// A same-site path only (it becomes a button in the gift email).
function safePath(v: unknown): string | null {
  return typeof v === 'string' && v.startsWith('/') && !v.startsWith('//') && v.length <= 300 ? v : null;
}

export default function GiftCardBuyForm() {
  const router = useRouter();
  const { t } = useTranslation('giftCards');
  // The card artwork and the email are ka/en only; every other locale shows English.
  const cardLang = resolveLocale(router.locale) === 'ka' ? 'ka' : 'en';
  const { user, isAuthenticated } = useAuth();
  const { openAuthModal } = useAuthModal();
  // BOG (GEL) or Stripe (USD); Stripe is offered only when the backend reports it ready.
  const { gateway, setGateway, stripeEnabled } = useCheckoutGateway(cardLang);

  const [amount, setAmount] = useState<number>(GIFT_PRESETS_GEL[0]);
  const [customAmount, setCustomAmount] = useState('');
  const [design, setDesign] = useState<GiftCardDesign>('classic');
  const [recipientName, setRecipientName] = useState('');
  const [senderName, setSenderName] = useState('');
  const [mode, setMode] = useState<DeliveryMode>('recipient');
  const [recipientEmail, setRecipientEmail] = useState('');
  const [sendLater, setSendLater] = useState(false);
  const [deliverDate, setDeliverDate] = useState('');
  const [message, setMessage] = useState('');
  const [suggestedItem, setSuggestedItem] = useState<string | null>(null);
  const [suggestedUrl, setSuggestedUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Prefill from a product's "Gift this" button: ?amount=35&item=…&url=/courses/…
  // Applied once: later query changes (switching tabs) must not undo the
  // buyer's edits.
  const prefilled = useRef(false);
  useEffect(() => {
    if (!router.isReady || prefilled.current) return;
    prefilled.current = true;
    const q = router.query;
    const a = Number(q.amount);
    if (Number.isFinite(a) && a >= GIFT_MIN_GEL && a <= GIFT_MAX_GEL) {
      const rounded = Math.round(a * 100) / 100;
      if (GIFT_PRESETS_GEL.includes(rounded)) setAmount(rounded);
      else {
        setAmount(0);
        setCustomAmount(String(rounded));
      }
    }
    if (typeof q.item === 'string' && q.item.trim()) setSuggestedItem(q.item.trim().slice(0, 150));
    setSuggestedUrl(safePath(q.url));
    if (typeof q.design === 'string' && (GIFT_DESIGNS as string[]).includes(q.design)) setDesign(q.design as GiftCardDesign);
  }, [router.isReady, router.query]);

  useEffect(() => {
    if (user?.name && !senderName) setSenderName(user.name.split(' ')[0] ?? user.name);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.name]);

  const amountGel = amount > 0 ? amount : parseGiftAmount(customAmount);
  const amountLabel = amountGel != null ? formatGiftAmount(amountGel) : '0';
  const minDate = todayInTbilisi();
  const maxDate = useMemo(() => new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10), []);
  const toRecipient = mode === 'recipient';

  const startCheckout = async () => {
    if (amountGel == null) return;
    setError(null);
    // 09:00 in Tbilisi (UTC+4, no DST) on the chosen day.
    const deliverAt = toRecipient && sendLater ? new Date(`${deliverDate}T05:00:00.000Z`).toISOString() : null;
    setSubmitting(true);
    try {
      const payload = {
        amountGel,
        senderName: senderName.trim(),
        recipientName: recipientName.trim(),
        recipientEmail: toRecipient ? recipientEmail.trim() : null,
        message: message.trim() || null,
        design,
        deliverAt,
        suggestedItem,
        suggestedUrl,
        lang: cardLang,
      };
      const res =
        gateway === 'stripe'
          ? await stripeWithBogFallback(() => checkoutGiftCardStripe(payload, 'usd'), () => checkoutGiftCard(payload))
          : await checkoutGiftCard(payload);
      window.location.href = res.redirectUrl;
    } catch (err: any) {
      setError(err?.response?.data?.message ?? t('errors.generic'));
      setSubmitting(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (amountGel == null) return setError(t('errors.amount', { min: GIFT_MIN_GEL, max: GIFT_MAX_GEL }));
    if (!recipientName.trim() || !senderName.trim()) return setError(t('errors.names'));
    if (toRecipient && !/^\S+@\S+\.\S+$/.test(recipientEmail.trim())) return setError(t('errors.email'));
    if (toRecipient && sendLater && (!deliverDate || deliverDate < minDate || deliverDate > maxDate)) return setError(t('errors.date'));
    if (!isAuthenticated) {
      openAuthModal({ onSuccess: startCheckout });
      return;
    }
    startCheckout();
  };

  return (
    <form onSubmit={handleSubmit} className="grid gap-8 lg:grid-cols-[1fr_440px]" noValidate>
      <div className="order-2 space-y-6 lg:order-1">
        <AmountPicker
          amount={amount}
          customAmount={customAmount}
          onPreset={(gel) => {
            setAmount(gel);
            setCustomAmount('');
          }}
          onCustomChange={(raw) => {
            setAmount(0);
            setCustomAmount(raw);
          }}
        />

        <section className={cardClass}>
          <h2 className="mb-3 text-sm font-bold text-slate-900 dark:text-white">{t('design.title')}</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {GIFT_DESIGNS.map((d) => (
              <button
                type="button"
                key={d}
                aria-pressed={design === d}
                onClick={() => setDesign(d)}
                className={`rounded-xl border p-2 text-left transition ${design === d ? 'border-indigo-600 ring-2 ring-indigo-600/20' : 'border-slate-200 dark:border-slate-700 hover:border-indigo-400'}`}
              >
                <div className="flex aspect-[1.586/1] items-center justify-center rounded-lg text-2xl" style={{ background: GIFT_THEMES[d].swatch }}>
                  {GIFT_THEMES[d].emoji}
                </div>
                <p className="mt-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">{t(`design.${d}`)}</p>
              </button>
            ))}
          </div>
        </section>

        <section className={`${cardClass} space-y-4`}>
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">{t('recipient.title')}</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400">
              {t('recipient.recipientName')}
              <input className={`${inputClass} mt-1`} maxLength={60} value={recipientName} onChange={(e) => setRecipientName(e.target.value)} />
            </label>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400">
              {t('recipient.senderName')}
              <input className={`${inputClass} mt-1`} maxLength={60} value={senderName} onChange={(e) => setSenderName(e.target.value)} />
            </label>
          </div>
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400">
            {t('recipient.message')}
            <textarea className={`${inputClass} mt-1 min-h-[96px]`} maxLength={500} placeholder={t('recipient.messagePlaceholder')} value={message} onChange={(e) => setMessage(e.target.value)} />
            <span className="mt-1 block text-right text-[11px] text-slate-400">{message.length}/500</span>
          </label>
          {suggestedItem && (
            <div className="flex items-start justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 dark:border-amber-500/20 dark:bg-amber-500/10">
              <div className="text-xs text-amber-900 dark:text-amber-200">
                <p>
                  🎯 {t('recipient.suggestion')}: <strong>{suggestedItem}</strong>
                </p>
                <p className="text-amber-700 dark:text-amber-300/80">{t('recipient.suggestionNote')}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSuggestedItem(null);
                  setSuggestedUrl(null);
                }}
                className="text-xs font-semibold text-amber-800 underline dark:text-amber-200"
              >
                {t('recipient.removeSuggestion')}
              </button>
            </div>
          )}
        </section>

        <GiftDeliveryFields
          mode={mode}
          onModeChange={setMode}
          buyerEmail={user?.email ?? null}
          recipientEmail={recipientEmail}
          onRecipientEmailChange={setRecipientEmail}
          sendLater={sendLater}
          onSendLaterChange={setSendLater}
          deliverDate={deliverDate}
          onDeliverDateChange={setDeliverDate}
          minDate={minDate}
          maxDate={maxDate}
        />
      </div>

      {/* Live preview + pay */}
      <aside className="order-1 lg:order-2">
        <div className="space-y-4 lg:sticky lg:top-24">
          <GiftCardVisual
            design={design}
            amountLabel={amountLabel}
            recipientName={recipientName.trim() || t('preview.recipient')}
            senderName={senderName.trim() || t('preview.sender')}
            message={message.trim() || null}
            lang={cardLang}
          />
          <div className={cardClass}>
            <div className="flex items-center justify-between text-sm">
              <span className="text-slate-600 dark:text-slate-400">{t('pay.total')}</span>
              <span className="text-2xl font-black text-slate-900 dark:text-white">{amountLabel} ₾</span>
            </div>
            {error && (
              <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600 dark:bg-red-500/10 dark:text-red-400">
                {error}
              </p>
            )}
            <div className="mt-4">
              <CheckoutGatewayPicker lang={cardLang} gateway={gateway} onChange={setGateway} stripeEnabled={stripeEnabled} disabled={submitting} />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="mt-4 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-3.5 text-sm font-extrabold text-white shadow-lg shadow-indigo-600/25 transition hover:brightness-110 disabled:opacity-60"
            >
              <Gift className="h-4 w-4" aria-hidden="true" /> {submitting ? t('pay.redirecting') : t('pay.button')}
            </button>
            {!isAuthenticated && <p className="mt-2 text-center text-[11px] text-slate-500">{t('pay.guestHint')}</p>}
            <p className="mt-2 flex items-center justify-center gap-1.5 text-[11px] text-slate-500">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" /> {t('pay.secure')}
            </p>
          </div>
        </div>
      </aside>
    </form>
  );
}
