import { useTranslation } from 'next-i18next';
import { Star } from 'lucide-react';
import { GIFT_MAX_GEL, GIFT_MIN_GEL, GIFT_POPULAR_GEL, GIFT_PRESETS_GEL } from './giftCardLimits';

// Quick amount buttons (50 / 100 / 200 / 300 / 500 ₾) plus a free-typed
// amount. `amount === 0` means "the typed amount is in use". The 300 ₾
// preset carries a "popular" badge: it covers one full course.
interface Props {
  amount: number;
  customAmount: string;
  onPreset: (gel: number) => void;
  onCustomChange: (raw: string) => void;
}

export default function AmountPicker({ amount, customAmount, onPreset, onCustomChange }: Props) {
  const { t } = useTranslation('giftCards');
  const customActive = amount === 0;

  return (
    <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5">
      <h2 className="mb-3 text-sm font-bold text-slate-900 dark:text-white">{t('amount.title')}</h2>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {GIFT_PRESETS_GEL.map((gel) => {
          const selected = amount === gel;
          const popular = gel === GIFT_POPULAR_GEL;
          return (
            <button
              type="button"
              key={gel}
              aria-pressed={selected}
              onClick={() => onPreset(gel)}
              className={`relative min-h-[56px] rounded-xl border px-3 py-3 text-lg font-black transition ${
                selected
                  ? 'border-indigo-600 bg-indigo-600 text-white shadow-lg shadow-indigo-600/25'
                  : popular
                  ? 'border-amber-400 bg-amber-50 text-slate-900 hover:border-amber-500 dark:border-amber-500/60 dark:bg-amber-500/10 dark:text-white'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:border-indigo-400'
              }`}
            >
              {popular && (
                <span className="absolute -top-2.5 left-1/2 inline-flex -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-white">
                  <Star className="h-2.5 w-2.5 fill-current" aria-hidden="true" /> {t('amount.popular')}
                </span>
              )}
              {gel} ₾
            </button>
          );
        })}
        <div className={`col-span-2 rounded-xl border sm:col-span-3 lg:col-span-1 ${customActive ? 'border-indigo-600 ring-2 ring-indigo-600/20' : 'border-slate-200 dark:border-slate-700'}`}>
          <input
            inputMode="decimal"
            aria-label={t('amount.custom')}
            placeholder={t('amount.custom')}
            value={customAmount}
            onFocus={() => onCustomChange(customAmount)}
            onChange={(e) => onCustomChange(e.target.value.replace(/[^0-9.,]/g, ''))}
            className="h-full min-h-[56px] w-full rounded-xl bg-transparent px-3 py-3 text-center text-lg font-black text-slate-900 dark:text-white placeholder:text-sm placeholder:font-semibold focus:outline-none"
          />
        </div>
      </div>
      <p className="mt-2 flex flex-wrap items-center justify-between gap-x-4 text-xs text-slate-500">
        <span>{t('amount.range', { min: GIFT_MIN_GEL, max: GIFT_MAX_GEL })}</span>
        <span className="font-semibold text-amber-700 dark:text-amber-300">★ {t('amount.popularHint')}</span>
      </p>
    </section>
  );
}
