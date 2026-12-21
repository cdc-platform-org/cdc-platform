/**
 * The one short status shown next to a lesson title in the curriculum editor. In order of importance: an upload in
 * progress, an AI video being made, the last AI-video error or message, then what the lesson has (AI video language
 * + voice, an uploaded video, or nothing). Failed subtitles/notes add a small red mark; the full CC/notes status is
 * in the row's ⋯ menu (LessonMoreMenu.tsx). An error is never cut short: it wraps, and the full text is also the tooltip.
 */
import { at, atf } from '../../../i18n/admin';
import type { AdminLesson } from '../../../types/lms';
import type { useAiVideoLesson } from './useAiVideoLesson';

const BASE = 'inline-flex max-w-[16rem] items-center truncate rounded-full border px-2 py-0.5 text-[11px] font-medium';
// The model and the provider's reason are at the end of an error ("... (HTTP 500: ...) — models tried: ..."): truncating hid them.
const ERROR_BOX = 'inline-block max-w-[28rem] whitespace-normal break-words rounded-lg border px-2 py-0.5 text-[11px] font-medium';
const TONE = {
  neutral: 'border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400',
  ok: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300',
  busy: 'border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-900 dark:bg-violet-950/40 dark:text-violet-300',
  error: 'border-red-200 bg-red-50 text-red-600 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300',
};

function mainStatus(lesson: AdminLesson, ai: ReturnType<typeof useAiVideoLesson>, uploading: boolean, uploadPct: number): { tone: keyof typeof TONE; text: string; title?: string; alert?: boolean } {
  if (uploading) return { tone: 'busy', text: atf('Uploading {0}%…', uploadPct) };
  if (ai.running) return { tone: 'busy', text: `${at('Creating')}${ai.job && ai.job.total ? ` ${ai.job.done}/${ai.job.total}` : '…'}` };
  if (ai.job?.status === 'failed') {
    // Known server messages (e.g. removed knowledge sources) have translations; any other text comes back unchanged.
    const error = at(ai.job.error ?? 'Could not start.');
    return { tone: 'error', text: `✕ ${error}`, title: error, alert: true };
  }
  if (ai.message) return { tone: ai.message.kind === 'error' ? 'error' : 'busy', text: ai.message.text, title: ai.message.text, alert: ai.message.kind === 'error' };
  const aiVideos = Object.entries(lesson.interactiveVideos ?? {});
  if (aiVideos.length) {
    // "KA · Aoede": an older video without a Gemini voice id is in the Azure voice.
    const parts = aiVideos.map(([lang, v]) => `${lang.toUpperCase()} · ${v?.voice ?? 'Azure'}`);
    const text = parts.length > 2 ? `${parts.slice(0, 2).join(', ')} +${parts.length - 2}` : parts.join(', ');
    return { tone: 'ok', text, title: parts.join('\n') };
  }
  if (lesson.bunnyVideoId) {
    const langs = Object.keys(lesson.videos ?? {}).map((l) => l.toUpperCase()).join(' · ');
    return { tone: 'ok', text: langs ? `${at('Video set')} · ${langs}` : at('Video set') };
  }
  return { tone: 'neutral', text: at('No video yet') };
}

export function LessonStatusBadge({ lesson, ai, uploading, uploadPct }: {
  lesson: AdminLesson;
  ai: ReturnType<typeof useAiVideoLesson>;
  uploading: boolean;
  uploadPct: number;
}) {
  const s = mainStatus(lesson, ai, uploading, uploadPct);
  return (
    <span className="inline-flex shrink-0 flex-wrap items-center gap-1">
      <span role={s.alert ? 'alert' : undefined} title={s.title ?? s.text} className={`${s.tone === 'error' ? ERROR_BOX : BASE} ${TONE[s.tone]}`}>{s.text}</span>
      {lesson.isFreePreview && <span title={at('🔓 Free Preview')} className={`${BASE} ${TONE.ok}`}>{at('Free')}</span>}
      {lesson.subtitlesStatus === 'FAILED' && <span title={lesson.subtitlesError ?? undefined} className={`${BASE} ${TONE.error}`}>{at('CC')} ✕</span>}
      {lesson.conspectusStatus === 'FAILED' && <span title={lesson.conspectusError ?? undefined} className={`${BASE} ${TONE.error}`}>📝 ✕</span>}
    </span>
  );
}
