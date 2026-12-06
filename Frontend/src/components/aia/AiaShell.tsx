// Frame of the standalone Aia site (aia.cdc.org.ge, see middleware.ts): a clean top bar (logo, diagnostic, my syllabus,
// certificate check, language switcher, profile, and a small link back to the CDC ecosystem) and a small footer, without
// the CDC courses / marketplace navigation. Links are same-host paths, so every existing page keeps working on this domain
// (they use the CDC frame there). Copy: public/locales/<lang>/aiaLanding.json. SEO tags: pages/aia/index.tsx.
import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useTranslation } from 'next-i18next';
import { ArrowRight, ArrowUpRight } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useAuthModal } from '../../context/AuthModalContext';
import LanguageSwitcher from '../layout/LanguageSwitcher';
import UserMenu from '../layout/UserMenu';
import { CDC_MAIN_ORIGIN } from '../../utils/standaloneHosts';
import { configuredAiaHosts, isAiaHost } from '../../utils/aiaHosts';
import AiaLogo from './AiaLogo';
import AiaCodeRain from './AiaCodeRain';

// codeRain: the falling-code background is for the home page only (pages/aia/index.tsx turns it on); the diagnostic, the syllabus and every
// other page that uses this frame keep a clean background, so it is opt-in and off by default.
export default function AiaShell({ children, codeRain = false }: { children: ReactNode; codeRain?: boolean }) {
  const { t } = useTranslation('aiaLanding');
  const { isAuthenticated } = useAuth();
  const { openAuthModal } = useAuthModal();
  // The logo goes to the Aia home: "/" on the Aia domain itself, /aia on every other host (the main site serves the same page there). Decided after mount
  // from the real host, so the server-rendered HTML and the first client render agree.
  const [onAiaHost, setOnAiaHost] = useState(false);
  useEffect(() => setOnAiaHost(isAiaHost(window.location.host, configuredAiaHosts())), []);
  const nav = [
    { href: '/skill-test', label: t('nav.diagnostics') },
    { href: '/dashboard/my-learning', label: t('nav.syllabus') },
    { href: '#certificate', label: t('nav.certificate') }, // in-page anchor: stays on Aia whether it is served as "/" or as /aia
  ];

  return (
    // -mx-4 sm:-mx-6 cancels _app.tsx's app-shell px-4 sm:px-6 (the same trick as SiteHeader), so the top bar, the cover banner and the
    // footer run edge to edge. isolate: the code rain sits at z-0 behind the page, the content at z-10, and neither leaks into other pages' stacking.
    <div className="relative isolate -mx-4 flex min-h-screen flex-col bg-cdc-bg text-cdc-ink sm:-mx-6">
      {codeRain && <AiaCodeRain />}
      <header className="sticky top-0 z-40 border-b border-cdc-border bg-cdc-surface/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 sm:px-6">
          <Link href={onAiaHost ? '/' : '/aia'} className="flex shrink-0 items-center" aria-label={t('brand')} data-testid="aia-logo">
            <AiaLogo alt={t('brand')} priority className="h-9 w-auto sm:h-10" />
          </Link>
          <nav aria-label={t('brand')} className="order-3 flex w-full gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:order-none md:w-auto">
            {nav.map((item) => {
              const cls = 'whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-semibold text-cdc-muted hover:bg-cdc-bg hover:text-cdc-ink';
              // A plain anchor for the in-page link: next/link would resolve "#certificate" against the real page path (/aia) and show it in the address bar of the Aia domain.
              return item.href.startsWith('#')
                ? <a key={item.href} href={item.href} className={cls}>{item.label}</a>
                : <Link key={item.href} href={item.href} className={cls}>{item.label}</Link>;
            })}
            {/* The wide screens show the same link in the top bar; on phones it joins the scrolling row. */}
            <a href={`${CDC_MAIN_ORIGIN}/`} className="inline-flex items-center gap-1 whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-semibold text-cdc-muted hover:text-cdc-ink lg:hidden">{t('nav.cdc')}<ArrowUpRight className="h-3.5 w-3.5" aria-hidden /></a>
          </nav>
          <div className="ml-auto flex items-center gap-1.5">
            <a href={`${CDC_MAIN_ORIGIN}/`} className="hidden items-center gap-1 text-xs font-semibold text-cdc-muted hover:text-cdc-ink lg:inline-flex" data-testid="aia-to-cdc">
              {t('nav.cdc')}<ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
            </a>
            <LanguageSwitcher />
            <UserMenu
              loginFallback={
                <button type="button" onClick={() => openAuthModal()} className="inline-flex items-center gap-1.5 rounded-full bg-cdc-ink px-3.5 py-1.5 text-xs font-semibold text-cdc-surface hover:opacity-90" data-testid="aia-sign-in">
                  {t('nav.signIn')}<ArrowRight className="h-3.5 w-3.5" aria-hidden />
                </button>
              }
            />
          </div>
          {isAuthenticated && <span className="sr-only">{t('nav.menu')}</span>}
        </div>
      </header>

      <main className="relative z-10 flex-1">{children}</main>

      <footer className="relative z-10 border-t border-cdc-border bg-cdc-surface">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-5 gap-y-2 px-4 py-5 text-xs text-cdc-muted sm:px-6">
          <span>© {new Date().getFullYear()} {t('brand')} · <a href={`${CDC_MAIN_ORIGIN}/`} className="font-semibold text-cdc-ink hover:underline">CDC</a> · {t('footer.rights')}</span>
          <span className="ml-auto flex gap-4">
            <Link href="/privacy" className="hover:text-cdc-ink">{t('footer.privacy')}</Link>
            <Link href="/terms" className="hover:text-cdc-ink">{t('footer.terms')}</Link>
            <Link href="/refund-policy" className="hover:text-cdc-ink">{t('footer.refunds')}</Link>
          </span>
        </div>
      </footer>
    </div>
  );
}
