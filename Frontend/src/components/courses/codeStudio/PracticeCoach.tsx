/**
 * The practice coach of the lesson page's Code Workspace dock. When the learner is stuck (presses the hint button, or has not typed
 * for IDLE_SECONDS) the animated hand and ring of the shared Coachmark point at the editor with the next step of the practice task,
 * then at the live result, then at the console (hint ladder: practiceHints.ts). Targets are the `data-code-tour` elements of
 * FrontendLab.tsx inside `root`. Local texts and no AI call, so a hint costs nothing; the full tour (CodeStudioTour.tsx) stays as is.
 */
import { RefObject, useEffect, useState } from 'react';
import { Lightbulb } from 'lucide-react';
import Coachmark, { Box, CoachmarkNav, boxOf, sameBox } from '../../common/coachmark/Coachmark';
import { IDLE_SECONDS, hintAt, taskSteps } from './practiceHints';
import { codeStudioStrings } from './strings';

interface Props {
  lang: string;
  root: RefObject<HTMLElement | null>;
  taskText?: string | null;
  /** Only a visible workspace is watched for idleness. */
  active: boolean;
}

export default function PracticeCoach({ lang, root, taskText, active }: Props) {
  const t = codeStudioStrings(lang);
  const steps = taskSteps(taskText);
  const [level, setLevel] = useState<number | null>(null); // null = no hint on screen
  const [idle, setIdle] = useState(false);
  const [box, setBox] = useState<Box | null>(null);
  const [area, setArea] = useState<Box | null>(null);
  const hint = level === null ? null : hintAt(steps, level);

  // Typing (or any input) in the workspace resets the idle timer; after IDLE_SECONDS of silence the hint button is offered.
  useEffect(() => {
    const el = root.current;
    if (!active || !el || level !== null) { setIdle(false); return undefined; }
    let timer = window.setTimeout(() => setIdle(true), IDLE_SECONDS * 1000);
    const reset = () => { setIdle(false); window.clearTimeout(timer); timer = window.setTimeout(() => setIdle(true), IDLE_SECONDS * 1000); };
    el.addEventListener('input', reset);
    el.addEventListener('keydown', reset);
    return () => { window.clearTimeout(timer); el.removeEventListener('input', reset); el.removeEventListener('keydown', reset); };
  }, [active, root, level]);

  useEffect(() => {
    if (!hint) return undefined;
    const target = () => root.current?.querySelector<HTMLElement>(`[data-code-tour="${hint.target}"]`) ?? null;
    target()?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const measure = () => {
      const el = target();
      const next = el ? boxOf(el.getBoundingClientRect()) : null;
      setBox((old) => (sameBox(old, next) ? old : next));
      const r = root.current?.getBoundingClientRect();
      const a = r ? boxOf(r) : null;
      setArea((old) => (sameBox(old, a) ? old : a));
    };
    measure();
    const timer = window.setInterval(measure, 200);
    window.addEventListener('resize', measure);
    return () => { window.clearInterval(timer); window.removeEventListener('resize', measure); };
  }, [hint?.kind, hint?.index, root]); // eslint-disable-line react-hooks/exhaustive-deps

  const close = () => { setLevel(null); setIdle(false); };
  const title = !hint ? '' : hint.kind === 'step' ? t.practice.stepOf(hint.index, hint.total + 2) : hint.kind === 'run' ? t.practice.runTitle : hint.kind === 'console' ? t.practice.consoleTitle : t.practice.doneTitle;
  const body = !hint ? '' : hint.kind === 'step' ? hint.step ?? '' : hint.kind === 'run' ? t.practice.runBody : hint.kind === 'console' ? t.practice.consoleBody : t.practice.doneBody;

  return (
    <div className="flex flex-wrap items-center gap-2 bg-[#0a0d12] px-3 py-2" data-testid="practice-coach">
      <button type="button" onClick={() => setLevel((l) => (l === null ? 0 : l + 1))}
        className={`inline-flex items-center gap-1.5 rounded-lg border-none px-3 py-1.5 text-xs font-bold cursor-pointer ${idle ? 'bg-amber-400 text-slate-900 animate-pulse' : 'bg-slate-800 text-slate-200'}`}>
        <Lightbulb className="h-3.5 w-3.5" aria-hidden />{t.practice.hint}
      </button>
      {idle && <span role="status" className="text-xs text-amber-200">{t.practice.idle}</span>}
      {hint && (
        <Coachmark box={box} area={area} label={t.guide} stepLabel={hint.kind === 'step' ? undefined : t.practice.stepOf(Math.min(hint.index, hint.total + 2), hint.total + 2)} closeLabel={t.close} onClose={close}>
          <p className="text-sm font-semibold">{title}</p>
          <p className="mt-1 text-[13px] leading-relaxed text-zinc-300">{body}</p>
          <CoachmarkNav
            backLabel={t.back}
            nextLabel={hint.kind === 'done' ? t.practice.again : t.next}
            onBack={level !== null && level > 0 ? () => setLevel(level - 1) : undefined}
            onNext={() => setLevel(hint.kind === 'done' ? 0 : (level ?? 0) + 1)}
          />
        </Coachmark>
      )}
    </div>
  );
}
