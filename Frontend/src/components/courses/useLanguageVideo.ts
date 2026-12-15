/**
 * The KA | EN switch of the course video player: which language's embed is shown, and resuming at the same
 * second after a switch. Position and seeking go through the Bunny player's Player.js messages (its `t` URL
 * parameter was ignored when tried). The player stays silent until asked for `ready`, so we keep asking.
 */
import { useEffect, useMemo, useRef, useState } from 'react';

export type VideoLanguage = 'ka' | 'en';
export type LessonVideos = Partial<Record<VideoLanguage, string>>;

const PLAYER_ORIGINS = ['https://player.mediadelivery.net', 'https://iframe.mediadelivery.net'];

function originOf(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

export function useLanguageVideo(embedUrl: string | null, videos: LessonVideos | undefined, siteLanguage: VideoLanguage) {
  const languages = useMemo(() => (['ka', 'en'] as const).filter((l) => videos?.[l]), [videos]);
  const [chosen, setChosen] = useState<VideoLanguage | null>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const position = useRef(0);
  // The second the newly chosen video still has to be moved to (0 = nothing to do).
  const resumeAt = useRef(0);

  // The lesson-level language bar changed the wanted language: follow it, and resume at the same second.
  const lastSite = useRef(siteLanguage);
  useEffect(() => {
    if (lastSite.current === siteLanguage) return;
    lastSite.current = siteLanguage;
    resumeAt.current = Math.floor(position.current);
    setChosen(null);
  }, [siteLanguage]);

  const preferred = chosen ?? siteLanguage;
  const language = videos?.[preferred] ? preferred : languages.find((l) => videos?.[l] === embedUrl) ?? languages[0] ?? null;
  const base = (language && videos?.[language]) || embedUrl;
  const switchable = languages.length > 1 && !!base && PLAYER_ORIGINS.includes(originOf(base));

  useEffect(() => {
    if (!switchable || !base) return;
    const origin = originOf(base);
    let ready = false;
    let seeks = 0;
    const send = (method: string, value: string | number) =>
      frame.current?.contentWindow?.postMessage(JSON.stringify({ context: 'player.js', version: '0.0.11', method, value, listener: `cdc-${value}` }), origin);
    const hello = window.setInterval(() => send('addEventListener', 'ready'), 1000);
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== origin || event.source !== frame.current?.contentWindow) return;
      let data: { context?: string; event?: string; value?: { seconds?: unknown; duration?: unknown } };
      try {
        data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
      } catch {
        return;
      }
      if (data?.context !== 'player.js') return;
      if (data.event === 'ready' && !ready) {
        ready = true;
        window.clearInterval(hello);
        send('addEventListener', 'timeupdate');
        if (resumeAt.current) send('setCurrentTime', resumeAt.current);
      }
      const seconds = data.value?.seconds;
      if (data.event !== 'timeupdate' || typeof seconds !== 'number' || !Number.isFinite(seconds)) return;
      if (resumeAt.current) {
        const duration = data.value?.duration;
        // The other language's video may be shorter; give up after a few tries rather than fight the viewer.
        const tooShort = typeof duration === 'number' && duration > 0 && resumeAt.current >= duration - 1;
        if (seconds < resumeAt.current - 1 && !tooShort && seeks++ < 5) {
          send('setCurrentTime', resumeAt.current);
          return;
        }
        resumeAt.current = 0;
      }
      position.current = seconds;
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.clearInterval(hello);
      window.removeEventListener('message', onMessage);
    };
  }, [switchable, base]);

  const choose = (next: VideoLanguage) => {
    if (next === language) return;
    // Switching twice without pressing play keeps the same spot.
    resumeAt.current = Math.floor(position.current);
    setChosen(next);
  };

  return { src: base, language, languages, switchable, choose, frame };
}
