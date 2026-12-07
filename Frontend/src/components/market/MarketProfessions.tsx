/**
 * "Not sure what to learn?" - the professions the market asks for, in two clear groups: the ones most in demand RIGHT NOW (current job-market
 * trends) and the ones expected to be in demand in the FUTURE (an AI-analysis forecast). The list comes from the market-intelligence agent
 * (GET /api/market-professions, published by an admin); until that endpoint has anything to show the component renders nothing at all.
 * One tap on a profession calls `onPick` with its name: the caller puts it into the goal field and starts the diagnostic (home page:
 * utils/aiaGoal + /skill-test, which starts by itself; /skill-test: the goal step). Texts: namespace `aiaLanding`, keys `market.*` (9 languages).
 * Only the Georgian and English texts exist, every other language reads English.
 */
import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import { ArrowRight, Sparkles, TrendingUp } from 'lucide-react';
import { fetchMarketProfessions } from '../../services/marketProfessionsService';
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
  const { t } = useTranslation('aiaLanding');
  const lang = useRouter().locale === 'ka' ? 'ka' : 'en';
  const [list, setList] = useState<MarketProfession[]>([]);

  useEffect(() => {
    let alive = true;
    fetchMarketProfessions(lang).then((rows) => {
      if (alive) setList(rows);
    });
    return () => {
      alive = false;
    };
  }, [lang]);

  const { trending, future } = splitByKind(list);
  const groups = [
    { key: 'trending', items: trending, Icon: TrendingUp, tile: 'bg-cyan-100 text-cyan-700 dark:bg-cyan-950/50 dark:text-cyan-200' },
    { key: 'future', items: future, Icon: Sparkles, tile: 'bg-violet-100 text-violet-700 dark:bg-violet-950/50 dark:text-violet-200' },
  ].filter((g) => g.items.length > 0);
  if (groups.length === 0) return null;

  return (
    <section className={className} aria-labelledby="market-professions-title" data-testid="market-professions">
      <h2 id="market-professions-title" className="text-lg font-black text-cdc-ink sm:text-xl">{t('market.title')}</h2>
      <p className="mt-1 text-sm text-cdc-muted">{t('market.hint')}</p>
      <div className={`mt-5 grid gap-6 ${groups.length > 1 ? 'md:grid-cols-2' : ''}`}>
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
              {items.map((p) => (
                <li key={p.slug}>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onPick(p.title, p)}
                    aria-label={t('market.startFor', { title: p.title })}
                    data-testid={`market-profession-${p.slug}`}
                    className="group flex w-full items-center gap-3 rounded-xl border border-cdc-border bg-cdc-surface px-4 py-3 text-left transition hover:border-violet-400 hover:shadow-sm focus:outline-none focus:ring-2 focus:ring-violet-500 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-bold text-cdc-ink">{p.title}</span>
                      {p.shortSummary && <span className="mt-0.5 line-clamp-2 block text-xs text-cdc-muted">{p.shortSummary}</span>}
                    </span>
                    <ArrowRight className="h-4 w-4 shrink-0 text-violet-600 transition-transform group-hover:translate-x-0.5" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
