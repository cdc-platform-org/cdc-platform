/**
 * "გაიმეორე სუსტი თემები" — the block in front of the group final exam on the course page. Reads the readiness gate
 * (Backend drillService.getDrillReadiness: no AI, cheap): the topics still WEAK / PRACTICING with a "start the drill"
 * button that opens DrillPanel.tsx inline, and once none is left, the final exam card linking to the exam page
 * (pages/dashboard/tools/course-mentor/learn/[courseId]/exam.tsx). Hidden entirely while the drill is switched off
 * (MENTOR_DRILL_ENABLED → 404 DRILL_DISABLED) or the learner has no seat (ReinforcementPanel already says so).
 */
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useTranslation } from 'next-i18next';
import { Dumbbell, GraduationCap, ShieldCheck, Play } from 'lucide-react';
import { ExamGate, getDrillReadiness } from '../../../../../services/courseMentorDrillService';
import { MentorInline } from '../../MentorMarkdown';
import { STATUS_TONE } from '../reinforcement/masteryLib';
import DrillPanel from './DrillPanel';
import { isDrillDisabled } from './drillLib';

const PENDING_SHOWN = 8;

export default function WeakTopicsGate({ courseId, canPractice }: { courseId: string; canPractice: boolean }) {
  const { t } = useTranslation('courseMentor');
  const [gate, setGate] = useState<ExamGate | null>(null);
  const [disabled, setDisabled] = useState(false);
  const [drilling, setDrilling] = useState(false);

  const load = useCallback(() => {
    getDrillReadiness(courseId)
      .then(setGate)
      // Switched off → hide; any other refusal (no seat, not serving) is shown by the page's other blocks.
      .catch((err) => { if (isDrillDisabled(err)) setDisabled(true); });
  }, [courseId]);
  useEffect(() => { if (canPractice) load(); }, [canPractice, load]);
  const hide = useCallback(() => setDisabled(true), []);

  if (!canPractice || disabled || !gate) return null;
  // Nothing answered yet: the drill has nothing to repeat and the exam card waits for the lessons.
  if (gate.total === 0) return null;

  const examHref = `/dashboard/tools/course-mentor/learn/${encodeURIComponent(courseId)}/exam`;

  return (
    <section className="rounded-2xl border border-cdc-border bg-cdc-surface p-4 md:p-5 mb-4 space-y-4" aria-labelledby="weak-gate-title">
      <div>
        <h3 id="weak-gate-title" className="inline-flex items-center gap-2 font-extrabold text-cdc-ink"><Dumbbell className="w-5 h-5 text-violet-600" aria-hidden />{t('learn.gate.title')}</h3>
        <p className="text-sm text-cdc-muted mt-1">{gate.open ? t('learn.gate.allDone') : t('learn.gate.subtitle', { mastered: gate.mastered, total: gate.total })}</p>
      </div>

      {!gate.open && (
        <>
          <ul className="flex flex-wrap gap-2">
            {gate.pending.slice(0, PENDING_SHOWN).map((topic) => (
              <li key={topic.topic} className="inline-flex items-center gap-2 rounded-xl border border-cdc-border px-3 py-1.5 text-sm">
                <span className="font-bold text-cdc-ink"><MentorInline text={topic.topic} /></span>
                <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${STATUS_TONE[topic.status]}`}>{t(`learn.weakStatus.${topic.status}`)}</span>
              </li>
            ))}
            {gate.pending.length > PENDING_SHOWN && <li className="text-sm text-cdc-muted self-center">{t('learn.gate.more', { n: gate.pending.length - PENDING_SHOWN })}</li>}
          </ul>
          {drilling ? (
            <DrillPanel courseId={courseId} onProgress={load} onDisabled={hide} />
          ) : (
            <button type="button" onClick={() => setDrilling(true)}
              className="inline-flex items-center gap-2 rounded-xl bg-cdc-primary px-4 py-2 text-sm font-bold text-white border-none cursor-pointer">
              <Play className="w-4 h-4" aria-hidden />{t('learn.gate.start')}
            </button>
          )}
          <p className="inline-flex items-center gap-2 text-xs text-cdc-muted"><GraduationCap className="w-4 h-4" aria-hidden />{t('learn.gate.examLocked')}</p>
        </>
      )}

      {gate.open && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/60 dark:bg-emerald-500/5 p-3 md:p-4 space-y-2">
          <p className="inline-flex items-center gap-2 font-bold text-cdc-ink"><GraduationCap className="w-5 h-5 text-emerald-600" aria-hidden />{t('learn.gate.examTitle')}</p>
          <p className="inline-flex items-center gap-2 text-sm text-cdc-muted"><ShieldCheck className="w-4 h-4" aria-hidden />{t('learn.gate.examGuard')}</p>
          <div>
            <Link href={examHref} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white no-underline">
              {t('learn.gate.examOpen')}
            </Link>
          </div>
        </div>
      )}
    </section>
  );
}
