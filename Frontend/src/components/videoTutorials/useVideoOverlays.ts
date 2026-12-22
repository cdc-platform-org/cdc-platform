// Loads the captions and callout cards of a lesson's AI videos: one request for all its languages and voices, so a language or voice
// switch shows the new text at once. Asked only when the video says it has captions (older videos have them in the picture), and again
// when a voice made just now is not in the answer yet. A failed load never touches playback: the video plays without them.
import { useEffect, useState } from 'react';
import apiClient from '../../services/apiClient';
import type { VideoOverlays } from './overlayCues';

const RETRY_MS = [2000, 8000];

export function useVideoOverlays(lessonId: string, mp4Url: string | null, hasCaptions: boolean): VideoOverlays | null {
  const [loaded, setLoaded] = useState<{ lessonId: string; byUrl: Partial<Record<string, VideoOverlays>> }>({ lessonId: '', byUrl: {} });
  const own = (mp4Url && loaded.lessonId === lessonId && loaded.byUrl[mp4Url]) || null;
  const missing = hasCaptions && !!lessonId && !!mp4Url && !own;

  useEffect(() => {
    if (!missing) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async (attempt: number) => {
      try {
        const { data } = await apiClient.get<{ data: { overlays: Record<string, VideoOverlays> } }>(`/courses/lessons/${lessonId}/video-overlays`);
        if (alive) setLoaded({ lessonId, byUrl: data.data.overlays });
      } catch {
        if (alive && attempt < RETRY_MS.length) timer = setTimeout(() => void load(attempt + 1), RETRY_MS[attempt]);
      }
    };
    void load(0);
    return () => { alive = false; clearTimeout(timer); };
  }, [missing, lessonId, mp4Url]);

  return own;
}
