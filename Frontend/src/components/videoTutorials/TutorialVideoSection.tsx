// "Video tutorial" block for a tool or product page: loads the finished video of an item (key "tool:<slug>" or "product:<id>") in the
// visitor's site language (falls back to English, then Georgian), lets them switch the video language with pills inside the player and plays it straight
// through (no quiz: checkpoints are for LMS lessons only). Renders nothing when the item has no video yet. API: services/tutorialVideoService.ts.
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import { Clapperboard } from 'lucide-react';
import InteractiveVideoPlayer from './InteractiveVideoPlayer';
import { TutorialVideo, fetchTutorialVideo } from '../../services/tutorialVideoService';

export default function TutorialVideoSection({ itemKey, className = '' }: { itemKey: string; className?: string }) {
  const { t } = useTranslation('videoTutorial');
  const { locale } = useRouter();
  const [lang, setLang] = useState(locale ?? 'en');
  const [video, setVideo] = useState<TutorialVideo | null>(null);
  // Where the old language stopped, so the new one continues there; the old video stays on screen until the new one has loaded.
  const resumeAt = useRef(0);

  useEffect(() => setLang(locale ?? 'en'), [locale]);
  useEffect(() => {
    let alive = true;
    void fetchTutorialVideo(itemKey, lang).then((v) => { if (alive) setVideo(v); });
    return () => { alive = false; };
  }, [itemKey, lang]);

  if (!video) return null;
  return (
    <section className={`space-y-3 ${className}`} aria-label={t('sectionTitle')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900"><Clapperboard className="h-5 w-5 text-violet-600" /> {t('sectionTitle')}</h2>
      </div>
      <InteractiveVideoPlayer
        key={video.mp4Url} src={video.mp4Url} title={video.title} music={video.music}
        languages={video.availableLanguages} language={video.language} startFraction={resumeAt.current}
        onLanguageChange={(code, fraction) => { resumeAt.current = fraction; setLang(code); }}
      />
    </section>
  );
}
