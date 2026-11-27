import { GetServerSideProps } from 'next';
import { useTranslation } from 'next-i18next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import ProtectedRoute from '../../src/components/auth/ProtectedRoute';
import ToolErrorBoundary from '../../src/components/common/ToolErrorBoundary';
import SEOHead from '../../src/components/seo/SEOHead';
import SiteHeader from '../../src/components/layout/SiteHeader';
import AiaDemoStage from '../../src/components/aiaDemo/AiaDemoStage';
import { canUseLiveAvatar } from '../../src/components/liveAvatar/TutorLiveAvatar';
import { useAuth } from '../../src/context/AuthContext';

// ============================================================
// Stage demo of Aia, CDC's "Lego architect" (Backend routes/aiaDemo.ts): a voice orb
// and a live course canvas for the presentation. Closed test, admin tier only; the
// backend is the real gate, the check below only avoids showing a broken page.
// A separate page from /dashboard/language-teacher on purpose: that one stays as it is.
// Uses Azure OpenAI + Azure Speech only (no Simli video).
// ============================================================

function AiaDemoContent() {
  const { t } = useTranslation('aiaDemo');
  const { user } = useAuth();
  const allowed = canUseLiveAvatar(user?.adminRole);

  return (
    // -mx-4 / sm:-mx-6 cancel the site wrapper's side padding, so the dark stage runs edge to edge.
    <div className="-mx-4 flex min-h-screen flex-col bg-slate-950 text-slate-100 sm:-mx-6">
      <SiteHeader />
      <main className="mx-auto w-full max-w-[1500px] flex-1 px-3 pb-12 pt-4 sm:px-6 sm:pt-6">
        {allowed ? <AiaDemoStage /> : <p className="text-sm text-slate-300">{t('adminOnly')}</p>}
      </main>
      {/* Entrance animation of canvas items (kept out of the global stylesheet: this page only). */}
      <style jsx global>{`
        @keyframes aiaDemoIn {
          from {
            opacity: 0;
            transform: translateY(8px) scale(0.98);
          }
          to {
            opacity: 1;
            transform: none;
          }
        }
        .aia-in {
          animation: aiaDemoIn 0.45s ease both;
        }
        @media (prefers-reduced-motion: reduce) {
          .aia-in {
            animation: none;
          }
        }
      `}</style>
    </div>
  );
}

export default function AiaDemoPage() {
  const { t } = useTranslation('aiaDemo');
  return (
    <>
      <SEOHead title={t('pageTitle')} description={t('pageSubtitle')} noIndex />
      <ProtectedRoute>
        <ToolErrorBoundary>
          <AiaDemoContent />
        </ToolErrorBoundary>
      </ProtectedRoute>
    </>
  );
}

export const getServerSideProps: GetServerSideProps = async ({ locale }) => ({
  props: { ...(await serverSideTranslations(locale ?? 'ka', ['common', 'aiaDemo'])) },
});
