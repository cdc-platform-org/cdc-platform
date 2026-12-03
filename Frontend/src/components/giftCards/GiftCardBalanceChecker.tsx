import { useEffect, useRef, useState, FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import { Search, Copy, Check, ArrowRight, GraduationCap, Radio, ShoppingBag, BookOpen } from 'lucide-react';
import GiftCardVisual from './GiftCardVisual';
import { checkGiftCardBalance, formatGel, GiftCardBalance } from '../../services/giftCardService';
import { resolveLocale } from '../../utils/locale';
import { dateLocaleFor } from '../../utils/dateTime';

// "Got a gift card?" — the recipient types GIFT-XXXX-XXXX, sees the card, the
// remaining balance and the expiry date, and with one click goes on to the
// course catalogue to spend it (the code is entered in the promo field at
// checkout; it is also copyable here). Used inside the /gift-cards tab and on
// /gift-cards/redeem, the page the gift emails link to.
interface Props {
  initialCode?: string;
  // Set when the checker sits next to the buy form (switches tab); otherwise
  // the "buy one too" line links to /gift-cards.
  onBuyClick?: () => void;
}

export default function GiftCardBalanceChecker({ initialCode, onBuyClick }: Props) {
  const router = useRouter();
  const { t } = useTranslation('giftCards');
  const cardLang = resolveLocale(router.locale) === 'ka' ? 'ka' : 'en';
  const [code, setCode] = useState(initialCode?.toUpperCase() ?? '');
  const [card, setCard] = useState<GiftCardBalance | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const lookedUp = useRef<string | null>(null);

  const lookup = async (raw: string) => {
    const c = raw.trim().toUpperCase();
    if (!c) {
      setError(t('redeem.enterCode'));
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setCard(await checkGiftCardBalance(c));
    } catch (err: any) {
      setCard(null);
      setError(err?.response?.status === 429 ? err?.response?.data?.message ?? t('redeem.notFound') : t('redeem.notFound'));
    } finally {
      setLoading(false);
    }
  };

  // A code arriving from the email link (?code=…) is looked up once, at once.
  useEffect(() => {
    if (!initialCode || lookedUp.current === initialCode) return;
    lookedUp.current = initialCode;
    setCode(initialCode.toUpperCase());
    lookup(initialCode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCode]);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    lookup(code);
  };

  const copyCode = async () => {
    if (!card) return;
    try {
      await navigator.clipboard.writeText(card.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard unavailable — the code is visible anyway */
    }
  };

  const dateLocale = dateLocaleFor(router.locale);
  const usable = !!card && card.isActive && card.balance > 0;
  const shopLinks = [
    { href: '/live-trainings', label: t('redeem.trainings'), icon: Radio },
    { href: '/store', label: t('redeem.store'), icon: ShoppingBag },
    { href: '/dashboard/tools/childrens-book', label: t('redeem.book'), icon: BookOpen },
  ];

  return (
    <div className="mx-auto max-w-xl">
      <h2 className="text-center text-2xl font-black text-slate-900 dark:text-white">{t('redeem.title')}</h2>
      <p className="mt-2 text-center text-sm text-slate-600 dark:text-slate-400">{t('redeem.subtitle')}</p>

      <form onSubmit={onSubmit} className="mt-6 flex gap-2">
        <input
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          placeholder={t('redeem.placeholder')}
          aria-label={t('redeem.inputLabel')}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={40}
          className="min-h-[48px] flex-1 rounded-xl border border-slate-300 bg-white px-4 py-3 font-mono text-sm tracking-widest text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
        />
        <button type="submit" disabled={loading} className="inline-flex min-h-[48px] items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-bold text-white hover:bg-indigo-700 disabled:opacity-60">
          <Search className="h-4 w-4" aria-hidden="true" /> {loading ? t('redeem.checking') : t('redeem.check')}
        </button>
      </form>
      {error && (
        <p role="alert" className="mt-3 text-center text-sm text-red-600">
          {error}
        </p>
      )}

      {card && (
        <div className="mt-8 space-y-5">
          <GiftCardVisual
            design={card.design}
            amountLabel={formatGel(card.initialAmount)}
            recipientName={card.recipientName}
            senderName={card.senderName}
            message={card.message}
            code={card.code}
            lang={cardLang}
          />
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/60">
            <div className="flex items-end justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">{t('redeem.balance')}</p>
                <p className="text-4xl font-black text-slate-900 dark:text-white">{formatGel(card.balance)} ₾</p>
                <p className="text-xs text-slate-500">
                  {t('redeem.original')}: {formatGel(card.initialAmount)} ₾
                  {card.expiresAt && (
                    <>
                      {' · '}
                      {t('redeem.validUntil')}: {new Date(card.expiresAt).toLocaleDateString(dateLocale)}
                    </>
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={copyCode}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:border-indigo-400 dark:border-slate-700 dark:text-slate-300"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />} {copied ? t('redeem.copied') : t('redeem.copy')}
              </button>
            </div>
            {!card.isActive && <p className="mt-3 text-sm font-semibold text-red-600">{t('redeem.inactive')}</p>}
            {card.isActive && card.balance <= 0 && <p className="mt-3 text-sm font-semibold text-amber-600">{t('redeem.empty')}</p>}

            {usable && (
              <div className="mt-4">
                <Link
                  href="/courses"
                  className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-3 text-sm font-extrabold text-white no-underline shadow-lg shadow-indigo-600/25 transition hover:brightness-110"
                >
                  <GraduationCap className="h-4 w-4" aria-hidden="true" /> {t('redeem.useNow')} <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <p className="mt-2 text-center text-xs text-slate-500">{t('redeem.useNowHint')}</p>
              </div>
            )}

            <div className="mt-4 rounded-xl bg-slate-50 p-3.5 dark:bg-slate-800/50">
              <p className="text-sm font-bold text-slate-900 dark:text-white">{t('redeem.howTitle')}</p>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{t('redeem.howText')}</p>
            </div>
            {card.suggestedItem && (
              <div className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
                <span>
                  🎯 {t('redeem.suggested')}: <strong>{card.suggestedItem}</strong>
                </span>
                {card.suggestedUrl && (
                  <Link href={card.suggestedUrl} className="shrink-0 font-bold underline">
                    {t('redeem.open')}
                  </Link>
                )}
              </div>
            )}
          </div>

          {usable && (
            <div>
              <p className="mb-2 text-sm font-bold text-slate-900 dark:text-white">{t('redeem.shopTitle')}</p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {shopLinks.map(({ href, label, icon: Icon }) => (
                  <Link
                    key={href}
                    href={href}
                    className="flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-sm font-semibold text-slate-800 no-underline hover:border-indigo-400 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-200"
                  >
                    <Icon className="h-4 w-4 text-indigo-600" aria-hidden="true" /> {label}
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <p className="mt-10 text-center text-sm text-slate-600 dark:text-slate-400">
        {t('redeem.buyOne')}{' '}
        {onBuyClick ? (
          <button type="button" onClick={onBuyClick} className="font-bold text-indigo-600 hover:underline">
            {t('redeem.buyLink')}
          </button>
        ) : (
          <Link href="/gift-cards" className="font-bold text-indigo-600 hover:underline">
            {t('redeem.buyLink')}
          </Link>
        )}
      </p>
    </div>
  );
}
