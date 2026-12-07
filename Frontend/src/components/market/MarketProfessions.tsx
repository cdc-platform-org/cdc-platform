/**
 * "Not sure what to learn?" - the digital professions the market asks for, in two clear groups: most in demand TODAY and in demand in the FUTURE.
 * The list comes from the market-intelligence agent (GET /api/market-professions, refreshed every 10 days, which the header says). When that list is
 * empty or the API does not answer, the built-in starter list (utils/marketProfessionsSeed.ts, 5 + 5 professions) is shown instead, so the block
 * never disappears.
 * A tap on a profession opens a plain-words explanation for a complete beginner ("what it means", "what they really do") and the button
 * "Learn this profession", which calls `onPick` with the profession's name: the caller puts it into the goal field and starts the free diagnostic
 * (Aia home: components/aia/AiaHero.tsx; /skill-test: the goal step). Texts: namespace `aiaLanding`, keys `market.*`; the profession texts exist in
 * Georgian and English, every other language reads English.
 */
import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { useAiaText } from '../../hooks/useAiaText';
import { ArrowRight, ChevronDown, RefreshCw, Sparkles, TrendingUp } from 'lucide-react';
import { fetchMarketProfessions } from '../../services/marketProfessionsService';
import { seedProfessions } from '../../utils/marketProfessionsSeed';
import { splitByKind, type MarketProfession } from '../../utils/marketProfessions';

interface Props {
  /** The profession's name (it becomes the goal text) and the whole row. */
  onPick: (goal: string, profession: MarketProfession) => void;
  /** Locks the buttons while a diagnostic is already being prepared. */
  disabled?: boolean;
  /** Spacing of the whole block, set by the page that places it. */
  className?: string;
}

export default function MarketProfessions({ onPick, disabled = false, className = '' }: Props) {
  const t = useAiaText();
  const lang = useRouter().locale === 'ka' ? 'ka' : 'en';
  const [list, setList] = useState<MarketProfession[]>([]);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetchMarketProfessions(lang).then((rows) => {
      if (alive) setList(rows);
    });
    return () => {
      alive = false;
    };
  }, [lang]);

  // An empty or failed answer shows the built-in list; a non-empty one always wins.
  const shown = list.length > 0 ? list : seedProfessions(lang);
  const { trending, future } = splitByKind(shown);
  const groups = [
    { key: 'trending', items: trending, Icon: TrendingUp, tile: 'bg-cyan-100 text-cyan-700 dark:bg-cyan-950/50 dark:text-cyan-200' },
    { key: 'future', items: future, Icon: Sparkles, tile: 'bg-violet-100 text-violet-700 dark:bg-violet-950/50 dark:text-violet-200' },
  ].filter((g) => g.items.length > 0);

  return (
    <section className={className} aria-labelledby="market-professions-title" data-testid="market-professions">
      <h2 id="market-professions-title" className="text-lg font-black text-cdc-ink sm:text-xl">{t('market.title')}</h2>
      <p className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-200" data-testid="market-refresh">
        <RefreshCw className="h-3.5 w-3.5" aria-hidden />{t('market.refresh')}
      </p>
      <p className="mt-2 text-sm text-cdc-muted">{t('market.hint')}</p>
      <div className={`mt-5 grid gap-6 text-left ${groups.length > 1 ? 'md:grid-cols-2' : ''}`}>
        {groups.map(({ key, items, Icon, tile }) => (
          <div key={key} data-testid={`market-group-${key}`}>
            <div className="flex items-start gap-3">
              <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${tile}`}><Icon className="h-5 w-5" aria-hidden /></span>
              <div>
                <h3 className="text-base font-bold text-cdc-ink">{t(`market.${key}.title`)}</h3>
                <p className="text-xs text-cdc-muted">{t(`market.${key}.subtitle`)}</p>
              </div>
            </div>
            <ul className="mt-3 space-y-2">
              {items.map((p) => {
                const isOpen = open === p.slug;
                const panelId = `market-panel-${p.slug}`;
                return (
                  <li key={p.slug} className={`rounded-xl border bg-cdc-surface transition ${isOpen ? 'border-violet-400 shadow-sm' : 'border-cdc-border hover:border-violet-300'}`}>
                    <button
                      type="button"
                      onClick={() => setOpen(isOpen ? null : p.slug)}
                      aria-expanded={isOpen}
                      aria-controls={panelId}
                      data-testid={`market-profession-${p.slug}`}
                      className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left focus:outline-none focus:ring-2 focus:ring-violet-500"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-bold text-cdc-ink">{p.title}</span>
                        {p.shortSummary && <span className="mt-0.5 line-clamp-2 block text-xs text-cdc-muted">{p.shortSummary}</span>}
                      </span>
                      <ChevronDown className={`h-4 w-4 shrink-0 text-violet-600 transition-transform ${isOpen ? 'rotate-180' : ''}`} aria-hidden />
                    </button>
                    {isOpen && (
                      <div id={panelId} className="space-y-3 border-t border-cdc-border px-4 pb-4 pt-3 text-sm" data-testid={`market-panel-${p.slug}`}>
                        <div>
                          <h4 className="text-xs font-black uppercase tracking-wide text-violet-700 dark:text-violet-300">{t('market.whatItMeans')}</h4>
                          <p className="mt-1 leading-relaxed text-cdc-ink">{p.whatItMeans || p.shortSummary}</p>
                        </div>
                        {p.whatTheyDo && (
                          <div>
                            <h4 className="text-xs font-black uppercase tracking-wide text-violet-700 dark:text-violet-300">{t('market.whatTheyDo')}</h4>
                            <p className="mt-1 whitespace-pre-line leading-relaxed text-cdc-ink">{p.whatTheyDo}</p>
                          </div>
                        )}
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() => onPick(p.title, p)}
                          aria-label={t('market.startFor', { title: p.title })}
                          data-testid={`market-learn-${p.slug}`}
                          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-violet-600 px-4 text-sm font-bold text-white hover:bg-violet-700 focus:outline-none focus:ring-2 focus:ring-violet-500 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {t('market.learn')}<ArrowRight className="h-4 w-4" aria-hidden />
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
