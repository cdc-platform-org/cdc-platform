/**
 * Course-player dock for the Code Studio: a prominent "Open Code Workspace" toggle plus the studio itself inside the lesson
 * page, so the student codes next to the lesson without leaving it. Coding lessons open it automatically (`defaultOpen`);
 * "Maximize" makes it a full-screen panel (Escape closes it). Labels come from courseMentor:learn.code (9 languages).
 * The studio's own tabs and hand-in (onSubmitWork) are unchanged - see courses/CodeSqlStudio.tsx.
 * At the practical moment (`nudge` counts up when the learner finishes the lesson video) the dock opens, scrolls into view and asks the
 * learner to start practising; the Aia tour then points at the editor. Stuck learners get hints from PracticeCoach.tsx (no AI call).
 */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { Code2, Maximize2, Minimize2 } from 'lucide-react';
import CodeSqlStudio from '../CodeSqlStudio';
import PracticeCoach from './PracticeCoach';
import { codeStudioStrings } from './strings';

interface Props {
  lang: string;
  lessonKey: string;
  defaultOpen: boolean;
  onSubmitWork?: (file: File) => Promise<void>;
  /** The lesson's practice task text (shown on the tour's first card and cut into hint steps). */
  taskText?: string | null;
  /** Goes up by one when the learner has finished the lesson video: time to practise. */
  nudge?: number;
}

export default function CodeWorkspaceDock({ lang, lessonKey, defaultOpen, onSubmitWork, taskText, nudge = 0 }: Props) {
  const { t } = useTranslation('courseMentor');
  const [open, setOpen] = useState(defaultOpen);
  const [max, setMax] = useState(false);
  const [tour, setTour] = useState(0); // goes up to start the Aia tour (remounts the studio with tour on)
  const [nudged, setNudged] = useState(false);
  const rootRef = useRef<HTMLElement>(null);
  const strings = codeStudioStrings(lang);

  // Each lesson decides again: a coding lesson opens the workspace, a theory lesson leaves it folded.
  useEffect(() => { setOpen(defaultOpen); setMax(false); setNudged(false); setTour(0); }, [lessonKey, defaultOpen]);
  // The lesson video ended: show the dock and ask the learner to start. Not before the first nudge of this lesson.
  useEffect(() => {
    if (nudge <= 0) return;
    setOpen(true);
    setNudged(true);
    rootRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [nudge]);
  useEffect(() => {
    if (!max) return undefined;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMax(false); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [max]);

  return (
    <section ref={rootRef} className="mt-4" aria-label={t('learn.code.title')}>
      {nudged && (
        <div role="status" className="mb-3 flex flex-wrap items-center gap-3 rounded-xl border border-cdc-primary/40 bg-cdc-primary/10 p-3" data-testid="practice-nudge">
          <div className="flex-1 min-w-[220px]">
            <p className="text-sm font-extrabold text-cdc-ink">{strings.practice.nudgeTitle}</p>
            <p className="text-xs text-cdc-muted">{strings.practice.nudgeBody}</p>
          </div>
          <button type="button" onClick={() => { setNudged(false); setTour((n) => n + 1); }}
            className="rounded-xl border-none bg-cdc-primary px-4 py-2 text-sm font-bold text-white cursor-pointer">{strings.practice.nudgeStart}</button>
        </div>
      )}
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
        className="inline-flex items-center gap-2 rounded-xl border-none bg-cdc-primary px-4 py-2.5 text-sm font-bold text-white cursor-pointer">
        <Code2 className="w-4 h-4" aria-hidden />{open ? t('learn.code.close') : t('learn.code.open')}
      </button>
      {open && (
        <div className={max ? 'fixed inset-0 z-[80] overflow-y-auto bg-slate-950 p-2 sm:p-4' : 'mt-3 rounded-xl border border-slate-800 overflow-hidden'}>
          <div className="flex justify-end bg-[#0a0d12] px-2 py-1">
            <button type="button" onClick={() => setMax((v) => !v)} aria-pressed={max}
              className="inline-flex items-center gap-1 rounded-lg border-none bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-300 cursor-pointer">
              {max ? <Minimize2 className="h-3.5 w-3.5" aria-hidden /> : <Maximize2 className="h-3.5 w-3.5" aria-hidden />}
              {max ? t('learn.code.restore') : t('learn.code.maximize')}
            </button>
          </div>
          <PracticeCoach lang={lang} root={rootRef} taskText={taskText} active={open} />
          <CodeSqlStudio key={tour} lang={lang} onSubmitWork={onSubmitWork} taskText={taskText} tour={tour > 0} />
        </div>
      )}
    </section>
  );
}
