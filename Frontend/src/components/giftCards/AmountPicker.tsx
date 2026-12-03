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
      {/* pt-2: the "popular" badge is centred on the top edge of its button, half of it above the row. */}
      <div className="grid grid-cols-2 gap-2 pt-2 sm:grid-cols-3 xl:grid-cols-[repeat(5,minmax(0,1fr))_minmax(0,1.7fr)]">
        {GIFT_PRESETS_GEL.map((gel) => {
          const selected = amount === gel;
          const popular = gel === GIFT_POPULAR_GEL;
          return (
            <button
              type="button"
              key={gel}
              aria-pressed={selected}
              onClick={() => onPreset(gel)}
              className={`relative flex min-h-[56px] min-w-0 items-center justify-center rounded-xl border px-3 text-lg font-black leading-none transition ${
                popular ? 'pb-2 pt-3.5' : 'py-3'
              } ${
                selected
                  ? 'border-indigo-600 bg-indigo-600 text-white shadow-lg shadow-indigo-600/25'
                  : popular
                  ? 'border-amber-400 bg-amber-50 text-slate-900 hover:border-amber-500 dark:border-amber-500/60 dark:bg-amber-500/10 dark:text-white'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:border-indigo-400'
              }`}
            >
              {popular && (
                <span className="pointer-events-none absolute left-1/2 top-0 z-10 inline-flex max-w-[calc(100%-0.5rem)] -translate-x-1/2 -translate-y-1/2 items-center gap-0.5 rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-semibold leading-none text-white shadow-sm">
                  <Star className="h-2 w-2 shrink-0 fill-current" aria-hidden="true" />
                  <span className="truncate">{t('amount.popular')}</span>
                </span>
              )}
              {gel} ₾
            </button>
          );
        })}
        <div className={`col-span-2 min-w-0 rounded-xl border sm:col-span-3 xl:col-span-1 ${customActive ? 'border-indigo-600 ring-2 ring-indigo-600/20' : 'border-slate-200 dark:border-slate-700'}`}>
          <input
            inputMode="decimal"
            aria-label={t('amount.custom')}
            placeholder={t('amount.custom')}
            value={customAmount}
            onFocus={() => onCustomChange(customAmount)}
            onChange={(e) => onCustomChange(e.target.value.replace(/[^0-9.,]/g, ''))}
            className="block h-full min-h-[56px] w-full min-w-0 truncate rounded-xl bg-transparent px-2 py-3 text-center text-base font-black text-slate-900 dark:text-white placeholder:text-xs placeholder:font-semibold placeholder:text-slate-400 focus:outline-none"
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
