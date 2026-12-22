// Which narrator voice a lesson video plays in. The remembered voice (localStorage) is used whenever that voice already exists for the video;
// choosing a voice that does not exist yet asks the server to make it (POST, once per lesson + language + voice, then stored) and polls
// until it is ready, while the current voice keeps playing. Nothing is generated just because the page opened.
import { useCallback, useEffect, useRef, useState } from 'react';
import apiClient from '../../services/apiClient';
import type { InteractiveLessonVideo } from '../../types/lms';
import { DEFAULT_VOICE, NarrationVoice, isNarrationVoice, readStoredVoice, storeVoice } from './narrationVoices';

type Playable = { mp4Url: string; checkpoints: InteractiveLessonVideo['checkpoints']; hasCaptions?: boolean };
const POLL_MS = 4000;

export function useLessonVoice(lessonId: string, language: string | null, base: InteractiveLessonVideo | null) {
  const [wanted, setWanted] = useState<NarrationVoice>(DEFAULT_VOICE);
  const [fetched, setFetched] = useState<Partial<Record<string, Playable>>>({});
  const [preparing, setPreparing] = useState<NarrationVoice | null>(null);
  const [failed, setFailed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const run = useRef(0);

  useEffect(() => { setWanted(readStoredVoice()); }, []);
  // Another lesson or language: forget what was fetched for the previous one and stop polling.
  useEffect(() => {
    run.current++;
    clearTimeout(timer.current);
    setFetched({}); setPreparing(null); setFailed(false);
  }, [lessonId, language, base?.mp4Url]);
  useEffect(() => () => { run.current++; clearTimeout(timer.current); }, []);

  const existing = (voice: NarrationVoice): Playable | null => {
    if (!base) return null;
    if (base.voice === voice) return base;
    return base.voices?.[voice] ?? fetched[voice] ?? null;
  };
  const wantedVideo = existing(wanted);
  const active: Playable | null = wantedVideo ?? base;
  const current: string = wantedVideo ? wanted : base?.voice ?? '';
  const offered = !!base && !!language && (base.canRevoice || !!base.voice);

  const choose = useCallback((voice: NarrationVoice) => {
    if (!isNarrationVoice(voice) || !language) return;
    storeVoice(voice);
    setWanted(voice);
    setFailed(false);
    const id = ++run.current;
    clearTimeout(timer.current);
    if (existing(voice)) { setPreparing(null); return; }
    setPreparing(voice);
    const url = `/courses/lessons/${lessonId}/narration-voice`;
    const poll = async () => {
      try {
        const { data } = await apiClient.get<{ data: { status: string; video?: Playable } }>(url, { params: { language, voice } });
        if (id !== run.current) return;
        if (data.data.status === 'ready' && data.data.video) { setFetched((f) => ({ ...f, [voice]: data.data.video })); setPreparing(null); return; }
        if (data.data.status === 'failed') { setPreparing(null); setFailed(true); return; }
        timer.current = setTimeout(poll, POLL_MS);
      } catch {
        if (id === run.current) { setPreparing(null); setFailed(true); }
      }
    };
    apiClient.post(url, { language, voice }).then(() => { if (id === run.current) void poll(); }).catch(() => { if (id === run.current) { setPreparing(null); setFailed(true); } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lessonId, language, base]);

  return { active, voice: current, preparing, failed, offered, choose };
}
