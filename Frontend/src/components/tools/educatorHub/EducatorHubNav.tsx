/**
 * Educator Hub navigation. Before this, all 9 modules sat in one horizontal
 * tab row that clipped the last tabs on desktop. Now:
 *   - lg and up: a left sidebar with the modules grouped (Create / Assess /
 *     Adapt) plus a "Start" item — nothing can be clipped;
 *   - below lg: a horizontally scrollable chip row with edge fades and
 *     arrow buttons, every chip reachable by scroll, swipe or arrows.
 * Also exports HubHome, the start view ("What do you need today?") with the
 * teacher's recent materials on top.
 * Groups and ids: HUB_GROUPS in educatorHubShared.tsx.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Home } from 'lucide-react';
import type { TFunction } from 'i18next';
import { HUB_GROUPS, MODULE_ICON, TAB_LABEL_KEY, type TabId } from './educatorHubShared';

type T = TFunction<'educatorHub', undefined>;
const label = (t: T, id: TabId) => (id === 'home' ? t('hubHome') : t(TAB_LABEL_KEY[id].key, TAB_LABEL_KEY[id].fallback));

function itemClass(active: boolean) {
  return `w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-bold transition-colors ${active ? 'bg-cdc-primary text-white shadow-sm' : 'text-cdc-ink hover:bg-cdc-primary-soft'}`;
}

export function EducatorHubSidebar({ t, active, onChange }: { t: T; active: TabId; onChange: (id: TabId) => void }) {
  return (
    <nav aria-label={t('pageTitle')} className="hidden lg:block no-print" data-testid="hub-sidebar">
      <div className="sticky top-24 max-h-[calc(100vh-7rem)] overflow-y-auto overscroll-contain space-y-5 rounded-2xl border border-cdc-border bg-cdc-surface p-3">
        <button type="button" onClick={() => onChange('home')} className={itemClass(active === 'home')} aria-current={active === 'home' ? 'page' : undefined}>
          <Home className="w-4 h-4 shrink-0" aria-hidden />{t('hubHome')}
        </button>
        {HUB_GROUPS.map(group => (
          <div key={group.id}>
            <p className="px-3 mb-1.5 text-[11px] font-black uppercase tracking-wider text-cdc-muted">{t(group.labelKey)}</p>
            <div className="space-y-1">
              {group.items.map(id => {
                const Icon = MODULE_ICON[id];
                return (
                  <button key={id} type="button" onClick={() => onChange(id)} className={itemClass(active === id)} aria-current={active === id ? 'page' : undefined} data-testid={`hub-nav-${id}`}>
                    <Icon className="w-4 h-4 shrink-0" aria-hidden /><span className="min-w-0">{label(t, id)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </nav>
  );
}

export function EducatorHubChips({ t, active, onChange }: { t: T; active: TabId; onChange: (id: TabId) => void }) {
  const scroller = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  const update = () => {
    const el = scroller.current;
    if (!el) return;
    setEdges({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
  };
  useEffect(() => {
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  // Keep the active chip in view after a change. Scrolls ONLY the chip row
  // horizontally: Element.scrollIntoView also scrolls every ancestor (the
  // window), which yanked the page up to this row (at the top of the page)
  // whenever a module was opened from a card/button lower down.
  useEffect(() => {
    const row = scroller.current;
    const chip = row?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!row || !chip) return;
    const rowBox = row.getBoundingClientRect();
    const chipBox = chip.getBoundingClientRect();
    const target = row.scrollLeft + (chipBox.left - rowBox.left) - (rowBox.width - chipBox.width) / 2;
    row.scrollTo({ left: Math.max(0, target), behavior: 'smooth' });
  }, [active]);
  const ids: TabId[] = ['home', ...HUB_GROUPS.flatMap(g => g.items)];
  const scrollBy = (dx: number) => scroller.current?.scrollBy({ left: dx, behavior: 'smooth' });
  return (
    <div className="relative lg:hidden mb-5 no-print" data-testid="hub-chips">
      {edges.left && <div className="pointer-events-none absolute left-0 top-0 bottom-0 w-10 bg-gradient-to-r from-cdc-bg to-transparent z-10" />}
      {edges.right && <div className="pointer-events-none absolute right-0 top-0 bottom-0 w-10 bg-gradient-to-l from-cdc-bg to-transparent z-10" />}
      {edges.left && (
        <button type="button" onClick={() => scrollBy(-200)} aria-label={t('navScrollLeft')} className="absolute left-0 top-1/2 -translate-y-1/2 z-20 inline-flex h-11 w-11 items-center justify-center rounded-full bg-cdc-surface border border-cdc-border shadow-sm">
          <ChevronLeft className="w-4 h-4" aria-hidden />
        </button>
      )}
      {edges.right && (
        <button type="button" onClick={() => scrollBy(200)} aria-label={t('navScrollRight')} className="absolute right-0 top-1/2 -translate-y-1/2 z-20 inline-flex h-11 w-11 items-center justify-center rounded-full bg-cdc-surface border border-cdc-border shadow-sm">
          <ChevronRight className="w-4 h-4" aria-hidden />
        </button>
      )}
      <div ref={scroller} onScroll={update} className="flex gap-2 overflow-x-auto scroll-smooth px-1 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="tablist" aria-label={t('pageTitle')}>
        {ids.map(id => {
          const Icon = id === 'home' ? Home : MODULE_ICON[id];
          const isActive = active === id;
          return (
            <button key={id} type="button" role="tab" aria-selected={isActive} aria-current={isActive ? 'page' : undefined} onClick={() => onChange(id)}
              className={`shrink-0 inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3.5 py-2 text-sm font-bold whitespace-nowrap ${isActive ? 'bg-cdc-primary text-white border-cdc-primary' : 'bg-cdc-surface text-cdc-ink border-cdc-border'}`}>
              <Icon className="w-4 h-4" aria-hidden />{label(t, id)}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function HubHome({ t, onOpen, recent }: { t: T; onOpen: (id: TabId) => void; recent?: ReactNode }) {
  return (
    <section data-testid="hub-home">
      <h2 className="text-xl font-extrabold text-cdc-ink">{t('hubHomeTitle')}</h2>
      <p className="mt-1 mb-5 text-sm text-cdc-muted">{t('hubHomeSubtitle')}</p>
      {recent}
      {HUB_GROUPS.map(group => (
        <div key={group.id} className="mb-6">
          <p className="mb-2 text-xs font-black uppercase tracking-wider text-cdc-muted">{t(group.labelKey)}</p>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {group.items.map(id => {
              const Icon = MODULE_ICON[id];
              return (
                <button key={id} type="button" onClick={() => onOpen(id)} data-testid={`hub-card-${id}`}
                  className="text-left rounded-2xl border border-cdc-border bg-cdc-surface p-4 hover:border-cdc-primary/50 hover:shadow-card transition">
                  <span className="flex items-center gap-2 text-sm font-black text-cdc-ink"><Icon className="w-5 h-5 text-cdc-primary-ink" aria-hidden />{label(t, id)}</span>
                  <span className="mt-1.5 block text-xs leading-relaxed text-cdc-muted">{t(`moduleDesc_${id}`)}</span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </section>
  );
}
