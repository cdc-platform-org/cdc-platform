// Ecosystem app switcher (grid icon -> panel of apps), for standalone app headers such as DxfAppShell.
// One account and one credit wallet work across all of them (same Backend); each app is just another address.
// Absolute URLs: the apps live on different hosts (dxf.cdc.org.ge vs www.cdc.org.ge).
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { GraduationCap, LayoutGrid, Scissors, type LucideIcon } from 'lucide-react';
import { CDC_MAIN_ORIGIN, cncDxfCanonicalOrigin } from '../../utils/standaloneHosts';

interface AppLink { id: string; href: string; icon: LucideIcon; tile: string }

// Only standalone apps belong here. Courses (including the English AI mentor) live in the main platform's
// courses section, not in this switcher.
const APPS: AppLink[] = [
  { id: 'Cdc', href: `${CDC_MAIN_ORIGIN}/`, icon: GraduationCap, tile: 'from-violet-500 to-indigo-600' },
  { id: 'Dxf', href: '/', icon: Scissors, tile: 'from-cyan-500 to-blue-600' },
];

export default function AppSwitcher({ current = 'Dxf' }: { current?: string }) {
  const { t } = useTranslation('cncDxfApp');
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-haspopup="true" aria-label={t('appsLabel')} title={t('appsLabel')}
        data-testid="app-switcher" className="inline-flex h-9 w-9 items-center justify-center rounded-full text-cdc-muted hover:bg-cdc-bg hover:text-cdc-ink">
        <LayoutGrid className="h-5 w-5" aria-hidden />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-50 mt-2 w-72 rounded-2xl border border-cdc-border bg-cdc-surface p-2 shadow-xl">
          <p className="px-3 pb-1 pt-2 text-[11px] font-bold uppercase tracking-wide text-cdc-muted">{t('appsLabel')}</p>
          {APPS.map((app) => {
            const Icon = app.icon;
            // The current app links to its own home ("/"); on the main site the DXF entry points at its domain.
            const href = app.id === current ? '/' : app.id === 'Dxf' ? `${cncDxfCanonicalOrigin()}/` : app.href;
            return (
              <a key={app.id} href={href} role="menuitem" aria-current={app.id === current ? 'page' : undefined}
                className={`flex items-center gap-3 rounded-xl px-3 py-2.5 hover:bg-cdc-bg ${app.id === current ? 'bg-cdc-bg' : ''}`}>
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br ${app.tile}`}>
                  <Icon className="h-5 w-5 text-white" aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-bold text-cdc-ink">{t(`app${app.id}`)}</span>
                  <span className="block truncate text-xs text-cdc-muted">{t(`app${app.id}Hint`)}</span>
                </span>
              </a>
            );
          })}
        </div>
      )}
    </div>
  );
}
