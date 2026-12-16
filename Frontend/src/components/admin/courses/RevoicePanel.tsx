/**
 * Course-wide "re-voice the AI video lessons" bar of the curriculum editor: shows how many videos are in the chosen Gemini TTS voice, how many
 * still have the old voice, and which of those have no stored plan (they are drafted again under the 15-20 minute rules). One click starts a
 * small batch; the server caps the batch and its queue, so press again while videos remain. Server: Backend routes/courses/generationAdmin.ts.
 */
import { useCallback, useEffect, useState } from 'react';
import { at, atf } from '../../../i18n/admin';
import { getRevoiceStatus, startRevoice, type RevoiceStatus } from '../../../services/courseService';
import { NARRATION_VOICES } from '../../videoTutorials/narrationVoices';

export function RevoicePanel({ courseId, onFinished }: { courseId: string; onFinished: () => void }) {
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
  if (status && videos.length === 0) return null;
  const inVoice = videos.filter((v) => v.video.voice === voice || v.video.voices.includes(voice)).length;
  const todo = videos.length - inVoice;
  const noPlan = videos.filter((v) => !(v.video.voice === voice || v.video.voices.includes(voice)) && !v.video.hasPlan).length;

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

  return (
    <div className="rounded-xl border border-violet-200 bg-violet-50/60 p-3 dark:border-violet-900 dark:bg-violet-950/20" data-testid="revoice-panel">
      <div className="flex flex-wrap items-center gap-2">
        <select value={voice} onChange={(e) => setVoice(e.target.value)} disabled={busy || running > 0} aria-label={at('Narrator voice')} className="rounded border border-violet-200 bg-white px-2 py-1 text-xs font-medium text-gray-800 dark:border-violet-800 dark:bg-slate-800 dark:text-slate-200">
          {NARRATION_VOICES.map((v) => <option key={v} value={v}>{v}</option>)}
        </select>
        <button type="button" onClick={start} disabled={busy || running > 0 || todo === 0} className="rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-700 disabled:opacity-50">
          {at('🎙 Re-voice video lessons')}
        </button>
        <span className="text-xs text-gray-600 dark:text-slate-300">{atf('{0} of {1} videos are in this voice.', inVoice, videos.length)}</span>
        {noPlan > 0 && <span className="text-xs text-amber-700 dark:text-amber-400">{atf('{0} old video(s) without a saved plan will be written again (15-20 minutes).', noPlan)}</span>}
      </div>
      {running > 0 && status && (
        <ul role="status" className="mt-2 text-xs text-gray-700 dark:text-slate-300">
          {status.running.map((j) => <li key={`${j.lessonId}-${j.language}-${j.voice}`}>{videos.find((v) => v.lessonId === j.lessonId)?.title ?? j.lessonId} ({j.language}, {j.voice}){j.total ? ` ${j.done}/${j.total}` : '…'}</li>)}
        </ul>
      )}
      {message && <p role="status" className="mt-2 text-xs font-medium text-gray-700 dark:text-slate-300">{message}</p>}
    </div>
  );
}
