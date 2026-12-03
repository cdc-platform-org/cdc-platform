import Link from 'next/link';
import { useRouter } from 'next/router';
import { ArrowLeft, ShieldAlert } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useAuth } from '../../context/AuthContext';

// Admin chrome is ka/en only (same as the admin panel's own KA/EN switch).
// The short* pair is the phone (< 768px) version that fits on one line.
const STRINGS = {
  ka: { label: 'ადმინისტრატორის რეჟიმი', back: 'ადმინ პანელში დაბრუნება', shortLabel: 'ადმინისტრატორის რეჟიმი', shortBack: 'ადმინ პანელი' },
  en: { label: 'Admin Mode', back: 'Back to Admin Panel', shortLabel: 'Admin mode', shortBack: 'Panel' },
};

// Sticky reminder shown to any admin-team member browsing the public/
// student site (not while they're actually inside /admin, which has its
// own chrome) — lets them jump back without hunting for a way in. Rendered
// globally in _app.tsx rather than per-page, so it follows them regardless
// of which public page they're on.
// Stage pages stay clean for a presentation: no admin banner over the screen.
const CLEAN_STAGE_PAGES = ['/dashboard/aia-demo'];

export default function AdminModeBar() {
  const router = useRouter();
  const { user } = useAuth();
  const lang = router.locale === 'ka' ? 'ka' : 'en';
  const t = STRINGS[lang];
  const bar = useRef<HTMLDivElement>(null);
  const visible = !!user?.adminRole && !router.pathname.startsWith('/admin') && !CLEAN_STAGE_PAGES.includes(router.pathname);

  useEffect(() => {
    if (!visible || !bar.current) return;
    const root = document.documentElement;
    const update = () => root.style.setProperty('--adminbar-h', `${bar.current?.offsetHeight ?? 0}px`);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(bar.current);
    return () => { observer.disconnect(); root.style.removeProperty('--adminbar-h'); };
  }, [visible]);

  if (!visible) return null;

  return (
    <>
    <div aria-hidden="true" style={{ height: 'var(--adminbar-h, 41px)' }} />
    <div ref={bar} data-admin-mode-bar className="fixed bottom-0 inset-x-0 z-[70] bg-slate-900 text-white border-t border-cyan-500/30 shadow-[0_-4px_20px_rgba(0,0,0,0.3)] pb-[env(safe-area-inset-bottom,0px)]">
      {/* Phones: one slim line (short label + small pill). md+: the full sentence. */}
      <div className="max-w-7xl mx-auto px-4 h-10 md:h-auto md:py-2.5 flex items-center justify-between md:justify-center gap-2 md:gap-3 text-[11px] md:text-sm font-bold whitespace-nowrap">
        <span className="flex min-w-0 items-center gap-1.5 text-amber-400">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span className="truncate md:hidden">{t.shortLabel}</span>
          <span className="hidden md:inline">{t.label}</span>
        </span>
        <Link
          href="/admin"
          className="shrink-0 inline-flex items-center gap-1 rounded-full bg-cyan-500/15 px-2 py-1 md:bg-transparent md:p-0 text-cyan-400 hover:text-cyan-300 no-underline"
        >
          <ArrowLeft className="hidden md:block w-3.5 h-3.5" />
          <span className="md:hidden">{t.shortBack}</span>
          <span className="hidden md:inline">{t.back}</span>
        </Link>
      </div>
    </div>
    </>
  );
}
