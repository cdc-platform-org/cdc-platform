/**
 * State of the course-wide "re-voice the AI video lessons" job for CourseGenerationToolbar: how many videos are in the chosen
 * Gemini TTS voice, how many still have an old voice, which of those have no stored plan (they are drafted again under the
 * 15-20 minute rules) and what runs now. One start = one small batch; the server caps the batch and its queue.
 * Server: Backend routes/courses/generationAdmin.ts.
 */
import { useCallback, useEffect, useState } from 'react';
import { at, atf } from '../../../i18n/admin';
import { getRevoiceStatus, startRevoice, type RevoiceStatus } from '../../../services/courseService';

export function useCourseRevoice(courseId: string, onFinished: () => void) {
  const [voice, setVoice] = useState<string>('Aoede');
  const [status, setStatus] = useState<RevoiceStatus | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try { setStatus(await getRevoiceStatus(courseId)); } catch { /* the next refresh tries again */ }
  }, [courseId]);
  useEffect(() => { void refresh(); }, [refresh]);
  const running = status?.running.length ?? 0;
  // Poll while renders run; when the last one ends the course data (video list) is reloaded.
  useEffect(() => {
    if (!running) return undefined;
    const timer = window.setInterval(() => { void refresh(); }, 5000);
    return () => { window.clearInterval(timer); onFinished(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, refresh]);

  const videos = status?.videos ?? [];
  const isInVoice = (v: (typeof videos)[number]) => v.video.voice === voice || v.video.voices.includes(voice);
  const inVoice = videos.filter(isInVoice).length;
  const noPlan = videos.filter((v) => !isInVoice(v) && !v.video.hasPlan).length;
  const jobs = (status?.running ?? []).map((j) => ({ ...j, title: videos.find((v) => v.lessonId === j.lessonId)?.title ?? j.lessonId }));

  const start = async () => {
    setBusy(true); setMessage(null);
    try {
      const r = await startRevoice(courseId, voice);
      setMessage(r.started.length ? atf('Started {0} video(s); {1} more waiting. Press again when they finish.', r.started.length, r.remaining) : at('Nothing started: the queue is full or every video is already in this voice.'));
      await refresh();
    } catch (err) {
      setMessage((err as { response?: { data?: { message?: string } } }).response?.data?.message ?? at('Could not start.'));
    } finally { setBusy(false); }
  };

  return {
    voice, setVoice, start, busy, message, running, jobs, inVoice, noPlan,
    loaded: status !== null,
    total: videos.length,
    todo: videos.length - inVoice,
  };
}
