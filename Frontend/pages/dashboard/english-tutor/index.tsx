import ToolUsageRules from '../../../src/components/tools/ToolUsageRules';
import DigitalToolAccessGate from '../../../src/components/tools/DigitalToolAccessGate';
import { useRouter } from 'next/router';
import { GetServerSideProps } from 'next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import ToolGuideButton from '../../../src/components/tools/ToolGuideButton';
import { GraduationCap } from 'lucide-react';
import ProtectedRoute from '../../../src/components/auth/ProtectedRoute';
import AdminOnlyToolGate from '../../../src/components/tools/AdminOnlyToolGate';
import EnglishTutorPanel from '../../../src/components/dashboard/EnglishTutorPanel';
import SEOHead from '../../../src/components/seo/SEOHead';
import { resolveLocale, contentLocale } from '../../../src/utils/locale';
import ToolMediaBanner from '../../../src/components/tools/ToolMediaBanner';
import ToolShell, { ToolPageHeader } from '../../../src/components/tools/ToolShell';
import { useEnglishMentorName } from '../../../src/hooks/useEnglishMentorName';

const dict = {
  ka: {
    title: 'ინგლისური ენის მენტორი',
    subtitle: 'პრაქტიკა კითხვაში, წერაში, გრამატიკაში, ლექსიკაში, მოსმენასა და დიალოგში — თქვენს დონეზე, თქვენს ენაზე ახსნილი.',
  },
  en: {
    title: 'English Language Mentor',
    subtitle: 'Practice Reading, Writing, Grammar, Vocabulary, Listening, and Dialogue — at your level, explained in your language.',
  },
};

function EnglishTutorContent({ title }: { title: string }) {
  const router = useRouter();
  const lang = contentLocale(resolveLocale(router.locale));
  const t = dict[lang];

  return (
    <ToolShell backHref="/dashboard/tools" width="narrow">
      <ToolPageHeader icon={GraduationCap} accent="purple" title={title} subtitle={t.subtitle} actions={<ToolGuideButton guide="englishTutor" />} />
      <ToolUsageRules toolKey="english-tutor" variant="compact" className="mb-6" />
      <ToolMediaBanner slug="english-tutor" alt={t.title} />
      <EnglishTutorPanel lang={lang} />
    </ToolShell>
  );
}

export default function EnglishTutorPage() {
  const mentorName = useEnglishMentorName();
  const router = useRouter();
  const lang = contentLocale(resolveLocale(router.locale));
  const t = dict[lang];

  return (
    <>
      {/* Rendered unconditionally, above ProtectedRoute: an anonymous
          crawler never sees EnglishTutorContent at all (ProtectedRoute
          renders null/a loading placeholder for it until auth resolves),
          so the noindex tag has to live here to actually reach the DOM —
          nesting it inside the gated content would silently never render
          for exactly the audience (unauthenticated crawlers) it's meant
          for. Same fix applied to media-studio.tsx. */}
      <SEOHead title={mentorName} description={t.subtitle} noIndex />
      <ProtectedRoute>
        <AdminOnlyToolGate slug="english-tutor"><DigitalToolAccessGate toolKey="english-tutor"><EnglishTutorContent title={mentorName} /></DigitalToolAccessGate></AdminOnlyToolGate>
      </ProtectedRoute>
    </>
  );
}

export const getServerSideProps: GetServerSideProps = async ({ locale }) => ({
  props: { ...(await serverSideTranslations(locale ?? 'ka', ['common', 'liveAvatar'])) },
});
