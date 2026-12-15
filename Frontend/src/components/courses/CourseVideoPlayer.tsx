/**
 * Course lesson video: Bunny Stream embed (or a direct file), the KA | EN switch when the lesson has videos in
 * two languages (useLanguageVideo.ts) and a faint identity watermark for learners. Give it key={lesson.id}.
 */
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import { parseVideoUrl } from '../shared/VideoEmbed';
import MinimalVideo from './MinimalVideo';
import { useAuth } from '../../context/AuthContext';
import { useLanguageVideo, type LessonVideos } from './useLanguageVideo';

interface CourseVideoPlayerProps {
  embedUrl: string | null;
  title: string;
  videos?: LessonVideos;
  /** The language the lesson is set to (the learn page's language bar); defaults to the site language. */
  language?: 'ka' | 'en';
  /** The viewer used the player's own KA | EN switch. */
  onLanguageChange?: (code: 'ka' | 'en') => void;
}

// Two spots, far apart: enough to trace a leaked recording to the account without covering the lesson.
// A casual screen-recording deterrent, not DRM, which Bunny Stream does not provide at this tier.
const WATERMARK_SPOTS = ['left-[10%] top-[24%]', 'right-[10%] bottom-[28%]'];

export default function CourseVideoPlayer({ embedUrl, title, videos, language: wanted, onLanguageChange }: CourseVideoPlayerProps) {
  const { user } = useAuth();
  const { t } = useTranslation('courses');
  const { locale } = useRouter();
  const { src, language, languages, switchable, choose, frame } = useLanguageVideo(embedUrl, videos, wanted ?? (locale === 'ka' ? 'ka' : 'en'));
  // Admin-team accounts review the content itself, so they see it without the mark.
  const watermarkText = user && !user.adminRole ? user.email : '';

  return (
    <div className="relative w-full aspect-video bg-black rounded-2xl overflow-hidden">
      {src && parseVideoUrl(src)?.kind === 'file' ? <MinimalVideo key={src} src={src} title={title} /> : src ? (
        <iframe
          ref={frame}
          key={src}
          src={src}
          title={title}
          loading="lazy"
          className="absolute inset-0 w-full h-full border-none"
          allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture;"
          allowFullScreen
        />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center text-sm text-slate-400">
          {t('academy.videoUnavailable')}
        </div>
      )}

      {watermarkText && (
        <div aria-hidden="true" data-watermark className="absolute inset-0 pointer-events-none select-none overflow-hidden">
          {WATERMARK_SPOTS.map((spot) => (
            <span key={spot} className={`absolute ${spot} -rotate-[20deg] whitespace-nowrap text-sm font-semibold tracking-wide text-white opacity-[0.05]`}>
              {watermarkText}
            </span>
          ))}
        </div>
      )}

      {switchable && (
        <div role="group" aria-label="KA | EN" className="absolute right-3 top-3 z-10 flex overflow-hidden rounded-full border border-white/20 bg-black/60 text-xs font-bold backdrop-blur">
          {languages.map((code) => (
            <button
              key={code}
              type="button"
              onClick={() => { choose(code); onLanguageChange?.(code); }}
              aria-pressed={code === language}
              className={`border-none px-3 py-1.5 cursor-pointer ${code === language ? 'bg-white text-slate-900' : 'bg-transparent text-white hover:bg-white/15'}`}
            >
              {code.toUpperCase()}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
