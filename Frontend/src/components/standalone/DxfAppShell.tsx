// Standalone app frame for Photo to CNC DXF on its own domain (dxf.cdc.org.ge, see middleware.ts): a focused SaaS
// header (brand, video guide, app switcher, language, credit balance + "add credits", sign-in) and a small footer, with none of
// the CDC courses/marketplace navigation. Children render inside ToolChromeContext, so ToolShell skips the CDC
// header/footer. SEO tags for this app: pages/dxf/index.tsx. Copy: public/locales/<lang>/cncDxfApp.json.
import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import { LogIn, PlayCircle } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import LanguageSwitcher from '../layout/LanguageSwitcher';
import CreditBalanceBar from '../aiCredits/CreditBalanceBar';
import { useAiCredits } from '../aiCredits/useAiCredits';
import { ToolChromeContext } from '../tools/ToolChromeContext';
import { CDC_MAIN_ORIGIN } from '../../utils/standaloneHosts';
import AppSwitcher from './AppSwitcher';
import DxfLogo from './DxfLogo';
import DxfTutorialModal from './DxfTutorialModal';
import { useToolTutorialVideo } from '../tools/useToolTutorialVideo';

export const DXF_BRAND = 'Photo to CNC DXF';

export default function DxfAppShell({ children }: { children: ReactNode }) {
  const { t } = useTranslation('cncDxfApp');
  const { isAuthenticated, loading } = useAuth();
  const credits = useAiCredits(isAuthenticated);
  // Georgian spacing fixes live in styles/globals.css (.dxf-ka).
  const { locale } = useRouter();
  // The button only exists once the admin has set a tutorial video (admin "Tool trials" page).
  const video = useToolTutorialVideo('cnc-dxf');
  const [videoOpen, setVideoOpen] = useState(false);

  return (
    <ToolChromeContext.Provider value={{ standalone: true }}>
      <div className={`flex min-h-screen flex-col bg-cdc-bg text-cdc-ink ${locale === 'ka' ? 'dxf-ka' : ''}`}>
        <header className="sticky top-0 z-40 border-b border-cdc-border bg-cdc-surface/95 backdrop-blur">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 sm:px-6">
            <Link href="/" className="flex min-w-0 items-center gap-2" aria-label={DXF_BRAND}>
              <DxfLogo className="h-8 w-8 shrink-0" />
              <span className="truncate text-base font-black tracking-tight">{DXF_BRAND}</span>
            </Link>
            <div className="ml-auto flex items-center gap-1.5">
              {video && (
                <button type="button" onClick={() => setVideoOpen(true)} className="inline-flex items-center gap-1.5 rounded-full border border-cyan-300 bg-cyan-50 px-3 py-1.5 text-xs font-bold text-cyan-800 hover:bg-cyan-100 dark:border-cyan-800 dark:bg-cyan-950/40 dark:text-cyan-200" data-testid="dxf-video-button">
                  <PlayCircle className="h-3.5 w-3.5" aria-hidden /><span className="hidden sm:inline">{t('videoButton')}</span><span className="sm:hidden">{t('videoButtonShort')}</span>
                </button>
              )}
              <LanguageSwitcher />
              <AppSwitcher current="Dxf" />
              {!loading && !isAuthenticated && (
                <Link href="/auth/login?redirect=%2F" className="inline-flex items-center gap-1.5 rounded-full bg-cdc-primary px-3.5 py-1.5 text-xs font-semibold text-white hover:opacity-90" data-testid="dxf-sign-in">
                  <LogIn className="h-3.5 w-3.5" aria-hidden />{t('signIn')}
                </Link>
              )}
            </div>
            {isAuthenticated && credits.status && (
              <div className="w-full sm:w-auto sm:order-none flex justify-end" data-testid="dxf-header-credits">
                <CreditBalanceBar status={credits.status} toolKey="cnc-dxf" />
              </div>
            )}
          </div>
        </header>

        <main className="flex-1">{children}</main>
        {videoOpen && video && <DxfTutorialModal url={video} onClose={() => setVideoOpen(false)} />}

        <footer className="border-t border-cdc-border bg-cdc-surface">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-5 gap-y-2 px-4 py-5 text-xs text-cdc-muted sm:px-6">
            <span>© {new Date().getFullYear()} {DXF_BRAND} · {t('footerPart')} <a href={`${CDC_MAIN_ORIGIN}/`} className="font-semibold text-cdc-ink hover:underline">CDC</a></span>
            <span className="ml-auto flex gap-4">
              <Link href="/privacy" className="hover:text-cdc-ink">{t('privacy')}</Link>
              <Link href="/terms" className="hover:text-cdc-ink">{t('terms')}</Link>
              <Link href="/refund-policy" className="hover:text-cdc-ink">{t('refunds')}</Link>
            </span>
          </div>
        </footer>
      </div>
    </ToolChromeContext.Provider>
  );
}
