/**
 * Aia guided tour of the Code Studio: the animated hand and ring of the shared Coachmark (components/common/coachmark/Coachmark.tsx)
 * point at the tabs, the editor, the live result, the console, the local-save note and the hand-in button, one card at a time.
 * Targets are the elements marked `data-code-tour="<step>"` inside FrontendLab.tsx; a step whose element is missing (no hand-in
 * outside lessons) is skipped. The lesson's practice task (codeLesson.ts) is shown on the first card. Local texts, no AI call.
 */
import { RefObject, useEffect, useState } from 'react';
import Coachmark, { Box, CoachmarkNav, boxOf, sameBox } from '../../common/coachmark/Coachmark';
import { TourStepId, codeStudioStrings } from './strings';

const STEPS: TourStepId[] = ['intro', 'tabs', 'editor', 'preview', 'console', 'autosave', 'submit'];

interface Props {
  lang: string;
  root: RefObject<HTMLDivElement | null>;
  taskText?: string | null;
  withSubmit: boolean;
  onClose: () => void;
}

export default function CodeStudioTour({ lang, root, taskText, withSubmit, onClose }: Props) {
  const t = codeStudioStrings(lang);
  const steps = STEPS.filter((s) => s !== 'submit' || withSubmit);
  const [index, setIndex] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const [area, setArea] = useState<Box | null>(null);
  const step = steps[index];

  useEffect(() => {
    const target = () => (step === 'intro' ? null : root.current?.querySelector<HTMLElement>(`[data-code-tour="${step}"]`) ?? null);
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
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('resize', measure);
    };
  }, [step, root]);

  if (!step) return null;
  const last = index === steps.length - 1;
  const text = t.steps[step];

  return (
    <Coachmark box={box} area={area} label={t.guide} stepLabel={t.stepOf(index + 1, steps.length)} closeLabel={t.close} onClose={onClose}>
      <p className="text-sm font-semibold">{text.title}</p>
      <p className="mt-1 text-[13px] leading-relaxed text-zinc-300">{text.body}</p>
      {step === 'intro' && taskText && (
        <div className="mt-3 rounded-lg bg-white/5 p-2.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-violet-300">{t.task}</p>
          <p className="mt-1 max-h-32 overflow-y-auto whitespace-pre-wrap break-words text-[12px] text-zinc-200">{taskText}</p>
        </div>
      )}
      <CoachmarkNav
        backLabel={t.back}
        nextLabel={last ? t.finish : t.next}
        onBack={index > 0 ? () => setIndex(index - 1) : undefined}
        onNext={() => (last ? onClose() : setIndex(index + 1))}
      />
    </Coachmark>
  );
}
