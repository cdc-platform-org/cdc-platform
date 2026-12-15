import { useState, ReactNode } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/router';
import SiteFooter from './SiteFooter';
import BackButton from '../common/BackButton';
import SEOHead from '../seo/SEOHead';

interface SimpleSiteLayoutProps {
  titleKa: string;
  titleEn: string;
  // Meta description shown in search results and OG/Twitter cards — required
  // so every page using this shell gets a real, page-specific description
  // rather than inheriting SEOHead's generic site-wide default.
  descriptionKa: string;
  descriptionEn: string;
  // Key of a dedicated share card in lib/ogPages.ts; omitted = the generic site card.
  ogCard?: string;
  // Render-prop so the page body can translate its own content using the
  // same lang state that drives the nav toggle and SiteFooter.
  children: (lang: 'GEO' | 'ENG') => ReactNode;
}

// Lightweight shared shell (logo + language toggle + SiteFooter) for
// content-only pages — /about, /privacy, /terms, /refund-policy — that don't
// need the homepage's full nav (search bar, mobile menu, chat assistant).
export default function SimpleSiteLayout({ titleKa, titleEn, descriptionKa, descriptionEn, ogCard, children }: SimpleSiteLayoutProps) {
  const router = useRouter();
  // Initialized from and kept in sync with router.locale — globally-mounted
  // shared components (AuthModal chief among them) read router.locale
  // directly, so a purely-local toggle here would leave them showing the
  // wrong language after a switch (confirmed bug on the homepage's own
  // equivalent toggle).
  const [lang, setLang] = useState<'GEO' | 'ENG'>(() => (router.locale === 'en' ? 'ENG' : 'GEO'));

  const handleLangToggle = () => {
    const next = lang === 'GEO' ? 'ENG' : 'GEO';
    setLang(next);
    router.push({ pathname: router.pathname, query: router.query }, router.asPath, {
      locale: next === 'ENG' ? 'en' : 'ka',
      shallow: true,
    });
  };

  return (
    <div className="min-h-dvh bg-slate-950 text-slate-100 flex flex-col -mx-4 sm:mx-0 px-4 sm:px-0">
      <SEOHead title={lang === 'GEO' ? titleKa : titleEn} description={lang === 'GEO' ? descriptionKa : descriptionEn}
        {...(ogCard ? { ogImage: `/api/og/page/${ogCard}${lang === 'ENG' ? '?lang=en' : ''}`, ogImageWidth: 1200, ogImageHeight: 630 } : {})} />

      <nav className="sticky top-0 z-50 border-b border-slate-800 bg-slate-950/90 backdrop-blur-md -mx-4 sm:mx-0 px-4 sm:px-6 py-3 sm:py-4">
        <div className="max-w-3xl mx-auto flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5 no-underline text-current">
            <Image
              src="/images/cdc-logo.png"
              alt={lang === 'GEO' ? 'CDC ლოგო' : 'CDC Logo'}
              width={44}
              height={44}
              className="h-10 w-auto rounded-xl object-cover"
            />
          </Link>
          <button
            type="button"
            onClick={handleLangToggle}
            title={lang === 'GEO' ? 'Switch to English' : 'ქართულ ენაზე გადართვა'}
            className="font-black text-xs px-2.5 py-1.5 rounded-lg border border-slate-800 bg-slate-900/60 text-cyan-400 cursor-pointer"
          >
            {lang === 'GEO' ? 'ENG' : 'GEO'}
          </button>
        </div>
      </nav>

      <main className="flex-1 max-w-3xl mx-auto px-0 sm:px-6 py-8 sm:py-16 w-full min-w-0 break-words">
        <div className="mb-6">
          <BackButton fallbackHref="/" className="text-slate-400 hover:text-slate-100" />
        </div>
        {children(lang)}
      </main>

      <SiteFooter />
    </div>
  );
}
