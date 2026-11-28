import { GetServerSideProps } from 'next';
import { useTranslation } from 'next-i18next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import ProtectedRoute from '../../src/components/auth/ProtectedRoute';
import ToolErrorBoundary from '../../src/components/common/ToolErrorBoundary';
import SEOHead from '../../src/components/seo/SEOHead';
import AiaDemoStage from '../../src/components/aiaDemo/AiaDemoStage';
import { canUseLiveAvatar } from '../../src/components/liveAvatar/TutorLiveAvatar';
import { useAuth } from '../../src/context/AuthContext';

// ============================================================
// Stage demo of Aia, CDC's "Lego architect" (Backend routes/aiaDemo.ts): a voice orb and a live
// course canvas for the presentation, in the calm "obsidian" look: one dark surface, hairline glass
// cards, teal + indigo accents. Closed test, admin tier only; the backend is the real gate, the
// check below only avoids showing a broken page. A separate page from /dashboard/language-teacher
// on purpose: that one stays as it is. Azure OpenAI + Azure Speech only (no Simli video).
// It brings its own minimal top bar instead of the site header, so nothing competes with the stage.
// ============================================================

function AiaDemoContent() {
  const { t } = useTranslation('aiaDemo');
  const { user } = useAuth();
  const allowed = canUseLiveAvatar(user?.adminRole);

  return (
    // -mx-4 / sm:-mx-6 cancel the site wrapper's side padding, so the dark stage runs edge to edge.
    <div className="relative -mx-4 flex min-h-screen flex-col bg-[#090C12] text-slate-50 selection:bg-teal-500/25 selection:text-teal-200 sm:-mx-6">
      {/* Ultra-subtle ambient glow: teal top-left, indigo top-right */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{ background: 'radial-gradient(circle at 22% 22%, rgba(20,184,166,0.07), transparent 42%), radial-gradient(circle at 78% 14%, rgba(99,102,241,0.08), transparent 44%)' }}
      />
      <div className="relative z-10 flex min-h-screen flex-col">
        {allowed ? (
          <AiaDemoStage />
        ) : (
          <main className="mx-auto w-full max-w-[1240px] px-4 py-16 sm:px-6">
            <p className="text-sm text-slate-300">{t('adminOnly')}</p>
          </main>
        )}
      </div>
      {/* Entrance animation of canvas items (kept out of the global stylesheet: this page only). */}
      <style jsx global>{`
        @keyframes aiaDemoIn {
          from {
            opacity: 0;
            transform: translateY(10px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }
        .aia-in {
          animation: aiaDemoIn 380ms cubic-bezier(0.22, 1, 0.36, 1) both;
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
