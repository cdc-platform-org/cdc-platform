/**
 * /dashboard/tools/course-mentor/learn/:courseId — Personal Mentor, a student's
 * course: progress, the lesson list by module, and the open lesson (mentor
 * chat + tasks, src/components/tools/courseMentor/learn/LessonSessionView.tsx).
 * The page uses the wide shell: the lesson list folds into a thin rail while a lesson is open, so the tasks and the code editor get the room.
 * Opens "today's" lesson (first due, unfinished) by default. Without a seat (no pass, no school / pilot cover) the pass card
 * (MentorPassCard) comes first and lessons stay closed. Without access at all (NOT_ENROLLED: an AI-led course with no enrollment /
 * pass / trial, or a course the learner never joined) EnrollRequiredCard replaces the page and links to where to enroll.
 * Between lessons: the Mastery Drill gate ("გაიმეორე სუსტი თემები", then the group final exam card: learn/drill/WeakTopicsGate.tsx)
 * above the weak-topic queue. The exam itself is the sibling page [courseId]/exam.tsx.
 */
import { useCallback, useEffect, useState } from 'react';
import { GetServerSideProps } from 'next';
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import { GraduationCap, Loader2, CheckCircle2, Circle, PlayCircle, PlayIcon, Lock, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import ProtectedRoute from '../../../../../src/components/auth/ProtectedRoute';
import ToolErrorBoundary from '../../../../../src/components/common/ToolErrorBoundary';
import SEOHead from '../../../../../src/components/seo/SEOHead';
import ToolShell, { ToolPageHeader, ToolChip } from '../../../../../src/components/tools/ToolShell';
import ToolUsageRules from '../../../../../src/components/tools/ToolUsageRules';
import LessonSessionView from '../../../../../src/components/tools/courseMentor/learn/LessonSessionView';
import ReinforcementPanel from '../../../../../src/components/tools/courseMentor/learn/reinforcement/ReinforcementPanel';
import WeakTopicsGate from '../../../../../src/components/tools/courseMentor/learn/drill/WeakTopicsGate';
import { KIND_TONE } from '../../../../../src/components/tools/courseMentor/LessonCard';
import { MentorInline } from '../../../../../src/components/tools/courseMentor/MentorMarkdown';
import ExplanationLanguageSwitch from '../../../../../src/components/courseAgent/ExplanationLanguageSwitch';
import FocusGuardShell from '../../../../../src/components/courseProctoring/FocusGuardShell';
import { AgentLocale, LOCALE_NATIVE_NAMES, getPreferredExplanationLocale, setPreferredExplanationLocale, setSessionLocale } from '../../../../../src/services/courseAgentService';
import { getStudentCourse, startLesson, StudentCourse, LessonSession, apiErrorMessage } from '../../../../../src/services/courseMentorService';
import { mentorErrorKey } from '../../../../../src/services/mentorPassService';
import MentorPassCard from '../../../../../src/components/tools/courseMentor/learn/MentorPassCard';
import EnrollRequiredCard from '../../../../../src/components/tools/courseMentor/learn/EnrollRequiredCard';
import { notEnrolledCourse } from '../../../../../src/components/tools/courseMentor/learn/enrollRequiredLib';

function StudentCourseView({ courseId }: { courseId: string }) {
  const { t } = useTranslation('courseMentor');
  const { locale } = useRouter();
  const [course, setCourse] = useState<StudentCourse | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [session, setSession] = useState<LessonSession | null>(null);
  const [opening, setOpening] = useState(false);
  // The lesson list takes 280px; once a lesson is open the student is working, so it folds into a rail (one click brings it back).
  const [navFolded, setNavFolded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Set when the server refuses with NOT_ENROLLED: courseId = the catalog course to enroll in (null = not joined at all).
  const [enroll, setEnroll] = useState<{ courseId: string | null } | null>(null);

  const load = useCallback(() => getStudentCourse(courseId).then((c) => {
    setCourse(c);
    setEnroll(null);
    setSelected((s) => s ?? c.currentLessonId);
  }).catch((err) => {
    const refused = notEnrolledCourse(err);
    if (refused) setEnroll(refused);
    else setError(apiErrorMessage(err, t('errors.load')));
  }), [courseId, t]);

  useEffect(() => { load(); }, [load]);

  const open = async (lessonId: string) => {
    setSelected(lessonId);
    setOpening(true);
    setError(null);
    setSession(null);
    try {
      // start is idempotent: returns the existing session when there is one.
      setSession(await startLesson(courseId, lessonId, getPreferredExplanationLocale(locale ?? 'ka')));
      setNavFolded(true);
      load();
    } catch (err) {
      const refused = notEnrolledCourse(err); // the trial / pass ended meanwhile: show where to enroll instead of a raw error
      if (refused) {
        setEnroll(refused);
        return;
      }
      const key = mentorErrorKey(err);
      setError(key ? t(key) : apiErrorMessage(err, t('errors.generic')));
      if (key === 'codes.PASS_REQUIRED') load(); // the pass ended meanwhile: show the pass card again
    } finally {
      setOpening(false);
    }
  };

  if (!course) {
    return (
      <ToolShell backHref="/dashboard/tools/course-mentor/learn">
        {enroll ? <EnrollRequiredCard catalogCourseId={enroll.courseId} />
          : error ? <p role="alert" className="text-sm font-semibold text-red-600">{error}</p>
          : <Loader2 className="w-6 h-6 animate-spin text-cdc-muted" aria-label={t('loading')} />}
      </ToolShell>
    );
  }

  const lesson = course.lessons.find((l) => l.id === selected) ?? null;
  const pct = course.progress.total ? Math.round((course.progress.completed / course.progress.total) * 100) : 0;

  return (
    <ToolShell width="wide" backHref="/dashboard/tools/course-mentor/learn">
      <ToolPageHeader
        icon={GraduationCap}
        accent="purple"
        title={course.title}
        subtitle={t('learn.progressLong', { done: course.progress.completed, total: course.progress.total, due: course.progress.dueByToday })}
        chips={course.progress.averageScore !== null ? <ToolChip tone="brand">{t('learn.average', { score: course.progress.averageScore })}</ToolChip> : undefined}
      />
      <div className="h-2 rounded-full bg-cdc-surface border border-cdc-border overflow-hidden mb-6"><div className="h-full bg-cdc-primary" style={{ width: `${pct}%` }} /></div>
      <ToolUsageRules toolKey="course-mentor" variant="compact" className="mb-4" />
      {enroll && <EnrollRequiredCard catalogCourseId={enroll.courseId} className="mb-4" />}
      {error && <p role="alert" className="text-sm font-semibold text-red-600 mb-4">{error}</p>}
      <MentorPassCard key={course.seat?.expiresAt ?? 'none'} seat={course.seat} needsEmail={!!course.freeGroupNeedsEmail} onGranted={load} />

      {/* Focus Guard: only an individual AI-agent course with the guard on is affected (rules first, then the watched lesson). */}
      <FocusGuardShell courseId={courseId} lessonId={session ? selected : null} context="LESSON">
      <div className={`grid gap-6 ${navFolded ? 'lg:grid-cols-[48px_minmax(0,1fr)]' : 'lg:grid-cols-[280px_minmax(0,1fr)]'}`}>
        {navFolded && (
          <div className="hidden lg:block">
            <button type="button" onClick={() => setNavFolded(false)} aria-label={t('learn.nav.expand')} title={t('learn.nav.expand')}
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-cdc-border bg-cdc-surface text-cdc-ink cursor-pointer">
              <PanelLeftOpen className="w-5 h-5" aria-hidden />
            </button>
          </div>
        )}
        <nav aria-label={t('learn.lessons')} className={`rounded-2xl border border-cdc-border bg-cdc-surface p-3 max-h-[80vh] overflow-y-auto ${navFolded ? 'lg:hidden' : ''}`}>
          {session && (
            <button type="button" onClick={() => setNavFolded(true)} aria-label={t('learn.nav.collapse')} title={t('learn.nav.collapse')}
              className="hidden lg:flex mb-2 ml-auto h-8 w-8 items-center justify-center rounded-lg border-none bg-transparent text-cdc-muted cursor-pointer">
              <PanelLeftClose className="w-4 h-4" aria-hidden />
            </button>
          )}
          {course.modules.map((m) => (
            <div key={m.id} className="mb-3">
              <p className="px-2 py-1 text-xs font-extrabold text-cdc-muted uppercase">{t('plan.module', { n: m.position })}: <MentorInline text={m.title} /></p>
              <ul>
                {course.lessons.filter((l) => l.moduleId === m.id).map((l) => (
                  <li key={l.id}>
                    <button type="button" onClick={() => open(l.id)} aria-current={l.id === selected ? 'true' : undefined}
                      disabled={l.locked && l.status === 'NOT_STARTED'} title={l.locked ? t('learn.lockedLesson', { date: l.date }) : undefined}
                      className={`w-full flex items-center gap-2 rounded-lg px-2 py-2 text-left text-sm border-none cursor-pointer ${l.id === selected ? 'bg-cdc-primary-soft text-cdc-primary-ink font-bold' : 'bg-transparent text-cdc-ink'}`}>
                      {l.status === 'COMPLETED' ? <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" aria-label={t('learn.statusDone')} />
                        : l.status === 'IN_PROGRESS' ? <PlayCircle className="w-4 h-4 shrink-0 text-cdc-primary" aria-label={t('learn.statusActive')} />
                        : l.locked ? <Lock className="w-4 h-4 shrink-0 text-cdc-muted" aria-label={t('learn.lockedLesson', { date: l.date })} />
                        : <Circle className="w-4 h-4 shrink-0 text-cdc-muted" aria-hidden />}
                      <span className="flex-1 truncate">{l.position}. <MentorInline text={l.title} /></span>
                      {l.score !== null && <span className="text-xs text-cdc-muted">{Math.round(l.score)}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        <div className="min-w-0">
          {lesson && (
            <div className="rounded-2xl border border-cdc-border bg-cdc-surface p-4 md:p-5 mb-4">
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${KIND_TONE[lesson.kind]}`}>{t(`kind.${lesson.kind}`)}</span>
                <span className="text-xs text-cdc-muted">{lesson.date}</span>
              </div>
              <h2 className="text-lg font-extrabold text-cdc-ink">{lesson.position}. <MentorInline text={lesson.title} /></h2>
              <ul className="list-disc pl-5 text-sm text-cdc-muted mt-2">{lesson.objectives.map((o, i) => <li key={i}><MentorInline text={o} /></li>)}</ul>
              {!session && lesson.locked && lesson.status === 'NOT_STARTED' && (
                <p role="status" className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-amber-700 dark:text-amber-300"><Lock className="w-4 h-4" aria-hidden />{t('learn.lockedHint', { date: lesson.date })}</p>
              )}
              {!session && course.seat && !(lesson.locked && lesson.status === 'NOT_STARTED') && (
                <button type="button" onClick={() => open(lesson.id)} disabled={opening}
                  className="mt-4 inline-flex items-center gap-2 rounded-xl bg-cdc-primary px-5 py-2.5 text-sm font-bold text-white border-none cursor-pointer disabled:opacity-60">
                  {opening ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <PlayIcon className="w-4 h-4" aria-hidden />}
                  {lesson.status === 'NOT_STARTED' ? t('learn.startLesson') : t('learn.continueLesson')}
                </button>
              )}
            </div>
          )}
          {session && course.aiLed && (
            <div className="mb-4">
              <ExplanationLanguageSwitch
                value={session.locale ?? getPreferredExplanationLocale(locale ?? 'ka')}
                targetLanguageName={LOCALE_NATIVE_NAMES[course.aiLed.targetLanguage as AgentLocale] ?? course.aiLed.targetLanguage}
                onChange={async (next: AgentLocale) => {
                  setPreferredExplanationLocale(next);
                  try {
                    await setSessionLocale(session.id, next);
                    setSession({ ...session, locale: next });
                  } catch (err) {
                    setError(apiErrorMessage(err, t('errors.generic')));
                  }
                }}
              />
            </div>
          )}
          {/* Weak-topic queue + before/after progress across all lessons (remounts, so re-reads, whenever a lesson is closed). */}
          {/* Drill + exam gate first (hidden while MENTOR_DRILL_ENABLED is off); the AI practice queue stays the fallback below. */}
          {!session && <WeakTopicsGate courseId={courseId} canPractice={!!course.seat} />}
          {!session && <ReinforcementPanel courseId={courseId} canPractice={!!course.seat} />}
          {session && <LessonSessionView initial={session} basic={course.seat?.tier === 'BASIC'} />}
          {!lesson && <p className="text-sm text-cdc-muted">{t('learn.allDone')}</p>}
        </div>
      </div>
      </FocusGuardShell>
    </ToolShell>
  );
}

export default function StudentCoursePage() {
  const { t } = useTranslation('courseMentor');
  const router = useRouter();
  const courseId = typeof router.query.courseId === 'string' ? router.query.courseId : null;
  return (
    <>
      <SEOHead title={t('pageTitle')} description={t('learn.subtitle')} noIndex />
      <ProtectedRoute>
        <ToolErrorBoundary>{courseId && <StudentCourseView courseId={courseId} />}</ToolErrorBoundary>
      </ProtectedRoute>
    </>
  );
}

export const getServerSideProps: GetServerSideProps = async ({ locale }) => ({
  props: { ...(await serverSideTranslations(locale ?? 'ka', ['common', 'courseMentor', 'courseAgent', 'courseProctoring', 'aiCredits'])) },
});
