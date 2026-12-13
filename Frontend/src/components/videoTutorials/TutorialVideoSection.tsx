// "Video tutorial" block for a tool or product page: loads the finished video of an item (key "tool:<slug>" or "product:<id>") in the
// visitor's site language (falls back to English, then Georgian), lets them switch the video language and plays it straight
// through (no quiz: checkpoints are for LMS lessons only). Renders nothing when the item has no video yet. API: services/tutorialVideoService.ts.
import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import { Clapperboard } from 'lucide-react';
import InteractiveVideoPlayer from './InteractiveVideoPlayer';
import { LANGUAGE_NATIVE_NAMES, TutorialVideo, fetchTutorialVideo } from '../../services/tutorialVideoService';

export default function TutorialVideoSection({ itemKey, className = '' }: { itemKey: string; className?: string }) {
  const { t } = useTranslation('videoTutorial');
  const { locale } = useRouter();
  const [lang, setLang] = useState(locale ?? 'en');
  const [video, setVideo] = useState<TutorialVideo | null>(null);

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
        {video.availableLanguages.length > 1 && (
          <label className="flex items-center gap-2 text-sm text-slate-600">
            {t('sectionLanguage')}
            <select value={video.language} onChange={(e) => setLang(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm">
              {video.availableLanguages.map((l) => <option key={l} value={l}>{LANGUAGE_NATIVE_NAMES[l] ?? l}</option>)}
            </select>
          </label>
        )}
      </div>
      <InteractiveVideoPlayer key={video.mp4Url} src={video.mp4Url} title={video.title} music={video.music} />
    </section>
  );
}
