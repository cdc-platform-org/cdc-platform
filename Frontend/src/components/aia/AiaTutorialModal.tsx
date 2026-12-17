// "How to use AIA" dialog: the tutorial video and three short written steps (start, ask a question, get an answer), so the steps are
// there even before the video is published. The video is the screen recording published at /admin/tutorials (walkthrough key in
// utils/aiaTutorial.ts; site player with the KA/EN switch), else the NEXT_PUBLIC_AIA_TUTORIAL_VIDEO_URL link, else "being prepared". Opened
// from the button on the cover (AiaCover). It is a portal on <body>: the sticky top bar has its own stacking level and would
// otherwise sit on top of the backdrop. Esc, a click outside and the close button close it; focus moves in and returns to the button.
// Copy: public/locales/<lang>/aiaLanding.json (tutorial.*).
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'next-i18next';
import { ArrowRight, Hourglass, PlayCircle, X } from 'lucide-react';
import VideoEmbed from '../shared/VideoEmbed';
import InteractiveVideoPlayer from '../videoTutorials/InteractiveVideoPlayer';
import { useTutorialVideo } from '../videoTutorials/useTutorialVideo';
import { aiaTutorialItemKey } from '../../utils/aiaTutorial';

const STEPS = ['step1', 'step2', 'step3'] as const;

export default function AiaTutorialModal({ url, onClose }: { url: string | null; onClose: () => void }) {
  const { t } = useTranslation('aiaLanding');
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(true); // false when the dialog was left through "start", which moves focus to the goal field itself
  const recording = useTutorialVideo(aiaTutorialItemKey());

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const scrollbar = window.innerWidth - document.documentElement.clientWidth;
    const { overflow, paddingRight } = document.body.style;
    document.body.style.overflow = 'hidden';
    if (scrollbar > 0) document.body.style.paddingRight = `${scrollbar}px`; // no layout jump when the page scrollbar disappears
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { onClose(); return; }
      if (e.key !== 'Tab' || !dialogRef.current) return;
      // Keep Tab inside the dialog.
      const items = dialogRef.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), iframe, video');
      if (!items.length) return;
      const first = items[0];
      const lastItem = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); lastItem.focus(); }
      else if (!e.shiftKey && document.activeElement === lastItem) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      document.body.style.paddingRight = paddingRight;
      if (restoreFocus.current) opener?.focus({ preventScroll: true });
    };
  }, [onClose]);

  const start = () => {
    restoreFocus.current = false;
    onClose();
    // After the dialog has unmounted and the page can scroll again: the goal field of the hero is where the tutorial's first step happens.
    window.setTimeout(() => document.getElementById('aia-goal')?.focus(), 0);
  };

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/80 p-3 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="aia-tutorial-title" onClick={onClose} data-testid="aia-tutorial-modal">
      <div ref={dialogRef} className="max-h-full w-full max-w-3xl overflow-auto rounded-3xl bg-cdc-surface p-4 text-cdc-ink shadow-2xl sm:p-6" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 id="aia-tutorial-title" className="flex items-center gap-2 text-lg font-black"><PlayCircle className="h-5 w-5 text-violet-600 dark:text-violet-300" aria-hidden />{t('tutorial.title')}</h2>
          <button ref={closeRef} type="button" onClick={onClose} className="rounded-full p-2 text-cdc-muted hover:bg-cdc-bg hover:text-cdc-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500" aria-label={t('tutorial.close')}><X className="h-5 w-5" aria-hidden /></button>
        </div>
        {recording.video ? (
          <InteractiveVideoPlayer
            key={recording.video.mp4Url} src={recording.video.mp4Url} title={t('tutorial.title')} music={recording.video.music}
            languages={recording.video.availableLanguages} language={recording.video.language} startFraction={recording.startFraction}
            onLanguageChange={recording.switchLanguage}
          />
        ) : url ? (
          <VideoEmbed url={url} title={t('tutorial.title')} />
        ) : !recording.loaded ? (
          // Same frame while the published video is looked up, so "being prepared" never flashes before a video that exists.
          <div className="aspect-video w-full animate-pulse rounded-2xl bg-violet-50 dark:bg-violet-950/30" aria-hidden data-testid="aia-tutorial-loading" />
        ) : (
          <div className="flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-violet-300 bg-violet-50 px-6 text-center text-sm font-semibold text-violet-800 dark:border-violet-800 dark:bg-violet-950/30 dark:text-violet-200" data-testid="aia-tutorial-soon">
            <Hourglass className="h-7 w-7" aria-hidden />
            {t('tutorial.soon')}
          </div>
        )}
        <ol className="mt-5 grid gap-3 sm:grid-cols-3">
          {STEPS.map((key, i) => (
            <li key={key} className="flex gap-3 rounded-2xl border border-cdc-border p-3 text-sm">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-violet-600 text-xs font-black text-white">{i + 1}</span>
              <span className="leading-relaxed">{t(`tutorial.${key}`)}</span>
            </li>
          ))}
        </ol>
        {/* The goal field of the hero is the first step of the tutorial, so the dialog ends at it. */}
        <button type="button" onClick={start} data-testid="aia-tutorial-start" className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-violet-600 px-5 text-sm font-bold text-white hover:bg-violet-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 focus-visible:ring-offset-2">
          {t('tutorial.start')}<ArrowRight className="h-4 w-4" aria-hidden />
        </button>
      </div>
    </div>,
    document.body,
  );
}
