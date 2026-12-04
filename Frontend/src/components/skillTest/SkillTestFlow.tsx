/**
 * Free skill diagnostic - the whole public flow on one page: pick a track, answer the questions one at a time, read the report,
 * and start the 7-day free trial of the recommended course from the result screen (no card).
 * Texts: namespace `skillTest` (9 languages). The API is public (src/services/skillDiagnosticService.ts); only the trial button needs an account:
 * a visitor gets the registration modal first, and after signing up the trial starts by itself (the page re-opens with ?trial=1&course=...).
 */
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { ArrowLeft, ArrowRight, CheckCircle2, Loader2 } from 'lucide-react';
import { useTranslation } from 'next-i18next';
import { useAuth } from '../../context/AuthContext';
import { useAuthModal } from '../../context/AuthModalContext';
import {
  DiagnosticReport,
  DiagnosticStart,
  DiagnosticTrack,
  activateLearningTrial,
  getDiagnosticTracks,
  startDiagnostic,
  submitDiagnostic,
} from '../../services/skillDiagnosticService';

type Phase = 'pick' | 'questions' | 'result';
interface ApiFailure { response?: { status?: number; data?: { code?: string } } }

const statusStyle = { strong: 'bg-emerald-500', improve: 'bg-amber-500', gap: 'bg-rose-500' } as const;

export default function SkillTestFlow() {
  const { t } = useTranslation('skillTest');
  const router = useRouter();
  const lang = router.locale === 'ka' ? 'ka' : 'en';
  const { user } = useAuth();
  const { openAuthModal } = useAuthModal();

  const [phase, setPhase] = useState<Phase>('pick');
  const [tracks, setTracks] = useState<DiagnosticTrack[]>([]);
  const [session, setSession] = useState<DiagnosticStart | null>(null);
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [report, setReport] = useState<DiagnosticReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [trialMessage, setTrialMessage] = useState<string | null>(null);

  useEffect(() => {
    getDiagnosticTracks(lang).then(setTracks).catch(() => setError(t('errorLoad')));
  }, [lang, t]);

  const start = async (trackId: string) => {
    setBusy(true);
    setError(null);
    try {
      setSession(await startDiagnostic(trackId, lang));
      setAnswers({});
      setStep(0);
      setPhase('questions');
    } catch (err) {
      const status = (err as ApiFailure).response?.status;
      setError(status === 503 || status === 429 ? t('busy') : t('errorLoad'));
    } finally {
      setBusy(false);
    }
  };

  const finish = async () => {
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      setReport(await submitDiagnostic(session.token, answers, lang));
      setPhase('result');
    } catch {
      setError(t('errorSubmit'));
    } finally {
      setBusy(false);
    }
  };

  const startTrial = useCallback(
    async (courseId: string | null) => {
      setBusy(true);
      setTrialMessage(null);
      try {
        await activateLearningTrial({ courseId, source: 'diagnostic' });
        await router.push(courseId ? `/courses/${courseId}/learn` : '/dashboard');
      } catch (err) {
        const code = (err as ApiFailure).response?.data?.code;
        if (code === 'ALREADY_ENROLLED' && courseId) await router.push(`/courses/${courseId}/learn`);
        else if (code === 'TRIAL_ALREADY_USED') setTrialMessage(t('trialUsed'));
        else if (code === 'TRIAL_EMAIL_UNVERIFIED') setTrialMessage(t('trialEmailUnverified'));
        else if (code === 'TRIAL_NETWORK_LIMIT') setTrialMessage(t('trialNetworkLimit'));
        else setTrialMessage(t('errorSubmit'));
      } finally {
        setBusy(false);
      }
    },
    [router, t]
  );

  const onTrialClick = () => {
    const courseId = report?.recommendedCourseId ?? null;
    if (user) return void startTrial(courseId);
    // The registration wizard can leave this page, so the way back carries what is needed to start the trial by itself.
    const back = `/skill-test?trial=1${courseId ? `&course=${courseId}` : ''}`;
    openAuthModal({ mode: 'register', onSuccess: () => void startTrial(courseId), redirectPath: back });
  };

  // Returning from registration: ?trial=1 starts the trial for the recommended course, once.
  useEffect(() => {
    if (!router.isReady || !user || router.query.trial !== '1') return;
    const course = typeof router.query.course === 'string' ? router.query.course : null;
    void router.replace('/skill-test', undefined, { shallow: true });
    void startTrial(course);
  }, [router.isReady, router.query.trial, router.query.course, user, router, startTrial]);

  if (phase === 'pick') {
    return (
      <div>
        <p className="text-sm text-cdc-muted">{t('chooseTrack')}</p>
        {error && <p role="alert" className="mt-4 rounded-lg bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}
        <div className="mt-5 grid gap-4 sm:grid-cols-3">
          {tracks.map((track) => (
            <button
              key={track.id}
              type="button"
              disabled={busy}
              onClick={() => start(track.id)}
              className="rounded-xl border border-cdc-border bg-cdc-surface p-5 text-left transition-colors hover:border-cdc-primary hover:bg-cdc-primary-soft disabled:opacity-60"
            >
              <span className="block text-base font-bold text-cdc-ink">{track.title}</span>
              <span className="mt-2 block text-xs text-cdc-muted">{t('questionCount', { n: track.questionCount })}</span>
              <span className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-cdc-primary-ink">{t('start')}<ArrowRight className="h-4 w-4" aria-hidden="true" /></span>
            </button>
          ))}
          {tracks.length === 0 && !error && <Loader2 className="h-5 w-5 animate-spin text-cdc-muted" aria-label={t('loading')} />}
        </div>
        {lang === 'en' && router.locale !== 'en' && <p className="mt-6 text-xs text-cdc-muted">{t('englishNote')}</p>}
      </div>
    );
  }

  if (phase === 'questions' && session) {
    const question = session.questions[step];
    const total = session.questions.length;
    const picked = answers[question.id];
    const last = step === total - 1;
    return (
      <div>
        <div className="flex items-center justify-between text-xs font-semibold text-cdc-muted">
          <span>{session.title}</span>
          <span>{t('questionOf', { current: step + 1, total })}</span>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-cdc-primary-soft" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={step + 1}>
          <div className="h-full rounded-full bg-cdc-primary transition-all" style={{ width: `${((step + 1) / total) * 100}%` }} />
        </div>
        <h2 className="blog-heading-safe mt-6 text-lg font-bold text-cdc-ink">{question.text}</h2>
        <div className="mt-4 grid gap-3" role="radiogroup" aria-label={question.text}>
          {question.options.map((option, index) => (
            <button
              key={`${question.id}-${index}`}
              type="button"
              role="radio"
              aria-checked={picked === index}
              onClick={() => setAnswers((prev) => ({ ...prev, [question.id]: index }))}
              className={`rounded-xl border px-4 py-3 text-left text-sm transition-colors ${picked === index ? 'border-cdc-primary bg-cdc-primary-soft font-semibold text-cdc-ink' : 'border-cdc-border bg-cdc-surface text-cdc-ink hover:border-cdc-primary'}`}
            >
              {option}
            </button>
          ))}
        </div>
        {error && <p role="alert" className="mt-4 rounded-lg bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}
        <div className="mt-6 flex items-center justify-between">
          <button type="button" disabled={step === 0} onClick={() => setStep((s) => s - 1)} className="inline-flex items-center gap-1 text-sm font-medium text-cdc-muted hover:text-cdc-ink disabled:opacity-40">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />{t('back')}
          </button>
          {last ? (
            <button type="button" disabled={busy || Object.keys(answers).length === 0} onClick={finish} className="inline-flex items-center gap-2 rounded-lg bg-cdc-primary px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60">
              {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{t('finish')}
            </button>
          ) : (
            <button type="button" disabled={picked === undefined} onClick={() => setStep((s) => s + 1)} className="inline-flex items-center gap-2 rounded-lg bg-cdc-primary px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60">
              {t('next')}<ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    );
  }

  if (!report) return null;
  return (
    <div>
      <section className="rounded-2xl border border-cdc-border bg-cdc-surface p-6">
        <p className="text-xs font-semibold uppercase tracking-wide text-cdc-muted">{report.trackTitle}</p>
        <h2 className="mt-2 text-2xl font-bold text-cdc-ink">{t(`level${report.level}`)}</h2>
        <p className="mt-1 text-sm text-cdc-muted">{t('scoreOf', { correct: report.correct, total: report.total, percent: report.percent })}</p>
      </section>

      <section className="mt-6" aria-label={t('skillsTitle')}>
        <h3 className="text-sm font-bold text-cdc-ink">{t('skillsTitle')}</h3>
        <ul className="mt-3 space-y-4">
          {report.skills.map((skill) => (
            <li key={skill.skill}>
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="font-medium text-cdc-ink">{skill.label}</span>
                <span className="text-xs font-semibold text-cdc-muted">{t(`status${skill.status === 'strong' ? 'Strong' : skill.status === 'improve' ? 'Improve' : 'Gap'}`)} · {skill.percent}%</span>
              </div>
              <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-cdc-primary-soft">
                <div className={`h-full rounded-full ${statusStyle[skill.status]}`} style={{ width: `${skill.percent}%` }} />
              </div>
              {skill.tip && <p className="mt-1.5 text-xs text-cdc-muted"><span className="font-semibold text-cdc-ink">{t('tipLabel')}</span> {skill.tip}</p>}
            </li>
          ))}
        </ul>
      </section>

      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-cdc-border bg-cdc-surface p-4">
          <h3 className="text-sm font-bold text-cdc-ink">{t('strengthsTitle')}</h3>
          <p className="mt-2 text-sm text-cdc-muted">{report.strengths.length ? report.strengths.join(', ') : t('noStrengths')}</p>
        </div>
        <div className="rounded-xl border border-cdc-border bg-cdc-surface p-4">
          <h3 className="text-sm font-bold text-cdc-ink">{t('gapsTitle')}</h3>
          <p className="mt-2 text-sm text-cdc-muted">{report.gaps.length ? report.gaps.join(', ') : t('noGaps')}</p>
        </div>
      </div>

      {report.recommendations.length > 0 && (
        <section className="mt-6" aria-label={t('recommendedTitle')}>
          <h3 className="text-sm font-bold text-cdc-ink">{t('recommendedTitle')}</h3>
          <ul className="mt-3 space-y-2">
            {report.recommendations.map((course) => (
              <li key={course.courseId} className="flex items-center justify-between gap-3 rounded-xl border border-cdc-border bg-cdc-surface px-4 py-3">
                <span className="blog-heading-safe text-sm font-semibold text-cdc-ink">{course.title}</span>
                <Link href={`/courses/${course.courseId}`} className="shrink-0 text-sm font-semibold text-cdc-primary-ink hover:underline">{t('viewCourse')}</Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mt-8 rounded-2xl border border-cdc-primary bg-cdc-primary-soft p-6 text-center">
        <button type="button" disabled={busy} onClick={onTrialClick} className="inline-flex items-center justify-center gap-2 rounded-lg bg-cdc-primary px-6 py-3 text-sm font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-60" data-testid="start-trial">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
          {t('ctaTrial')}
        </button>
        <p className="mt-3 text-xs text-cdc-muted">{t('ctaNote')}</p>
        {trialMessage && <p role="alert" className="mt-3 text-sm font-medium text-rose-700">{trialMessage}</p>}
      </section>

      <div className="mt-6 text-center">
        <button type="button" onClick={() => { setPhase('pick'); setReport(null); setSession(null); }} className="text-sm font-medium text-cdc-muted underline-offset-4 hover:text-cdc-ink hover:underline">{t('retake')}</button>
      </div>
    </div>
  );
}
