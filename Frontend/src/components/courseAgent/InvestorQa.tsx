/**
 * AI-led course: Investor Q&A simulation. Questions come in the practice language, one at a time;
 * after each answer the learner gets a score, feedback in the explanation language and a stronger answer.
 */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { Loader2 } from 'lucide-react';
import { INVESTOR_PERSONAS, InvestorPersona, QaSession, answerQa, getPitchProject, listQa, startQa } from '../../services/courseAgentService';
import { inputClass } from '../tools/courseMentor/CourseForm';

const errText = (err: unknown, fallback: string) => (err as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;

export default function InvestorQa({ courseId, locale }: { courseId: string; locale: string }) {
  const { t } = useTranslation('courseAgent');
  const [persona, setPersona] = useState<InvestorPersona>('FRIENDLY');
  const [session, setSession] = useState<QaSession | null>(null);
  const [answer, setAnswer] = useState('');
  const [hasProject, setHasProject] = useState(true);
  const [busy, setBusy] = useState<'start' | 'answer' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    getPitchProject(courseId).then((p) => setHasProject(!!p)).catch(() => undefined);
    // Resume an unfinished simulation, if any.
    listQa(courseId)
      .then(async (list) => {
        const open = list.find((s) => s.status === 'IN_PROGRESS');
        if (open) setSession(await startQa(courseId, { persona: open.persona, locale }));
      })
      .catch(() => undefined);
  }, [courseId, locale]);

  // A block body on purpose: newer browsers return a Promise from scrollIntoView, and an effect must not return one.
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, [session?.turns.length, session?.status]);

  const start = async () => {
    setBusy('start');
    setError(null);
    try {
      setSession(await startQa(courseId, { persona, locale }));
    } catch (err) {
      setError(errText(err, t('qa.error')));
    } finally {
      setBusy(null);
    }
  };

  const send = async () => {
    if (!session) return;
    setBusy('answer');
    setError(null);
    try {
      setSession(await answerQa(session.id, answer));
      setAnswer('');
    } catch (err) {
      setError(errText(err, t('qa.error')));
    } finally {
      setBusy(null);
    }
  };

  if (!session) {
    return (
      <div className="space-y-4">
        <p className="text-sm text-cdc-muted">{t('qa.intro')}</p>
        {!hasProject && <p className="text-sm font-semibold text-cdc-muted">{t('qa.needProfile')}</p>}
        {error && <p role="alert" className="text-sm font-semibold text-red-600">{error}</p>}
        <fieldset>
          <legend className="mb-2 text-sm font-bold">{t('qa.personaLabel')}</legend>
          <div className="grid gap-3 sm:grid-cols-3">
            {INVESTOR_PERSONAS.map((p) => (
              <label key={p} className={`cursor-pointer rounded-xl border p-3 text-sm ${persona === p ? 'border-cdc-primary bg-cdc-primary-soft/40' : 'border-cdc-border bg-cdc-surface'}`}>
                <input type="radio" name="persona" className="mr-2" checked={persona === p} onChange={() => setPersona(p)} />
                <span className="font-bold">{t(`qa.personas.${p}`)}</span>
                <span className="mt-1 block text-xs text-cdc-muted">{t(`qa.personaHints.${p}`)}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <button type="button" onClick={start} disabled={!hasProject || busy === 'start'} className="inline-flex items-center gap-2 rounded-xl bg-cdc-primary px-5 py-2.5 text-sm font-bold text-white border-none cursor-pointer disabled:opacity-60">
          {busy === 'start' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          {busy === 'start' ? t('qa.starting') : t('qa.start')}
        </button>
      </div>
    );
  }

  const open = session.status === 'IN_PROGRESS' ? session.turns[session.turns.length - 1] : null;
  const report = session.report;

  return (
    <div className="space-y-4">
      {error && <p role="alert" className="text-sm font-semibold text-red-600">{error}</p>}
      {session.turns.map((turn) => (
        <div key={turn.id} className="rounded-2xl border border-cdc-border bg-cdc-surface p-4 space-y-3">
          <p className="text-xs font-bold text-cdc-muted">{t('qa.question', { n: turn.position, max: session.maxTurns })}</p>
          <p className="font-semibold">{turn.question}</p>
          {turn.answer !== null && (
            <>
              <p className="whitespace-pre-wrap rounded-lg bg-white/60 dark:bg-white/5 p-3 text-sm">{turn.answer}</p>
              {turn.score !== null && <p className="text-sm font-bold">{t('qa.score', { score: Math.round(turn.score) })}</p>}
              {turn.feedback && (
                <div className="space-y-2 text-sm">
                  {turn.feedback.strengths.length > 0 && <div><h4 className="font-bold">{t('qa.strengths')}</h4><ul className="list-disc pl-5">{turn.feedback.strengths.map((s, i) => <li key={i}>{s}</li>)}</ul></div>}
                  {turn.feedback.weaknesses.length > 0 && <div><h4 className="font-bold">{t('qa.weaknesses')}</h4><ul className="list-disc pl-5">{turn.feedback.weaknesses.map((s, i) => <li key={i}>{s}</li>)}</ul></div>}
                  {turn.feedback.betterAnswer && <div><h4 className="font-bold">{t('qa.betterAnswer')}</h4><p className="whitespace-pre-wrap rounded-lg border border-cdc-primary/30 bg-cdc-primary-soft/40 p-3">{turn.feedback.betterAnswer}</p></div>}
                  {turn.feedback.languageNotes.length > 0 && <div><h4 className="font-bold">{t('qa.languageNotes')}</h4><ul className="list-disc pl-5">{turn.feedback.languageNotes.map((s, i) => <li key={i}>{s}</li>)}</ul></div>}
                </div>
              )}
            </>
          )}
        </div>
      ))}

      {open && open.answer === null && (
        <div className="space-y-2">
          <label className="block text-sm font-semibold">
            {t('qa.yourAnswer')}
            <textarea className={inputClass} rows={5} maxLength={3000} value={answer} onChange={(e) => setAnswer(e.target.value)} />
          </label>
          <button type="button" onClick={send} disabled={answer.trim().length < 2 || busy === 'answer'} className="inline-flex items-center gap-2 rounded-xl bg-cdc-primary px-5 py-2.5 text-sm font-bold text-white border-none cursor-pointer disabled:opacity-60">
            {busy === 'answer' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            {busy === 'answer' ? t('qa.thinking') : t('qa.send')}
          </button>
        </div>
      )}

      {session.status === 'COMPLETED' && report && (
        <section className="rounded-2xl border border-cdc-primary/30 bg-cdc-primary-soft/40 p-4 space-y-3 text-sm">
          <h3 className="text-lg font-extrabold">{t('qa.report')}{session.score !== null ? ` · ${Math.round(session.score)}/100` : ''}</h3>
          <p>{report.summary}</p>
          {report.strengths.length > 0 && <div><h4 className="font-bold">{t('qa.strengths')}</h4><ul className="list-disc pl-5">{report.strengths.map((s, i) => <li key={i}>{s}</li>)}</ul></div>}
          {report.weaknesses.length > 0 && <div><h4 className="font-bold">{t('qa.weaknesses')}</h4><ul className="list-disc pl-5">{report.weaknesses.map((s, i) => <li key={i}>{s}</li>)}</ul></div>}
          {report.phrasesToUse.length > 0 && <div><h4 className="font-bold">{t('qa.phrases')}</h4><ul className="list-disc pl-5">{report.phrasesToUse.map((s, i) => <li key={i}>{s}</li>)}</ul></div>}
          {report.nextSteps.length > 0 && <div><h4 className="font-bold">{t('qa.nextSteps')}</h4><ul className="list-disc pl-5">{report.nextSteps.map((s, i) => <li key={i}>{s}</li>)}</ul></div>}
          <button type="button" onClick={() => { setSession(null); setAnswer(''); }} className="rounded-xl bg-cdc-primary px-5 py-2.5 text-sm font-bold text-white border-none cursor-pointer">{t('qa.again')}</button>
        </section>
      )}
      <div ref={endRef} />
    </div>
  );
}
