// The overlay Aia shows over the video: a quiz question at a checkpoint (or in the end-of-lesson review round), then praise or the
// explanation of the right answer, and finally the completion summary. A guide video without questions is no lesson: when it ends there is
// only a "watch again" button, no Aia card and no "lesson complete". Pure view: the logic is checkpointFlow.ts, the owner is
// InteractiveVideoPlayer.tsx. Texts of the question and the feedback come with the checkpoint (already in the video language);
// the labels are i18n namespace videoTutorial.
import { useEffect, useRef } from 'react';
import { useTranslation } from 'next-i18next';
import { CheckCircle2, RotateCcw, Sparkles, XCircle } from 'lucide-react';
import type { FlowState, VideoCheckpoint } from './checkpointFlow';

interface Props {
  state: FlowState;
  list: VideoCheckpoint[];
  onAnswer: (option: number) => void;
  onContinue: () => void;
  onRestart: () => void;
}

/** A correct answer in the normal pass resumes by itself after this long (the button works earlier). */
const AUTO_RESUME_MS = 3200;

export default function AiaCheckpointModal({ state, list, onAnswer, onContinue, onRestart }: Props) {
  const { t } = useTranslation('videoTutorial');
  const continueRef = useRef<HTMLButtonElement>(null);
  const { phase } = state;
  const cp = state.active !== null ? list[state.active] : null;
  const review = phase === 'reviewAsking' || phase === 'reviewFeedback';
  const feedback = phase === 'feedback' || phase === 'reviewFeedback';

  useEffect(() => {
    if (phase !== 'feedback' || !state.correct) return;
    const timer = setTimeout(onContinue, AUTO_RESUME_MS);
    return () => clearTimeout(timer);
  }, [phase, state.correct, state.active, onContinue]);

  // Keyboard users land on the button that moves on once they have answered.
  useEffect(() => { if (feedback || phase === 'summary') continueRef.current?.focus(); }, [feedback, phase]);

  if (phase === 'playing') return null;

  const watchAgain = (
    <button ref={continueRef} type="button" onClick={onRestart} className="inline-flex items-center gap-2 self-start rounded-lg bg-white px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-100">
      <RotateCcw className="h-4 w-4" /> {t('watchAgain')}
    </button>
  );
  if (list.length === 0) return <div className="absolute inset-0 z-20 flex items-center justify-center bg-slate-950/60"><div>{watchAgain}</div></div>;

  const header = (
    <div className="flex items-center gap-3">
      <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-violet-500 to-cyan-400 text-white shadow-lg"><Sparkles className="h-5 w-5" /></span>
      <div className="min-w-0">
        <p className="text-sm font-semibold text-white">{t('aiaName')}</p>
        <p className="truncate text-xs text-cyan-200">
          {phase === 'summary' ? t('summaryTitle') : review ? `${t('reviewTitle')} · ${t('reviewRound', { round: state.reviewRound })}` : t('checkTitle')}
        </p>
      </div>
      {cp && (
        <span className="ml-auto shrink-0 rounded-full bg-white/10 px-2.5 py-1 text-[11px] text-slate-200">
          {review
            ? t('reviewProgress', { current: state.reviewPos + 1, total: state.reviewList.length })
            : t('questionOf', { current: (state.active ?? 0) + 1, total: list.length })}
        </span>
      )}
    </div>
  );

  let body: JSX.Element;
  if (phase === 'summary') {
    const perfect = state.missed.length === 0;
    body = (
      <>
        <p className="text-lg font-semibold text-white">{perfect ? t('summaryPerfect') : t('summaryMastered')}</p>
        <ul className="space-y-1 text-sm text-slate-200">
          <li>{t('summaryFirstTry', { correct: state.firstTryCorrect, total: list.length })}</li>
          {!perfect && <li>{t('summaryReviewed', { count: state.missed.length })}</li>}
        </ul>
        {watchAgain}
      </>
    );
  } else if (cp) {
    body = (
      <>
        {phase === 'reviewAsking' && state.reviewPos === 0 && <p className="text-xs text-cyan-200">{t('reviewIntro')}</p>}
        <p id="aia-question" className="text-base font-semibold leading-snug text-white sm:text-lg">{cp.question}</p>
        <div role="group" aria-labelledby="aia-question" className="grid gap-2">
          {cp.options.map((option, i) => {
            const isRight = i === cp.correctIndex;
            const isPicked = state.selected === i;
            const tone = !feedback
              ? 'border-white/20 bg-white/5 hover:bg-white/15'
              : isRight ? 'border-emerald-400 bg-emerald-500/20' : isPicked ? 'border-rose-400 bg-rose-500/20' : 'border-white/10 bg-white/5 opacity-60';
            return (
              <button key={i} type="button" disabled={feedback} onClick={() => onAnswer(i)} aria-pressed={isPicked}
                className={`flex items-start gap-3 rounded-xl border px-3.5 py-2.5 text-left text-sm text-white transition-colors ${tone}`}>
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-white/40 text-[11px]">{String.fromCharCode(65 + i)}</span>
                <span className="flex-1">{option}</span>
                {feedback && isRight && <CheckCircle2 aria-hidden className="h-5 w-5 shrink-0 text-emerald-300" />}
                {feedback && isPicked && !isRight && <XCircle aria-hidden className="h-5 w-5 shrink-0 text-rose-300" />}
              </button>
            );
          })}
        </div>
        {feedback && (
          <div role="status" aria-live="polite" className={`rounded-xl border px-3.5 py-3 text-sm ${state.correct ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-50' : 'border-rose-400/50 bg-rose-500/15 text-rose-50'}`}>
            <p className="font-semibold">{state.correct ? t('correct') : t('incorrect')}</p>
            {state.correct
              ? <p className="mt-1">{cp.praiseText}</p>
              : <><p className="mt-1">{t('correctAnswerIs', { answer: cp.options[cp.correctIndex] })}</p><p className="mt-1 opacity-90">{cp.explanationText}</p></>}
          </div>
        )}
        {feedback && (
          <button ref={continueRef} type="button" onClick={onContinue} className="self-end rounded-lg bg-white px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-100">
            {t('continue')}
          </button>
        )}
      </>
    );
  } else {
    return null;
  }

  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center overflow-y-auto bg-slate-950/80 p-3 backdrop-blur-sm sm:p-6" role="dialog" aria-modal="true" aria-label={t('aiaName')}>
      <div className="flex max-h-full w-full max-w-xl flex-col gap-3 overflow-y-auto rounded-2xl border border-white/15 bg-slate-900/95 p-4 shadow-2xl sm:p-5">
        {header}
        {body}
      </div>
    </div>
  );
}
