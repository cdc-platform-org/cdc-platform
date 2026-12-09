import { ReactNode, useLayoutEffect, useRef, useState, useEffect, useCallback } from 'react';
import { ChevronDown, Menu, Search, X } from 'lucide-react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import { useAuth } from '../../context/AuthContext';
import AdminCopilotPanel from './AdminCopilotPanel';
import { AdminLangProvider, useAdminLang } from '../../context/AdminLangContext';
import { ADMIN_LANGS } from '../../i18n/admin';
import type { AdminLang } from '../../i18n/admin';
import { ADMIN_LANG_NAMES } from '../../i18n/admin/locales';
import { adminDict } from '../../data/adminDict';
import { BADGE_COLOR_CLASS, NAV_ITEMS, SECTION_ORDER, activeHref } from './adminNav';
import { getSidebarBadgeCounts, markSidebarSectionSeen, AdminSidebarBadgeCounts } from '../../services/adminPanelService';

import { at } from '../../i18n/admin';
const TIER_BADGE: Record<string, string> = {
  SUPER_ADMIN: 'bg-gradient-to-r from-amber-400 to-orange-500 text-white',
  MANAGER: 'bg-gradient-to-r from-cyan-500 to-sky-600 text-white',
  MODERATOR: 'bg-gradient-to-r from-purple-500 to-indigo-600 text-white',
};

// `responsive` is kept so existing pages that pass it still compile; the layout is now responsive everywhere (below lg the menu is a
// slide-over drawer opened from the top bar, from lg up it is the fixed sidebar it always was).
interface AdminLayoutProps { children: ReactNode; responsive?: boolean }

function AdminLayoutInner({ children }: AdminLayoutProps) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const router = useRouter();
  const { user, logout } = useAuth();
  const { lang, setLang } = useAdminLang();
  // Menu vocabulary exists in KA/EN only; the other locales show the English menu.
  const t = adminDict[lang === 'ka' ? 'ka' : 'en'];

  // Quick filter over the menu (matches the label in either language).
  const [navQuery, setNavQuery] = useState('');
  const q = navQuery.trim().toLowerCase();
  const currentHref = activeHref(router.pathname);
  const visibleNav = NAV_ITEMS.filter((item) => !item.tiers || (user?.adminRole && item.tiers.includes(user.adminRole))).filter(
    (item) => !q || adminDict.ka.nav[item.labelKey].toLowerCase().includes(q) || adminDict.en.nav[item.labelKey].toLowerCase().includes(q),
  );
  // Sections fold open / closed (the choice is remembered in this browser). A section with the current page in it is always open, and while the
  // search box is in use every section with a match is open, so nothing can hide a page the admin is looking for.
  const activeSection = NAV_ITEMS.find((i) => i.href === currentHref)?.section;
  const [openSections, setOpenSections] = useState<string[]>(['overview', 'aia']);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('cdc-admin-nav-open') ?? 'null');
      if (Array.isArray(saved)) setOpenSections(saved.filter((x): x is string => typeof x === 'string'));
    } catch { /* a broken saved value only means the default folding */ }
  }, []);
  const toggleSection = (section: string) => {
    const next = openSections.includes(section) ? openSections.filter((x) => x !== section) : [...openSections, section];
    setOpenSections(next);
    try { localStorage.setItem('cdc-admin-nav-open', JSON.stringify(next)); } catch { /* private mode: folding just is not remembered */ }
  };
  const groupedNav = SECTION_ORDER.map((section) => ({
    section,
    items: visibleNav.filter((item) => item.section === section),
  })).filter((group) => group.items.length > 0);

  // Polled independently of the rest of the sidebar (60s, same interval as
  // NotificationBell.tsx's identical pattern) rather than passed down as a
  // prop — nothing above AdminLayout persists across an /admin/* route
  // change (see the sidebar-scroll comment below), so this has to refetch
  // itself on every mount regardless. The count is a live server-side
  // query each time (see adminPanel.ts's /sidebar-badges), so a badge
  // simply disappears/shrinks on the next poll once an admin resolves the
  // underlying item — no client-side decrement bookkeeping needed here.
  const [badgeCounts, setBadgeCounts] = useState<AdminSidebarBadgeCounts | null>(null);
  const loadBadgeCounts = useCallback(() => {
    getSidebarBadgeCounts()
      .then(setBadgeCounts)
      .catch(() => {});
  }, []);
  useEffect(() => {
    loadBadgeCounts();
    const timer = setInterval(loadBadgeCounts, 60000);
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) loadBadgeCounts();
    };
    window.addEventListener('pageshow', onPageShow);
    return () => {
      clearInterval(timer);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [loadBadgeCounts]);

  // Visiting a BLUE-badged section's own page marks it seen — the next
  // badgeCounts poll (up to 60s later) then shows 0 for it. Keyed off
  // router.pathname (not mount) since AdminLayout remounts on every /admin/*
  // navigation anyway (see the sidebar-scroll comment below).
  useEffect(() => {
    const item = NAV_ITEMS.find((i) => i.href === router.pathname && i.seenSection);
    if (!item?.seenSection) return;
    markSidebarSectionSeen(item.seenSection)
      .then(loadBadgeCounts)
      .catch(() => {});
  }, [router.pathname, loadBadgeCounts]);

  // Each admin page mounts its own <AdminLayout>, so this <aside> is torn
  // down and rebuilt on every route change — losing its scrollTop even
  // though `scroll={false}` on the nav links already stops the outer page
  // from jumping. Persist scrollTop to sessionStorage (survives the
  // unmount/remount) and restore it before paint on the next mount.
  const sidebarRef = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const el = sidebarRef.current;
    if (!el) return;
    const saved = sessionStorage.getItem('cdc-admin-sidebar-scroll');
    if (saved) el.scrollTop = parseInt(saved, 10);
    const onScroll = () => sessionStorage.setItem('cdc-admin-sidebar-scroll', String(el.scrollTop));
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, []);

  // Mobile drawer: closes on route change (a page switch), on Escape, and while it is open the page behind it does not scroll.
  const closeMobileNav = useCallback(() => setMobileNavOpen(false), []);
  useEffect(() => {
    router.events.on('routeChangeStart', closeMobileNav);
    return () => router.events.off('routeChangeStart', closeMobileNav);
  }, [router.events, closeMobileNav]);
  useEffect(() => {
    if (!mobileNavOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMobileNavOpen(false); };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [mobileNavOpen]);

  return (
    <div className="min-h-screen flex bg-gray-50 dark:bg-[#0b0f19] transition-colors">
      {/* SIDEBAR — sticky + independently scrolling so navigating (or a long
          nav list) never yanks the whole page's scroll position back to top. */}
      {/* Backdrop of the mobile drawer (below lg only): a tap outside the menu closes it. */}
      {mobileNavOpen && <div className="fixed inset-0 z-40 bg-black/60 lg:hidden" aria-hidden="true" onClick={closeMobileNav} />}
      <aside
        ref={sidebarRef}
        id="admin-navigation"
        // Below lg: a fixed slide-over drawer (hidden off-screen by default). From lg: the same sticky 16rem sidebar as before.
        className={`fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] transition-transform duration-200 ${
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full invisible lg:visible'
        } lg:translate-x-0 lg:sticky lg:top-0 lg:bottom-auto lg:left-auto lg:z-auto lg:w-64 lg:max-w-none lg:h-screen flex shrink-0 overflow-y-auto bg-gradient-to-b from-slate-950 to-slate-900 text-slate-200 flex-col`}
      >
        <div className="relative px-6 py-6 border-b border-slate-800">
          <button
            type="button"
            onClick={closeMobileNav}
            aria-label={lang === 'ka' ? 'მენიუს დახურვა' : at("Close menu")}
            className="lg:hidden absolute right-3 top-3 inline-flex h-9 w-9 items-center justify-center rounded-lg border-none bg-slate-800/70 text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
          <div className="flex items-center gap-2.5">
            <div className="relative">
              <div className="absolute inset-0 bg-cyan-500/40 blur-lg rounded-lg" aria-hidden="true" />
              <div className="relative bg-gradient-to-tr from-cyan-500 to-purple-600 text-white px-3 py-1.5 rounded-lg font-black text-sm tracking-wider shadow-lg">
                {at("CDC")}
              </div>
            </div>
            <span className="font-bold text-sm tracking-wide">{t.chrome.adminPanel}</span>
          </div>
          {user?.adminRole && (
            <span
              className={`inline-block mt-3 text-[10px] font-bold uppercase tracking-widest px-2.5 py-1 rounded-full ${TIER_BADGE[user.adminRole]}`}
            >
              {user.adminRole.replace('_', ' ')}
            </span>
          )}
        </div>

        <div className="px-3 pt-4">
          <label className="relative block">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
            <input
              type="search"
              value={navQuery}
              onChange={(e) => setNavQuery(e.target.value)}
              placeholder={lang === 'ka' ? 'მენიუში ძებნა…' : at("Search menu…")}
              aria-label={lang === 'ka' ? 'მენიუში ძებნა' : at("Search menu")}
              className="w-full rounded-lg bg-slate-800/70 border border-slate-700 pl-8 pr-3 py-2 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-cyan-500"
            />
          </label>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-5">
          {groupedNav.length === 0 && <p className="px-3 text-xs text-slate-500">{t.common.noResults}</p>}
          {groupedNav.map(({ section, items }) => (
            <div key={section}>
              {(() => {
                const expanded = !!q || section === activeSection || openSections.includes(section);
                return (
                  <>
              <button
                type="button"
                onClick={() => toggleSection(section)}
                aria-expanded={expanded}
                disabled={!!q || section === activeSection}
                className="mb-1.5 flex w-full items-center justify-between rounded-md border-none bg-transparent px-3 text-left text-[10px] font-bold uppercase tracking-widest text-slate-500 enabled:cursor-pointer enabled:hover:text-slate-300"
              >
                <span>{t.navSections[section]}</span>
                <ChevronDown className={`h-3 w-3 transition-transform ${expanded ? '' : '-rotate-90'}`} aria-hidden="true" />
              </button>
              {expanded && <div className="space-y-1">
                {items.map((item) => {
                  const isActive = currentHref === item.href;
                  const Icon = item.icon;
                  const badgeCount = item.badgeKey ? badgeCounts?.[item.badgeKey] : undefined;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      scroll={false}
                      onClick={closeMobileNav}
                      className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium no-underline transition-colors ${
                        isActive
                          ? 'bg-gradient-to-r from-cyan-500/20 to-purple-600/20 text-white border border-cyan-500/30 shadow-[0_0_16px_rgba(34,211,238,0.15)]'
                          : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="flex-1 min-w-0">{t.nav[item.labelKey]}</span>
                      {!!badgeCount && (
                        <span
                          className={`shrink-0 inline-flex items-center justify-center min-w-[1.25rem] h-5 px-1.5 rounded-full text-[10px] font-black ${
                            BADGE_COLOR_CLASS[item.badgeColor ?? 'red']
                          }`}
                        >
                          {badgeCount > 9 ? '9+' : badgeCount}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </div>}
                  </>
                );
              })()}
            </div>
          ))}
        </nav>

        <div className="px-4 py-5 border-t border-slate-800 space-y-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="shrink-0 w-8 h-8 rounded-full bg-gradient-to-tr from-cyan-500 to-purple-600 flex items-center justify-center text-xs font-black text-white">
              {(user?.name ?? user?.email ?? '?').charAt(0).toUpperCase()}
            </div>
            <div className="text-xs text-slate-400 truncate">{user?.email}</div>
          </div>
          {/* Prominent, real button (not the small text link this used to
              be) — the "exit admin chrome, browse as a regular user"
              affordance. AdminModeBar (rendered globally in _app.tsx)
              is the way back once here. */}
          <Link
            href="/"
            className="flex items-center justify-center gap-1.5 w-full text-xs font-bold text-white bg-gradient-to-r from-cyan-500 to-purple-600 hover:opacity-90 rounded-lg px-3 py-2.5 no-underline transition-opacity"
          >
            {t.chrome.backToSite}
          </Link>
          <div className="flex items-center justify-center">
            <button
              type="button"
              onClick={() => { logout(); router.push('/'); }}
              className="text-xs font-medium text-red-400 hover:text-red-300 bg-transparent border-none cursor-pointer"
            >
              {t.chrome.logout}
            </button>
          </div>
        </div>
      </aside>

      {/* MAIN CONTENT */}
      <div className="flex-1 min-w-0 w-full flex flex-col">
        {/* TOPBAR */}
        <header className={`h-14 shrink-0 sticky top-0 z-10 border-b border-gray-200 dark:border-slate-800 bg-white/80 dark:bg-[#0e1422]/80 backdrop-blur-md flex items-center justify-between lg:justify-end px-3 sm:px-6 transition-colors`}>
          <button
            type="button"
            className="lg:hidden inline-flex h-9 w-9 items-center justify-center rounded-lg border border-gray-300 dark:border-slate-700 bg-transparent text-gray-700 dark:text-slate-200 cursor-pointer"
            aria-label={lang === 'ka' ? 'მენიუს გახსნა' : at("Open menu")}
            aria-expanded={mobileNavOpen}
            aria-controls="admin-navigation"
            onClick={() => setMobileNavOpen(true)}
          >
            <Menu className="w-5 h-5" aria-hidden="true" />
          </button>
          <div className="flex items-center rounded-lg border border-gray-200 dark:border-slate-700 overflow-hidden text-xs font-bold">
            <button
              type="button"
              onClick={() => setLang('ka')}
              className={`px-3 py-1.5 border-none cursor-pointer transition-colors ${
                lang === 'ka' ? 'bg-slate-900 text-white' : 'bg-white dark:bg-slate-900/60 text-gray-500 dark:text-slate-400 hover:bg-gray-50 dark:hover:bg-slate-800'
              }`}
            >
              {at("KA")}
            </button>
            <button
              type="button"
              onClick={() => setLang('en')}
              className={`px-3 py-1.5 border-none cursor-pointer transition-colors ${
                lang === 'en' ? 'bg-slate-900 text-white' : 'bg-white dark:bg-slate-900/60 text-gray-500 dark:text-slate-400 hover:bg-gray-50 dark:hover:bg-slate-800'
              }`}
            >
              {at("EN")}
            </button>
            <select
              aria-label={at("More languages")}
              value={lang === 'ka' || lang === 'en' ? '' : lang}
              onChange={(e) => e.target.value && setLang(e.target.value as AdminLang)}
              className={`px-2 py-1.5 border-none cursor-pointer text-xs font-bold ${
                lang === 'ka' || lang === 'en' ? 'bg-white dark:bg-slate-900/60 text-gray-500 dark:text-slate-400' : 'bg-slate-900 text-white'
              }`}
            >
              <option value="">{at("Other…")}</option>
              {ADMIN_LANGS.filter((l) => l !== 'ka' && l !== 'en').map((l) => (
                <option key={l} value={l}>{ADMIN_LANG_NAMES[l]}</option>
              ))}
            </select>
          </div>
        </header>

        <main className="flex-1 min-w-0 w-full px-3 py-4 sm:px-8 sm:py-8">{children}</main>
        {/* Admin assistant "Iako": SUPER_ADMIN only (it reads money data and prepares price changes). */}
        {user?.adminRole === 'SUPER_ADMIN' && <AdminCopilotPanel />}
      </div>
    </div>
  );
}

export default function AdminLayout({ children }: AdminLayoutProps) {
  return (
    <AdminLangProvider>
      <AdminLayoutInner>{children}</AdminLayoutInner>
    </AdminLangProvider>
  );
}
