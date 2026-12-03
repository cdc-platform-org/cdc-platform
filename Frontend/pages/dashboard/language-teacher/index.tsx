import { GetServerSideProps } from 'next';
import { useTranslation } from 'next-i18next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import { Languages } from 'lucide-react';
import ProtectedRoute from '../../../src/components/auth/ProtectedRoute';
import ToolErrorBoundary from '../../../src/components/common/ToolErrorBoundary';
import SEOHead from '../../../src/components/seo/SEOHead';
import ToolShell, { ToolPageHeader } from '../../../src/components/tools/ToolShell';
import LanguageTeacherPanel from '../../../src/components/languageTeacher/LanguageTeacherPanel';
import { canUseLiveAvatar } from '../../../src/components/liveAvatar/TutorLiveAvatar';
import { useAuth } from '../../../src/context/AuthContext';

// ============================================================
// Aia, the 4-skill language teacher (Backend routes/aiaTeacher.ts +
// routes/liveAvatar.ts). Closed test: admin tier only — Simli, Azure Speech and
// the LLM all bill per use, and every user has daily limits enforced by the API.
// The backend is the real gate; the check below only avoids showing a broken page.
// ============================================================

function LanguageTeacherContent() {
  const { t } = useTranslation('languageTeacher');
  const { user } = useAuth();

  if (!canUseLiveAvatar(user?.adminRole)) {
    return (
      <ToolShell backHref="/dashboard">
        <p className="text-sm text-cdc-muted">{t('adminOnly')}</p>
      </ToolShell>
    );
  }

  return (
    <ToolShell backHref="/dashboard">
      <ToolPageHeader icon={Languages} accent="indigo" title={t('pageTitle')} subtitle={t('pageSubtitle')} />
      <LanguageTeacherPanel />
    </ToolShell>
  );
}

export default function LanguageTeacherPage() {
  const { t } = useTranslation('languageTeacher');
  return (
    <>
      <SEOHead title={t('pageTitle')} description={t('pageSubtitle')} noIndex />
      <ProtectedRoute>
        <ToolErrorBoundary>
          <LanguageTeacherContent />
        </ToolErrorBoundary>
      </ProtectedRoute>
    </>
  );
}

export const getServerSideProps: GetServerSideProps = async ({ locale }) => ({
  props: { ...(await serverSideTranslations(locale ?? 'ka', ['common', 'liveAvatar', 'languageTeacher'])) },
});
