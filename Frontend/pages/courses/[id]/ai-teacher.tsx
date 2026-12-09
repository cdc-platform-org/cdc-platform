/**
 * /courses/:id/ai-teacher — the workspace of an AI-led course: lessons with the AI teacher, the learner's startup
 * brief and deck, Pitch Studio and Investor Q&A. The explanation language defaults to the site language and can be switched at any time;
 * practice stays in the course's target language.
 */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { GetServerSideProps } from 'next';
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import { Loader2 } from 'lucide-react';
import SiteHeader from '../../../src/components/layout/SiteHeader';
import SiteFooter from '../../../src/components/layout/SiteFooter';
import SEOHead from '../../../src/components/seo/SEOHead';
import ProtectedRoute from '../../../src/components/auth/ProtectedRoute';
import ToolErrorBoundary from '../../../src/components/common/ToolErrorBoundary';
import ExplanationLanguageSwitch from '../../../src/components/courseAgent/ExplanationLanguageSwitch';
import PitchStudio from '../../../src/components/courseAgent/PitchStudio';
import InvestorQa from '../../../src/components/courseAgent/InvestorQa';
import StartupWorkspace from '../../../src/components/courseAgent/StartupWorkspace';
import {
  AgentLocale, LOCALE_NATIVE_NAMES, getPreferredExplanationLocale, joinAgentCourse, setPreferredExplanationLocale,
} from '../../../src/services/courseAgentService';

type Tab = 'lessons' | 'brief' | 'pitch' | 'qa';

function Workspace({ courseId }: { courseId: string }) {
  const { t } = useTranslation('courseAgent');
  const router = useRouter();
  const [tab, setTab] = useState<Tab>('lessons');
  const [mentorCourseId, setMentorCourseId] = useState<string | null>(null);
  const [target, setTarget] = useState('en');
  const [error, setError] = useState<string | null>(null);
  const [locale, setLocale] = useState<AgentLocale>('ka');

  useEffect(() => {
    setLocale(getPreferredExplanationLocale(router.locale ?? 'ka'));
  }, [router.locale]);

  useEffect(() => {
    joinAgentCourse(courseId)
      .then((r) => {
        setMentorCourseId(r.mentorCourseId);
        setTarget(r.targetLanguage);
      })
      .catch((err) => setError(err?.response?.status === 403 ? t('page.notEnrolled') : t('page.loadError')));
  }, [courseId, t]);

  const change = (next: AgentLocale) => {
    setLocale(next);
    setPreferredExplanationLocale(next);
  };

  const targetName = LOCALE_NATIVE_NAMES[target as AgentLocale] ?? target;
  const tabs: Array<[Tab, string]> = [['lessons', t('page.tabLessons')], ['brief', t('page.tabBrief')], ['pitch', t('page.tabPitch')], ['qa', t('page.tabQa')]];

  return (
    <div className="max-w-4xl mx-auto w-full py-8 space-y-6">
      <Link href={`/courses/${courseId}`} className="text-sm font-semibold text-cdc-muted hover:text-cdc-ink no-underline">{t('page.back')}</Link>
      <header>
        <h1 className="text-2xl font-extrabold">{t('page.title')}</h1>
        <p className="mt-1 text-sm text-cdc-muted">{t('page.subtitle')}</p>
      </header>

      {error ? (
        <p role="alert" className="text-sm font-semibold text-red-600">{error}</p>
      ) : !mentorCourseId ? (
        <p className="inline-flex items-center gap-2 text-sm text-cdc-muted"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />{t('page.joining')}</p>
      ) : (
        <>
          <ExplanationLanguageSwitch value={locale} onChange={change} targetLanguageName={targetName} />
          <div role="tablist" className="flex gap-2 overflow-x-auto border-b border-cdc-border">
            {tabs.map(([key, label]) => (
              <button key={key} role="tab" aria-selected={tab === key} type="button" onClick={() => setTab(key)}
                className={`shrink-0 px-4 py-2 text-sm font-bold bg-transparent border-none cursor-pointer border-b-2 ${tab === key ? 'text-cdc-primary-ink border-b-cdc-primary' : 'text-cdc-muted border-b-transparent'}`}>
                {label}
              </button>
            ))}
          </div>
          <div role="tabpanel">
            {tab === 'lessons' && (
              <div className="space-y-3">
                <p className="text-sm text-cdc-muted">{t('page.lessonsHint')}</p>
                <Link href={`/dashboard/tools/course-mentor/learn/${mentorCourseId}`} className="inline-flex rounded-xl bg-cdc-primary px-5 py-2.5 text-sm font-bold text-white no-underline">{t('page.openLessons')}</Link>
              </div>
            )}
            {tab === 'brief' && <StartupWorkspace courseId={courseId} />}
            {tab === 'pitch' && <PitchStudio courseId={courseId} locale={locale} onOpenWorkspace={() => setTab('brief')} />}
            {tab === 'qa' && <InvestorQa courseId={courseId} locale={locale} />}
          </div>
        </>
      )}
    </div>
  );
}

export default function AiTeacherPage() {
  const { t } = useTranslation('courseAgent');
  const router = useRouter();
  const courseId = typeof router.query.id === 'string' ? router.query.id : null;
  return (
    <div className="learning-surface -mx-4 sm:-mx-6 px-4 sm:px-6 min-h-screen flex flex-col bg-cdc-bg text-cdc-ink">
      <SEOHead title={t('page.title')} description={t('page.subtitle')} noIndex />
      <SiteHeader />
      <ProtectedRoute>
        <ToolErrorBoundary>{courseId && <Workspace courseId={courseId} />}</ToolErrorBoundary>
      </ProtectedRoute>
      <SiteFooter />
    </div>
  );
}

export const getServerSideProps: GetServerSideProps = async ({ locale }) => ({
  props: { ...(await serverSideTranslations(locale ?? 'ka', ['common', 'courses', 'courseAgent', 'courseMentor'])) },
});
