// "Video tutorial" block for a tool or product page: loads the finished video of an item (key "tool:<slug>" or "product:<id>") in the
// visitor's site language (falls back to English, then Georgian), lets them switch the video language with pills inside the player and plays it straight
// through (no quiz: checkpoints are for LMS lessons only). Renders nothing when the item has no video yet. Loading: useTutorialVideo.ts.
import { useTranslation } from 'next-i18next';
import { Clapperboard } from 'lucide-react';
import InteractiveVideoPlayer from './InteractiveVideoPlayer';
import { useTutorialVideo } from './useTutorialVideo';

export default function TutorialVideoSection({ itemKey, className = '' }: { itemKey: string; className?: string }) {
  const { t } = useTranslation('videoTutorial');
  const { video, startFraction, switchLanguage } = useTutorialVideo(itemKey);

  if (!video) return null;
  return (
    <section className={`space-y-3 ${className}`} aria-label={t('sectionTitle')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900"><Clapperboard className="h-5 w-5 text-violet-600" /> {t('sectionTitle')}</h2>
      </div>
      <InteractiveVideoPlayer
        key={video.mp4Url} src={video.mp4Url} title={video.title} music={video.music}
        languages={video.availableLanguages} language={video.language} startFraction={startFraction}
        onLanguageChange={switchLanguage}
      />
    </section>
  );
}
