/**
 * "Lego Aia" - the guided tour of a lesson page: Aia's hand points at the lesson text, the key points, the practice task,
 * the Design Studio button (when the lesson has one), the quiz, the open questions, the mentor chat and "mark as done",
 * one card at a time. Every course Aia builds gets it, because it reads the page itself: targets are the elements marked
 * `data-lesson-tour="<step>"` in LessonView / PracticeBlock / OpenQuestionsBlock, and a step whose element is not on the
 * page (an older lesson without open questions, a read-only course) is simply skipped. Local texts, no AI call.
 * Drawing: components/common/coachmark/Coachmark.tsx (shared with the Design Studio tour).
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'next-i18next';
import Coachmark, { Box, CoachmarkNav, boxOf, sameBox } from '../common/coachmark/Coachmark';

const STEPS = ['explanation', 'keyPoints', 'practice', 'studio', 'quiz', 'open', 'mentor', 'done'] as const;
type StepId = (typeof STEPS)[number];

const SEEN_KEY = 'cdc.lessonTour.seen';

const target = (id: StepId) => (typeof document === 'undefined' ? null : document.querySelector<HTMLElement>(`[data-lesson-tour="${id}"]`));

/** True the first time a learner opens a lesson on this device (the tour then starts by itself once). */
export function lessonTourNotSeen(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) !== '1';
  } catch {
    return false;
  }
}

function markSeen() {
  try {
    localStorage.setItem(SEEN_KEY, '1');
  } catch {
    /* storage blocked: the tour may start again next time */
  }
}

export default function LessonTour({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation('personalCourses');
  // Only the steps whose element exists on this page, decided once after the page has rendered.
  const [steps, setSteps] = useState<StepId[]>([]);
  const [index, setIndex] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const step = steps[index];

  useEffect(() => {
    setSteps(STEPS.filter((id) => target(id)));
    markSeen();
  }, []);

  // Bring the element into view, then follow it (the page scrolls, the chat grows).
  useEffect(() => {
    if (!step) return undefined;
    target(step)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const measure = () => {
      const el = target(step);
      const next = el ? boxOf(el.getBoundingClientRect()) : null;
      setBox((old) => (sameBox(old, next) ? old : next));
    };
    measure();
    const timer = window.setInterval(measure, 200);
    window.addEventListener('resize', measure);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('resize', measure);
    };
  }, [step]);

  if (!step) return null;
  const last = index === steps.length - 1;

  return (
    <Coachmark box={box} label={t('lessonTour.guide')} stepLabel={t('lessonTour.stepOf', { n: index + 1, total: steps.length })} closeLabel={t('lessonTour.close')} onClose={onClose}>
      <p className="text-sm font-semibold">{t(`lessonTour.${step}.title`)}</p>
      <p className="mt-1 text-[13px] leading-relaxed text-zinc-300">{t(`lessonTour.${step}.body`)}</p>
      <CoachmarkNav
        backLabel={t('lessonTour.back')}
        nextLabel={last ? t('lessonTour.finish') : t('lessonTour.next')}
        onBack={index > 0 ? () => setIndex(index - 1) : undefined}
        onNext={() => (last ? onClose() : setIndex(index + 1))}
      />
    </Coachmark>
  );
}
