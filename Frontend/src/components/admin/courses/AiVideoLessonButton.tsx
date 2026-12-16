// "Generate AI video lesson" (ვიდეო-გაკვეთილის შექმნა AI-ით) for one lesson in the course editor: pick a language, the backend drafts slides, a
// 48 kHz Azure Neural voice-over and AIA quiz checkpoints from the lesson text, renders the video and attaches it to the lesson. Progress is polled
// (one render at a time on the server). Learners play it with InteractiveVideoPlayer on /learn. Server side: Backend services/videoTutorials/lessonInteractive.ts.
import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { Loader2, Sparkles } from 'lucide-react';
import { AdminLesson } from '../../../types/lms';
import { getAiVideoLessonJob, startAiVideoLesson, startLessonRevoice, type AiVideoLessonJob } from '../../../services/courseService';

const LANGUAGES: [string, string][] = [['ka', 'ქართული'], ['en', 'English'], ['de', 'Deutsch'], ['es', 'Español'], ['fr', 'Français'], ['uk', 'Українська'], ['tr', 'Türkçe'], ['hy', 'Հայերեն'], ['az', 'Azərbaycanca']];

export function AiVideoLessonButton({ lesson, onChanged }: { lesson: AdminLesson; onChanged: () => void }) {
  const ka = useRouter().locale === 'ka';
  const [language, setLanguage] = useState('ka');
  const [job, setJob] = useState<AiVideoLessonJob | null>(null);
  const [message, setMessage] = useState<string | null>(null);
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

  const start = async () => {
    if (existing.includes(language) && !window.confirm(ka ? 'ამ ენაზე ვიდეო-გაკვეთილი უკვე არსებობს. ჩავანაცვლოთ?' : 'A video lesson already exists in this language. Replace it?')) return;
    setMessage(null);
    try {
      setJob(await startAiVideoLesson(lesson.id, language));
    } catch (err) {
      const response = (err as { response?: { data?: { message?: string } } }).response;
      setMessage(response?.data?.message ?? (ka ? 'დაწყება ვერ მოხერხდა.' : 'Could not start.'));
    }
  };

  // Voices the lesson's video again in Aoede (a stored plan is reused; an old video without one is written again). The server decides which.
  const revoice = async () => {
    setMessage(null);
    try {
      const r = await startLessonRevoice(lesson.id, 'Aoede', language);
      setMessage(r.started.length ? (ka ? 'ხმის განახლება დაიწყო.' : 'Re-voicing started.') : (ka ? 'უკვე Aoede-ს ხმაზეა ან რიგი სავსეა.' : 'Already in Aoede or the queue is full.'));
    } catch (err) {
      setMessage((err as { response?: { data?: { message?: string } } }).response?.data?.message ?? (ka ? 'დაწყება ვერ მოხერხდა.' : 'Could not start.'));
    }
  };

  return (
    <span className="inline-flex shrink-0 items-center gap-1.5" data-testid="ai-video-lesson">
      <select value={language} onChange={(e) => setLanguage(e.target.value)} disabled={running} aria-label={ka ? 'ვიდეო-გაკვეთილის ენა' : 'Video lesson language'} className="text-[11px] font-medium px-1.5 py-1 rounded border border-violet-200 bg-white dark:bg-slate-800 dark:border-violet-800 text-gray-800 dark:text-slate-200">
        {LANGUAGES.map(([code, name]) => <option key={code} value={code}>{name}{existing.includes(code) ? ' ✓' : ''}</option>)}
      </select>
      <button type="button" onClick={start} disabled={running} title={ka ? 'AI ქმნის სლაიდებს, გახმოვანებას და AIA-ს კითხვებს გაკვეთილის ტექსტიდან' : 'AI drafts slides, voice-over and AIA quiz checkpoints from the lesson text'} className="inline-flex items-center gap-1 text-xs font-semibold text-violet-700 dark:text-violet-300 bg-violet-50 dark:bg-violet-900/30 border border-violet-200 dark:border-violet-800 hover:bg-violet-100 px-2 py-1 rounded disabled:opacity-60">
        {running ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> : <Sparkles className="h-3 w-3" aria-hidden />}
        {running ? `${ka ? 'იქმნება' : 'Creating'}${job && job.total ? ` ${job.done}/${job.total}` : '…'}` : ka ? 'ვიდეო-გაკვეთილის შექმნა AI-ით' : 'Generate AI Video Lesson'}
      </button>
      {existing.includes(language) && (
        <button type="button" onClick={revoice} disabled={running} data-testid="ai-video-revoice" className="rounded border border-violet-300 px-2 py-0.5 text-[11px] font-semibold text-violet-700 hover:bg-violet-50 disabled:opacity-50">
          {ka ? 'ხელახლა გახმოვანება (Aoede)' : 'Re-voice (Aoede)'}
        </button>
      )}
      {job?.status === 'failed' && <span role="alert" className="text-xs text-red-600">{job.error}</span>}
      {message && <span role="alert" className="text-xs text-red-600">{message}</span>}
    </span>
  );
}
