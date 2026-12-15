/**
 * Free skill diagnostic (/skill-test) - the whole public flow on one page, built around the visitor's OWN goal instead of fixed tracks:
 *   goal (typed here, or carried from the Aia landing / ?goal=) -> 5-8 AI-written questions for exactly that goal -> report (strong / improve / gap
 *   per skill area) -> the main button builds the personal Lego syllabus from the gaps, the 7-day free trial stays as a secondary button.
 * A goal this browser carried over itself (typed on the Aia landing, kept in sessionStorage) starts the questions by itself (the server caches a
 * repeated goal, so a reload costs nothing). A goal that arrives in the LINK (?goal=) is only filled in: the visitor presses Start, so a crafted link
 * cannot spend anyone's daily budget or put a stranger's text into the questions unseen. A visit without a goal shows only the goal field.
 * "I'm starting from zero" skips everything and goes straight to the syllabus builder.
 * Parts: GoalStep / GoalQuestions / GoalReport (screens), useSyllabusLauncher (the way out to the builder), handoffNote (what the builder learns
 * from the report), goalErrors (messages). Texts: namespace `skillTest` (9 languages). The API is public (src/services/skillDiagnosticService.ts);
 * only the trial button needs an account: a visitor registers first and the page re-opens with ?trial=1 to start it by itself.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import { useAuth } from '../../context/AuthContext';
import { useAuthModal } from '../../context/AuthModalContext';
import { GoalDiagnosticReport, GoalDiagnosticStart, activateLearningTrial, startGoalDiagnostic, submitGoalDiagnostic } from '../../services/skillDiagnosticService';
import { readAiaGoal, saveAiaGoal } from '../../utils/aiaGoal';
import GoalQuestions from './GoalQuestions';
import GoalReport from './GoalReport';
import GoalStep from './GoalStep';
import { buildDiagnosticHandoff } from './handoffNote';
import { goalErrorKey } from './goalErrors';
import { useSyllabusLauncher } from './useSyllabusLauncher';

type Phase = 'goal' | 'questions' | 'result';

export default function SkillTestFlow() {
  const { t } = useTranslation('skillTest');
  const router = useRouter();
  const lang = router.locale === 'ka' ? 'ka' : 'en'; // every other site language reads the English questions
  const { user } = useAuth();
  const { openAuthModal } = useAuthModal();
  const launchSyllabus = useSyllabusLauncher();

  const [phase, setPhase] = useState<Phase>('goal');
  const [goal, setGoal] = useState('');
  const [session, setSession] = useState<GoalDiagnosticStart | null>(null);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [report, setReport] = useState<GoalDiagnosticReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [trialBusy, setTrialBusy] = useState(false);
  const [trialMessage, setTrialMessage] = useState<string | null>(null);
  const arrived = useRef(false);

  const begin = useCallback(
    async (text: string) => {
      const clean = text.trim().slice(0, 300);
      if (clean.length < 3) return;
      saveAiaGoal(clean); // the skip link and a reload both need the goal
      setBusy(true);
      setError(null);
      try {
        setSession(await startGoalDiagnostic(clean, lang));
        setAnswers({});
        setReport(null);
        setPhase('questions');
      } catch (err) {
        setError(t(goalErrorKey(err)));
        setPhase('goal');
      } finally {
        setBusy(false);
      }
    },
    [lang, t]
  );

  // Arrival, once: the goal comes from ?goal= (filled in, never auto-started) or from the Aia landing (sessionStorage, starts by itself).
  // A returning-from-registration visit (?trial=1) only starts the trial.
  useEffect(() => {
    if (!router.isReady || arrived.current) return;
    arrived.current = true;
    const fromQuery = typeof router.query.goal === 'string' ? router.query.goal.trim().slice(0, 300) : '';
    const initial = fromQuery || readAiaGoal();
    if (!initial) return;
    setGoal(initial);
    if (!fromQuery && router.query.trial !== '1') void begin(initial);
  }, [router.isReady, router.query.goal, router.query.trial, begin]);

  const finish = async () => {
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      setReport(await submitGoalDiagnostic(session.token, answers));
      setPhase('result');
    } catch (err) {
      setError(t(goalErrorKey(err)));
    } finally {
      setBusy(false);
    }
  };

  const startTrial = useCallback(
    async (courseId: string | null) => {
      setTrialBusy(true);
      setTrialMessage(null);
      try {
        await activateLearningTrial({ courseId, source: 'diagnostic' });
        await router.push(courseId ? `/courses/${courseId}/learn` : '/dashboard');
      } catch (err) {
        const code = (err as { response?: { data?: { code?: string } } }).response?.data?.code;
        if (code === 'ALREADY_ENROLLED' && courseId) await router.push(`/courses/${courseId}/learn`);
        else if (code === 'TRIAL_ALREADY_USED') setTrialMessage(t('trialUsed'));
        else if (code === 'TRIAL_EMAIL_UNVERIFIED') setTrialMessage(t('trialEmailUnverified'));
        else if (code === 'TRIAL_NETWORK_LIMIT') setTrialMessage(t('trialNetworkLimit'));
        else setTrialMessage(t('errorSubmit'));
      } finally {
        setTrialBusy(false);
      }
    },
    [router, t]
  );

  const onTrialClick = () => {
    if (user) return void startTrial(null);
    // The registration wizard can leave this page, so the way back carries what is needed to start the trial by itself.
    openAuthModal({ mode: 'register', message: t('goal.authMessage'), onSuccess: () => void startTrial(null), redirectPath: '/skill-test?trial=1' });
  };

  // Returning from registration: ?trial=1 starts the trial, once. (?course= is still honoured for links made before the goal flow existed.)
  useEffect(() => {
    if (!router.isReady || !user || router.query.trial !== '1') return;
    const course = typeof router.query.course === 'string' ? router.query.course : null;
    void router.replace('/skill-test', undefined, { shallow: true });
    void startTrial(course);
  }, [router.isReady, router.query.trial, router.query.course, user, router, startTrial]);

  const toGoalStep = () => {
    setPhase('goal');
    setReport(null);
    setSession(null);
    setError(null);
    setTrialMessage(null);
  };

  if (phase === 'questions' && session) {
    return <GoalQuestions session={session} answers={answers} onAnswer={(id, index) => setAnswers((prev) => ({ ...prev, [id]: index }))} onFinish={finish} onSkip={() => launchSyllabus(goal, null)} busy={busy} error={error} />;
  }

  if (phase === 'result' && report) {
    return (
      <GoalReport
        report={report}
        busy={trialBusy}
        trialMessage={trialMessage}
        onBuild={() => launchSyllabus(goal || report.goal, buildDiagnosticHandoff(t, report))}
        onTrial={onTrialClick}
        onRetake={toGoalStep}
        onChangeGoal={() => {
          setGoal('');
          saveAiaGoal('');
          toGoalStep();
        }}
      />
    );
  }

  return (
    <>
      {/* Returning from registration lands here (?trial=1): a refused trial (unverified e-mail, already used, ...) must be explained on this screen too. */}
      {trialMessage && <p role="alert" className="mb-4 rounded-lg bg-rose-50 px-4 py-3 text-sm text-rose-700">{trialMessage}</p>}
      <GoalStep goal={goal} onGoalChange={setGoal} onStart={() => void begin(goal)} onSkip={() => launchSyllabus(goal, null)} onPickProfession={(picked) => { setGoal(picked); void begin(picked); }} busy={busy} error={error} englishNote={router.locale !== 'ka' && router.locale !== 'en'} />
    </>
  );
}
