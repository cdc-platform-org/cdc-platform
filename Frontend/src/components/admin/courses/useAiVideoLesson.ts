/**
 * "AI video lesson" state of one lesson row: the backend drafts slides, a voice-over and AIA quiz checkpoints from the
 * lesson text, renders the video and attaches it to the lesson. Progress is polled (one render at a time on the server).
 * Also "re-voice in Aoede" for that lesson. The buttons live in LessonVideoMenu.tsx, the status in LessonStatusBadge.tsx.
 * Learners play the result with InteractiveVideoPlayer on /learn. Server: Backend services/videoTutorials/lessonInteractive.ts.
 */
import { useEffect, useState } from 'react';
import { at } from '../../../i18n/admin';
import type { AdminLesson } from '../../../types/lms';
import { getAiVideoLessonJob, startAiVideoLesson, startLessonRevoice, type AiVideoLessonJob } from '../../../services/courseService';

export type AiVideoMessage = { kind: 'info' | 'error'; text: string };

const errorText = (err: unknown) => (err as { response?: { data?: { message?: string } } }).response?.data?.message ?? at('Could not start.');

export function useAiVideoLesson(lesson: AdminLesson, onChanged: () => void) {
  const [job, setJob] = useState<AiVideoLessonJob | null>(null);
  const [message, setMessage] = useState<AiVideoMessage | null>(null);
  const running = job?.status === 'running';
  const existing = Object.keys(lesson.interactiveVideos ?? {});

  // Poll while a render runs; it can take minutes, and the editor may have been opened after it started.
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const next = await getAiVideoLessonJob(lesson.id);
        if (!alive) return;
        setJob((prev) => {
          if (prev?.status === 'running' && next?.status === 'done') onChanged();
          return next;
        });
      } catch { /* the next tick tries again */ }
    };
    void tick();
    const timer = window.setInterval(() => { if (job?.status === 'running' || job === null) void tick(); }, 4000);
    return () => { alive = false; window.clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lesson.id, job?.status]);

  const start = async (language: string) => {
    if (existing.includes(language) && !window.confirm(at('A video lesson already exists in this language. Replace it?'))) return;
    setMessage(null);
    try {
      setJob(await startAiVideoLesson(lesson.id, language));
    } catch (err) {
      setMessage({ kind: 'error', text: errorText(err) });
    }
  };

  // Voices the lesson's video again in Aoede (a stored plan is reused; an old video without one is written again). The server decides which.
  const revoice = async (language: string) => {
    setMessage(null);
    try {
      const r = await startLessonRevoice(lesson.id, 'Aoede', language);
      setMessage(r.started.length ? { kind: 'info', text: at('Re-voicing started.') } : { kind: 'error', text: at('Already in Aoede or the queue is full.') });
    } catch (err) {
      setMessage({ kind: 'error', text: errorText(err) });
    }
  };

  return { job, running, existing, message, start, revoice };
}
