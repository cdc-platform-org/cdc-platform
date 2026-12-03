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
// course canvas for the presentation. The look is the CDC logo's world in a modern vector style:
// deep navy-indigo, neon cyan / violet / magenta, silver, a faint neon grid floor - laid out like a
// streaming player (a "now playing" card on the left, the course as a playlist on the right).
// Closed test, admin tier only; the backend is the real gate, the check below only avoids showing a
// broken page. A separate page from /dashboard/language-teacher on purpose: that one stays as it is.
// Azure OpenAI + Azure Speech only (no Simli video). It brings its own top bar instead of the site
// header, so nothing competes with the stage. The palette is `aia` in tailwind.config.js; the art
// (bricks, cover, equalizer, ring) is in src/components/aiaDemo/art.
// ============================================================

// A faint vector grid (the logo's neon floor) that fades out towards the edges and the bottom.
const GRID_STYLE = {
  backgroundImage: 'linear-gradient(rgba(139,92,246,0.09) 1px, transparent 1px), linear-gradient(90deg, rgba(139,92,246,0.09) 1px, transparent 1px)',
  backgroundSize: '64px 64px',
  maskImage: 'radial-gradient(ellipse 75% 60% at 50% 0%, #000 0%, transparent 78%)',
  WebkitMaskImage: 'radial-gradient(ellipse 75% 60% at 50% 0%, #000 0%, transparent 78%)',
} as const;

function AiaDemoContent() {
  const { t } = useTranslation('aiaDemo');
  const { user } = useAuth();
  const allowed = canUseLiveAvatar(user?.adminRole);

  return (
    // -mx-4 / sm:-mx-6 cancel the site wrapper's side padding, so the dark stage runs edge to edge.
    <div className="relative -mx-4 flex min-h-screen flex-col overflow-x-clip bg-aia-base text-aia-ink selection:bg-aia-violet/40 selection:text-white sm:-mx-6">
      {/* Aurora: cyan top-left, violet top-right, a breath of magenta at the bottom (the glow under the logo's "D") */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(60% 45% at 14% 0%, rgba(34,211,238,0.13), transparent 70%), radial-gradient(55% 45% at 88% 2%, rgba(139,92,246,0.2), transparent 70%), radial-gradient(60% 40% at 50% 100%, rgba(217,70,239,0.09), transparent 70%)',
        }}
      />
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-[640px]" style={GRID_STYLE} />
      <div className="relative z-10 flex min-h-screen flex-col">
        {allowed ? (
          <AiaDemoStage />
        ) : (
          <main className="mx-auto w-full max-w-[1320px] px-4 py-16 sm:px-6">
            <p className="text-sm text-aia-mute">{t('adminOnly')}</p>
          </main>
        )}
      </div>
      {/* Motion of the stage (kept out of the global stylesheet: this page only), all off for "reduce motion":
          aia-in = entrance of canvas items, aia-float = the floating bricks of the cover, aia-eq = the equalizer. */}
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
        @keyframes aiaFloat {
          0%,
          100% {
            transform: translateY(0);
          }
          50% {
            transform: translateY(-7px);
          }
        }
        @keyframes aiaEq {
          0%,
          100% {
            transform: scaleY(0.32);
          }
          50% {
            transform: scaleY(1);
          }
        }
        /* The site clips sideways overflow with overflow-x:hidden on body and the shell, which turns each into a
           (non-scrolling) scroll container and silently disables every position:sticky inside - the top bar and the
           left card here. 'clip' clips the same way without being a scroll container, so sticky works on this page
           (html keeps its own overflow-x:hidden, which is what stops a horizontal page scroll). */
        html body,
        .app-shell.app-shell {
          overflow-x: clip;
        }
        /* dark scrollbars and form controls on the dark stage */
        html {
          color-scheme: dark;
        }
        .aia-in {
          animation: aiaDemoIn 380ms cubic-bezier(0.22, 1, 0.36, 1) both;
        }
        .aia-float {
          animation: aiaFloat 7s ease-in-out infinite;
        }
        .aia-eq {
          animation: aiaEq 900ms ease-in-out infinite;
        }
        @media (prefers-reduced-motion: reduce) {
          .aia-in,
          .aia-float,
          .aia-eq {
            animation: none;
          }
          .aia-eq {
            transform: scaleY(0.6);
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
