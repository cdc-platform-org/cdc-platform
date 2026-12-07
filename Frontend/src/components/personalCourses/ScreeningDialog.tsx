/**
 * "Lego Aia" - the short screening Aia runs for a new learning goal (3-4 targeted questions instead of an exam):
 *   1. what to learn / the wanted result   2. starting experience   3. how urgent (+ optional deadline), how it ranks next to other courses
 *   4. Aia's priority advice - Focus now / Parallel / Saved idea - which the learner can accept or change, then "Build my course".
 * The questions are fixed copy (no AI call, no cost); the advice comes from the server's deterministic rules (POST /advice); the ONE AI
 * call happens at the end (POST /personal-courses builds the syllabus from the knowledge base, ~30 s). The server re-checks everything:
 * the priority offered here is only what the server said is allowed on the learner's plan.
 */
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import { Advice, CourseDetail, ExperienceLevel, Priority, Screening, Urgency, adviseGoal, createCourse, problemOf } from '../../services/personalCourseService';
import { CARD_CLASS } from '../dashboard/home/dashboardShared';
import { errorText } from './shared';
import { readAiaGoal, saveAiaGoal } from '../../utils/aiaGoal';
import { clearDiagnosticHandoff, readDiagnosticHandoff } from '../../utils/aiaDiagnosticHandoff';

const LANGUAGES = ['ka', 'en', 'de', 'es', 'fr', 'tr', 'uk', 'az', 'hy'];
const LEVELS: ExperienceLevel[] = ['NONE', 'BASIC', 'INTERMEDIATE', 'ADVANCED'];
const URGENCIES: Urgency[] = ['NOW', 'SOON', 'SOMEDAY'];
const TOTAL_STEPS = 4;
const FIELD = 'w-full rounded-xl border border-cdc-border bg-cdc-bg px-3 py-2 text-sm text-cdc-ink focus:outline-none focus:ring-2 focus:ring-cdc-primary';

interface Props {
  onClose: () => void;
  onCreated: (course: CourseDetail) => void;
}

export default function ScreeningDialog({ onClose, onCreated }: Props) {
  const { t } = useTranslation('personalCourses');
  const router = useRouter();
  const language = LANGUAGES.includes(router.locale ?? '') ? (router.locale as string) : 'ka';

  const [step, setStep] = useState(1);
  // The goal typed on the Aia landing (aia.cdc.org.ge), if any: prefilled once, the learner can change it.
  const [goal, setGoal] = useState(() => readAiaGoal());
  // After the free diagnostic (/skill-test) the level and the gap summary of THAT goal come along: prefilled in step 2, visible and editable,
  // and the syllabus prompt receives them as the learner's experience note, so the course is built from the gaps. Without one: as before.
  const [handoff] = useState(() => readDiagnosticHandoff(readAiaGoal()));
  const [level, setLevel] = useState<ExperienceLevel>(handoff?.level ?? 'BASIC');
  const [note, setNote] = useState(handoff?.note ?? '');
  const [urgency, setUrgency] = useState<Urgency>('SOON');
  const [deadline, setDeadline] = useState('');
  const [deadlineNote, setDeadlineNote] = useState('');
  const [advice, setAdvice] = useState<Advice | null>(null);
  const [chosen, setChosen] = useState<Priority>('FOCUS_NOW');
  const [loadingAdvice, setLoadingAdvice] = useState(false);
  const [building, setBuilding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEscapeToClose(!building, onClose);

  const screening = useCallback(
    (): Screening => ({ goal: goal.trim(), experienceLevel: level, experienceNote: note.trim() || undefined, urgency, deadlineAt: deadline || null, deadlineNote: deadlineNote.trim() || null, language }),
    [goal, level, note, urgency, deadline, deadlineNote, language]
  );

  const loadAdvice = useCallback(async () => {
    setLoadingAdvice(true);
    setError(null);
    try {
      const result = await adviseGoal(screening());
      setAdvice(result);
      setChosen(result.advice.recommended);
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setLoadingAdvice(false);
    }
  }, [screening, t]);

  useEffect(() => {
    if (step === 4 && !advice) void loadAdvice();
  }, [step, advice, loadAdvice]);

  const canNext = step === 1 ? goal.trim().length >= 3 : true;
  const swap = chosen === 'FOCUS_NOW' && !!advice?.currentFocus;
  const swapTarget = advice?.plan.tier === 'MONTHLY' ? t('priority.ACTIVE.label') : t('priority.BACKLOG.label');

  function goTo(next: number) {
    setError(null);
    // The hand-off was made for ONE goal. If the learner changed the goal in step 1 and has not touched the prefilled level / note, drop them: they
    // describe another goal and must not shape this syllabus.
    if (next === 2 && handoff && goal.trim() !== handoff.goal.trim() && level === handoff.level && note === handoff.note) {
      setLevel('BASIC');
      setNote('');
    }
    if (next < 4) setAdvice(null); // the advice depends on the answers: ask again when the learner comes back to step 4
    setStep(next);
  }

  async function build() {
    setBuilding(true);
    setError(null);
    try {
      const created = await createCourse({ ...screening(), priority: chosen, swap });
      saveAiaGoal(''); // the goal typed on the Aia landing page is used up: the next "new goal" dialog starts empty
      clearDiagnosticHandoff();
      onCreated(created);
    } catch (err) {
      if (problemOf(err).code === 'FOCUS_OCCUPIED') {
        // Another window took the focus place meanwhile: show the real situation and let the learner choose again.
        setError(t('occupied.title'));
        setAdvice(null);
        void loadAdvice();
      } else {
        setError(errorText(t, err));
      }
      setBuilding(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="presentation" onClick={building ? undefined : onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="screening-title" className={`${CARD_CLASS} max-h-[92vh] w-full max-w-xl overflow-y-auto p-5`} onClick={(e) => e.stopPropagation()}>
        <h2 id="screening-title" className="text-lg font-extrabold text-cdc-ink">{t('screening.title')}</h2>

        {building ? (
          <div className="py-10 text-center" role="status" aria-live="polite">
            <div className="mx-auto mb-4 h-10 w-10 animate-spin rounded-full border-4 border-cdc-primary-soft border-t-cdc-primary" aria-hidden="true" />
            <p className="font-bold text-cdc-ink">{t('screening.building')}</p>
            <p className="mt-1 text-sm text-cdc-muted">{t('screening.buildingHint')}</p>
          </div>
        ) : (
          <>
            <p className="mt-1 text-sm text-cdc-muted">{step === 1 ? t('screening.intro') : t('screening.step', { n: step, total: TOTAL_STEPS })}</p>
            {step === 1 && <p className="mt-0.5 text-xs text-cdc-muted">{t('screening.step', { n: 1, total: TOTAL_STEPS })}</p>}

            <div className="mt-4 space-y-4">
              {step === 1 && (
                <div>
                  <label htmlFor="pc-goal" className="block text-sm font-bold text-cdc-ink">{t('screening.q1.title')}</label>
                  <p className="mb-2 text-xs text-cdc-muted">{t('screening.q1.hint')}</p>
                  <textarea id="pc-goal" value={goal} onChange={(e) => setGoal(e.target.value)} maxLength={300} rows={3} placeholder={t('screening.q1.placeholder')} className={FIELD} />
                </div>
              )}

              {step === 2 && (
                <fieldset>
                  <legend className="text-sm font-bold text-cdc-ink">{t('screening.q2.title')}</legend>
                  <div className="mt-2 space-y-2">
                    {LEVELS.map((l) => (
                      <label key={l} className="flex cursor-pointer items-center gap-2 text-sm text-cdc-ink">
                        <input type="radio" name="pc-level" checked={level === l} onChange={() => setLevel(l)} />
                        {t(`screening.q2.levels.${l}`)}
                      </label>
                    ))}
                  </div>
                  <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} placeholder={t('screening.q2.notePlaceholder')} aria-label={t('screening.q2.notePlaceholder')} className={`${FIELD} mt-3`} />
                </fieldset>
              )}

              {step === 3 && (
                <>
                  <fieldset>
                    <legend className="text-sm font-bold text-cdc-ink">{t('screening.q3.title')}</legend>
                    <div className="mt-2 space-y-2">
                      {URGENCIES.map((u) => (
                        <label key={u} className="flex cursor-pointer items-center gap-2 text-sm text-cdc-ink">
                          <input type="radio" name="pc-urgency" checked={urgency === u} onChange={() => setUrgency(u)} />
                          {t(`screening.q3.urgency.${u}`)}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="pc-deadline" className="block text-xs font-bold text-cdc-muted">{t('screening.q3.deadline')}</label>
                      <input id="pc-deadline" type="date" value={deadline} min={new Date().toISOString().slice(0, 10)} onChange={(e) => setDeadline(e.target.value)} className={FIELD} />
                    </div>
                    <div>
                      <label htmlFor="pc-deadline-note" className="block text-xs font-bold text-cdc-muted">{t('screening.q3.deadlineNote')}</label>
                      <input id="pc-deadline-note" type="text" value={deadlineNote} maxLength={120} onChange={(e) => setDeadlineNote(e.target.value)} placeholder={t('screening.q3.deadlineNotePlaceholder')} className={FIELD} />
                    </div>
                  </div>
                </>
              )}

              {step === 4 && (
                <div>
                  <h3 className="text-sm font-bold text-cdc-ink">{t('screening.q4.title')}</h3>
                  {loadingAdvice || !advice ? (
                    <p className="mt-2 text-sm text-cdc-muted">{t('loading')}</p>
                  ) : (
                    <>
                      <p className="mt-2 rounded-xl bg-cdc-primary-soft p-3 text-sm text-cdc-primary-ink">
                        <span className="font-bold">{t('screening.q4.recommended')}: {t(`priority.${advice.advice.recommended}.label`)}.</span> {t(`screening.q4.reasons.${advice.advice.reason}`)}
                      </p>
                      {advice.advice.allowed.length === 0 ? (
                        <p role="alert" className="mt-3 text-sm text-red-600">{advice.advice.reason === 'NO_PLAN' ? t('errors.PLAN_REQUIRED') : t('screening.q4.noRoom')}</p>
                      ) : (
                        <fieldset className="mt-3">
                          <legend className="text-xs font-bold text-cdc-muted">{t('screening.q4.choose')}</legend>
                          <div className="mt-2 space-y-2">
                            {advice.advice.allowed.map((p) => (
                              <label key={p} className={`flex cursor-pointer items-start gap-2 rounded-xl border p-3 text-sm ${chosen === p ? 'border-cdc-primary bg-cdc-primary-soft' : 'border-cdc-border'}`}>
                                <input type="radio" name="pc-priority" className="mt-1" checked={chosen === p} onChange={() => setChosen(p)} />
                                <span>
                                  <span className="font-bold text-cdc-ink">{t(`priority.${p}.badge`)}</span>
                                  <span className="block text-xs text-cdc-muted">{t(`priority.${p}.hint`)}</span>
                                </span>
                              </label>
                            ))}
                          </div>
                          {swap && advice.currentFocus && <p className="mt-2 text-xs text-cdc-muted">{t('screening.q4.swapNote', { title: advice.currentFocus.title, target: swapTarget })}</p>}
                        </fieldset>
                      )}
                    </>
                  )}
                </div>
              )}

              {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
            </div>

            <div className="mt-5 flex items-center justify-between gap-2">
              <button type="button" onClick={step === 1 ? onClose : () => goTo(step - 1)} className="vip-btn-secondary cursor-pointer">
                {step === 1 ? t('cancel') : t('screening.back')}
              </button>
              {step < TOTAL_STEPS ? (
                <button type="button" onClick={() => goTo(step + 1)} disabled={!canNext} className="vip-btn-primary cursor-pointer disabled:opacity-60">
                  {t('screening.next')}
                </button>
              ) : (
                <button type="button" onClick={build} disabled={loadingAdvice || !advice || advice.advice.allowed.length === 0} className="vip-btn-primary cursor-pointer disabled:opacity-60">
                  {t('screening.build')}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
