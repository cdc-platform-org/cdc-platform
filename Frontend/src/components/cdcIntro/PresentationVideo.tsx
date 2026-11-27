/**
 * Public presentation video: a click-to-play facade over a PRE-RECORDED file,
 * so an anonymous visitor costs 0 AI minutes (no Simli/LLM session). Before
 * the visitor presses play there is no <video> element at all, only the
 * lazy-loaded poster, so the page downloads no video bytes. Which file plays
 * is decided in ONE place: src/config/presentationVideo.ts. Without a
 * configured source it renders a tidy "coming soon" placeholder.
 * Copy lives in public/locales/<lang>/cdcIntro.json (video.*).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { Film, Play } from 'lucide-react';
import { PRESENTATION_VIDEO, playablePresentation, type PresentationVideoConfig } from '../../config/presentationVideo';

const FRAME = 'relative aspect-video w-full overflow-hidden rounded-2xl border border-cdc-border bg-cdc-primary-soft';

export default function PresentationVideo({ config = PRESENTATION_VIDEO }: { config?: PresentationVideoConfig }) {
  const { t } = useTranslation('cdcIntro');
  const media = useMemo(() => playablePresentation(config), [config]);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);

  // The play button disappears when the video mounts; hand keyboard focus to
  // the player so its controls are reachable without tabbing from the top.
  useEffect(() => {
    if (playing) videoRef.current?.focus();
  }, [playing]);

  if (!media) {
    return (
      <div className={FRAME} data-testid="presentation-video" data-state="placeholder">
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-gradient-to-br from-cdc-primary-soft to-cdc-surface p-6 text-center">
          <span className="inline-flex h-14 w-14 items-center justify-center rounded-full bg-cdc-surface text-cdc-primary-ink shadow-sm">
            <Film className="h-6 w-6" strokeWidth={1.75} aria-hidden="true" />
          </span>
          <p className="text-base font-bold text-cdc-ink sm:text-lg">{t('video.placeholderTitle')}</p>
          <p className="max-w-sm text-xs leading-relaxed text-cdc-muted sm:text-sm">{t('video.placeholderText')}</p>
        </div>
      </div>
    );
  }

  if (playing && !failed) {
    const lastIndex = media.sources.length - 1;
    return (
      <div className={FRAME} data-testid="presentation-video" data-state="playing">
        <video
          ref={videoRef}
          className="absolute inset-0 h-full w-full bg-black object-contain"
          poster={media.poster ?? undefined}
          controls
          autoPlay
          playsInline
          preload="auto"
          tabIndex={-1}
          aria-label={t('video.title')}
        >
          {media.sources.map((s, i) => (
            // An error on the LAST source means every format failed.
            <source key={s.src} src={s.src} type={s.type} onError={i === lastIndex ? () => setFailed(true) : undefined} />
          ))}
          {media.captions.map((c) => (
            <track key={c.src} kind="subtitles" srcLang={c.lang} label={c.label} src={c.src} />
          ))}
        </video>
      </div>
    );
  }

  return (
    <div className={FRAME} data-testid="presentation-video" data-state={failed ? 'error' : 'ready'}>
      {media.poster ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={media.poster} alt="" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover" />
      ) : (
        <div className="absolute inset-0 bg-gradient-to-br from-cdc-primary-soft to-cdc-surface" aria-hidden="true" />
      )}
      {failed && (
        <p role="alert" className="absolute inset-x-4 top-4 rounded-lg bg-cdc-surface/95 px-3 py-2 text-xs font-semibold text-cdc-ink sm:text-sm">
          {t('video.error')}
        </p>
      )}
      <button
        type="button"
        onClick={() => { setFailed(false); setPlaying(true); }}
        className="group absolute inset-0 flex flex-col items-center justify-center gap-3 border-none bg-transparent p-0 text-cdc-ink cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-cdc-primary"
      >
        <span className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-cdc-primary text-white shadow-lg transition-transform duration-200 group-hover:scale-105 motion-reduce:transition-none sm:h-20 sm:w-20">
          <Play className="ml-1 h-7 w-7 sm:h-8 sm:w-8" fill="currentColor" aria-hidden="true" />
        </span>
        <span className="rounded-full bg-cdc-surface/95 px-4 py-1.5 text-xs font-bold shadow-sm sm:text-sm">
          {failed ? t('video.retry') : t('video.play')}
        </span>
      </button>
    </div>
  );
}
